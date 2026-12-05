import { parseHaibArgs, HaibArgumentError } from './haib-args.mjs';
import { VERSION, versionInfo } from '../version.mjs';
import { startSharedBridge } from '../runtime/shared-bridge.mjs';
import { launchSharedAgent, readSharedStatus } from '../runtime/agent-session.mjs';
import { createPanel, supportsPanel } from '../ui/panel.mjs';
import { startPublisher } from '../runtime/publisher.mjs';
import { formatApplicationEvent } from '../app-status.mjs';

const help = [
  'HAI Bridge — shared bridge and independent tools', '',
  '  haib publish [--server-config PATH | --profile-dir PATH] [--plain | --json]',
  '      A端前台运行TLS/出站SSH，不启用B面板或启动AI工具。',
  '      一次选择：hai-bridge use-publisher --server-config EXISTING_REAL_SERVER',
  '  haib [--client-config PATH | --profile-dir PATH] [--plain | --json]',
  '      前台运行 B 桥接，不启动 AI 工具；Ctrl-C 只停止本次自有桥接。',
  '  haib codex [--client-config PATH | --profile-dir PATH] [--project PATH] [-- CODEX_ARGS]',
  '      使用已运行的可信桥接，只启动本终端的 Codex。支持多个终端/项目。',
  '      默认 --approve-for-me 自动审核；显式沙箱、审批策略或权限配置优先。',
  '  haib status [--client-config PATH | --profile-dir PATH] [--check] [--json]',
  '      默认只读本地快照；--check 做有界 TLS/health/models 检查，不推理。',
  '  haib --help | haib --version | haib version --json', '',
  '先在专用终端运行 haib，再在项目终端运行 haib codex。不会自动启动后台服务。',
  'Codex 参数必须放在 -- 后；haib codex --help 为本地帮助，',
  'haib codex -- --help 为工具帮助（仍需已运行桥接，不发模型推理）。',
  '旧合并生命周期保留：hai-bridge start [BRIDGE_OPTIONS] -- CODEX_ARGS',
  '当前只支持 Codex；TTY默认显示状态面板，--plain用文本，--json用安全事件。', '',
].join('\n');
const errors = {
  PUBLISHER_CONFIG_INVALID: '所选 A 配置或默认指针不可用。用 hai-bridge use-publisher --server-config PATH 选择已有真实配置，或 haib publish --server-config PATH。坏指针不自动覆盖，不重新生成身份。',
  CLIENT_CONFIG_INVALID: '所选 B 配置无效或不可读取。先用 hai-bridge use-client --client-config PATH 选择已有真实配置，或显式指定配置；不重新登记。',
  LOCAL_BRIDGE_MISSING: '未找到共享桥接。请先在另一终端运行 haib（使用同一配置）。没有自动启动 HTTP/SSH。',
  LOCAL_BRIDGE_UNTRUSTED: '本地监听不是同配置的可信共享桥接（可能为旧 start/connect-app）。不会接管或停止它；确认并自行停止旧实例后运行 haib。',
  LOCAL_CONTROL_UNAVAILABLE: '本地桥接控制请求不可用或超时。请检查桥接终端；未启动工具或接管监听。',
  LOCAL_CONTROL_CANCELLED: '本次控制请求已取消。',
  SHARED_PRIVATE_TOKEN_REQUIRED: '共享桥接需要私有本地凭据；不支持公开 token 的旧 v1 mock。旧命令保持可用。',
  SHARED_NOT_READY: '桥接尚未通过完整就绪检查。请用 haib status --check 查看分层状态；没有启动工具或回退直连。',
  AGENT_NOT_INSTALLED: '未找到已安装的 Codex。请自行安装，或把 HAI_CODEX_EXECUTABLE 设为绝对路径的可执行文件/npm codex.js（不能是 cmd/bat）；不会自动下载。',
  AGENT_UNSUPPORTED: '当前仅支持 haib codex；其他工具适配尚未实现。',
  AGENT_REAL_HAI_REQUIRED: '工具启动需要真实 HAI 配置；mock 仅用于桥接验证。',
  AGENT_START_FAILED: '本次 Codex 启动失败，请检查安装。共享桥接未被停止；不会自动重启收费任务。',
  PROJECT_PRIVATE: '请选择与私有配置/配对目录互不包含的项目目录；不向工具开放凭据目录。',
  PROJECT_INVALID: '项目目录不存在、不是目录或不可访问。',
  EADDRINUSE: '本地端口已被占用。请检查自己的旧实例；不会自动结束任何监听。',
  SSH_STOP_TIMEOUT: '自有 SSH 未在截止时间内确认退出；云端监听释放仍未核验。',
  LOCAL_STOP_ERROR: '本次本地服务清理未确认；云端监听释放仍未核验。',
};
function statusText(s) {
  return [
    '实例 ' + s.instance_id.slice(0, 12) + '；' + s.transport + '/' + s.mode,
    '本地: ' + s.local.state + ' (127.0.0.1:' + s.local.port + ')；SSH: ' + s.ssh.state + ' (attempt ' + s.ssh.attempt + ')',
    'TLS: ' + s.tls.state + '；完整链路: ' + s.end_to_end.state + (s.end_to_end.reason ? ' / ' + s.end_to_end.reason : ''),
    '就绪缓存: ' + (s.ready ? '有效' : '无有效缓存（不等于已断网；可运行 haib status --check）'),
    '云端监听释放: 未核验', '',
    '本次模型HTTP: ' + s.statistics.current.requests.model.received + '；活动: ' + s.statistics.active.model
      + '；HTTP完整结束: ' + s.statistics.current.requests.model.completed + '（不等于模型任务成功）',
    '累计模型HTTP: ' + s.statistics.cumulative.requests.model.received + '；历史保存: ' + s.statistics.persistence.state
      + (s.statistics.persistence.reason ? ' / ' + s.statistics.persistence.reason : ''),
    '正文观测字节（本次模型）: 输入 ' + s.statistics.current.requests.model.request_bytes + ' / 输出 '
      + s.statistics.current.requests.model.response_bytes + '；不估计token/费用', '',
  ].join('\n');
}

export async function runHaib(argv = process.argv.slice(2), {
  terminal = process.stdout, startBridge = startSharedBridge, publish = startPublisher,
  signals = process, env = process.env, output = text => process.stdout.write(text), errorOutput = text => process.stderr.write(text),
} = {}) {
  let parsed;
  try { parsed = parseHaibArgs(argv); }
  catch (error) { errorOutput('HAI Bridge: ' + (error instanceof HaibArgumentError ? error.message : 'Invalid arguments') + '\n'); return 2; }
  const { command, options, userArgs } = parsed;
  if (command === 'help') { output(help); return 0; }
  if (command === 'version') { output(options.json ? JSON.stringify(versionInfo()) + '\n' : 'hai-bridge ' + VERSION + '\n'); return 0; }
  const selection = { clientFile: options.clientConfig, profileDir: options.profileDir };
  let panel;
  try {
    if (command === 'publish') {
      if (!options.json) output('HAI publisher: A端前台转发；请保持HAI/VPN及本终端运行。Ctrl-C仅停止本次publisher，不停止HAI或接管其他监听。' + String.fromCharCode(10));
      return await publish({ serverFile: options.serverConfig, profileDir: options.profileDir }, { signals,
        onEvent(event) { output((options.json ? JSON.stringify(event) : formatApplicationEvent(event)) + String.fromCharCode(10)); } });
    }
    if (command === 'status') {
      const result = await readSharedStatus(selection, { signals, check: !!options.check });
      output(options.json ? JSON.stringify(result.snapshot) + '\n' : statusText(result.snapshot));
      return options.check && !result.snapshot.ready ? 1 : 0;
    }
    if (command === 'codex') {
      return await launchSharedAgent({ ...selection, project: options.project, userArgs }, { signals, env, onEvent(event) {
        if (event.state === 'checking_bridge') errorOutput('HAI tool: 正在核验已有共享桥接（不新建 HTTP/SSH）\n');
        if (event.state === 'starting') errorOutput('HAI tool: 桥接就绪，启动本终端 Codex；退出工具不会停止桥接。真实模型请求会计费。\n');
      } });
    }
    let last, snapshotSource, panelAttempted = false;
    const result = await startBridge(selection, { signals,
      onSnapshotSource(source) { snapshotSource = source; },
      onEvent(event) {
      const view = event.snapshot;
      if (view && event.state !== 'already_running' && view.local.state === 'listening' && !panelAttempted
        && !options.json && !options.plain && supportsPanel(terminal, env) && snapshotSource) {
        panelAttempted = true;
        panel = createPanel({ stream: terminal, signals, env, version: VERSION, getSnapshot: snapshotSource,
          onFailure() { try { errorOutput('HAI UI: 面板已停用；桥接继续，可用 haib status 查看状态。' + String.fromCharCode(10)); } catch {} } });
        panel.start();
      }
      if (view && ['stopped', 'cleanup_failed'].includes(view.phase)) panel?.stop();
      if (panel?.active || panel?.failed) return;
      if (options.json) { output(JSON.stringify(event) + '\n'); return; }
      if (event.event === 'history') { output('HAI history: 本次保存已禁用（' + event.reason + '）；转发和内存统计继续，旧历史不覆盖。\n'); return; }
      const s = event.snapshot;
      if (event.state === 'already_running') { output('HAI bridge: 同配置共享实例已运行；本次退出，不新增 SSH。\n' + statusText(s)); return; }
      const key = [s.local.state, s.ssh.state, s.ssh.attempt, s.phase].join('/');
      if (key === last) return; last = key;
      if (s.phase === 'stopped' || s.phase === 'cleanup_failed') { output('HAI bridge: ' + s.phase + '；本地 ' + s.cleanup.local_service + '；自有 SSH ' + s.cleanup.owned_ssh + '；云端释放未核验。\n'); return; }
      if (s.ssh.state === 'starting') output('HAI bridge: 正在连接中继（starting，不代表完整链路已通）；可用 haib status --check 检查。\n');
      else if (s.ssh.state !== 'idle') output('HAI bridge: SSH ' + s.ssh.state + (s.ssh.reason ? ' / ' + s.ssh.reason : '') + '\n');
      else if (s.local.state === 'listening') output('HAI bridge: 本地已监听 127.0.0.1:' + s.local.port + '；保持本终端打开。另一项目终端用 haib codex。Ctrl-C 停止桥接。\n');
    } });
    return result.code;
  } catch (error) {
    panel?.stop();
    const code = Object.hasOwn(errors, error?.code) ? error.code : 'BRIDGE_UNAVAILABLE';
    const message = errors[code] || '操作失败，请检查所选配置、桥接终端和端口。未接管其他监听，不自动重试工具任务。';
    if (options.json) errorOutput(JSON.stringify({ event: 'haib_error', code, message }) + '\n');
    else errorOutput('HAI Bridge: ' + message + '\n');
    return code === 'LOCAL_CONTROL_CANCELLED' ? 130 : 1;
  } finally {
    panel?.stop();
  }
}
