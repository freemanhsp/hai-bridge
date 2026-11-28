import { validateStatistics } from '../observability/statistics.mjs';

const n = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const pick = (map, value) => Object.hasOwn(map, value) ? map[value] : '?';
const local = { not_started: '未启动', listening: '已监听', closing: '停止中', stopped: '已停止', not_confirmed: '未确认' };
const ssh = { idle: '未开始', starting: '尝试中（非在线证明）', exited: '已退出', retry_wait: '等待重连', failed: '失败', retry_exhausted: '重试耗尽', stopped: '已停止' };
const checks = { not_checked: '未检查', checking: '检查中', ok: '最近成功', failed: '最近失败', stale: '旧检查已失效' };
const saved = { memory_only: '仅内存', initializing: '加载中', enabled: '已启用', disabled: '已禁用', closed: '已关闭' };
const reasons = { unsafe_path: '路径/权限不安全', invalid_history: '历史格式无效', locked: '已有写锁', io_error: '写入失败', queue_full: '队列已满' };
const unsafe = cp => cp < 32 || (cp >= 127 && cp <= 159) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069);
export function textWidth(text) {
  return [...text].reduce((total, c) => { const cp = c.codePointAt(0); return total + (unsafe(cp) || (cp >= 0x300 && cp <= 0x36f) ? 0 : cp >= 0x1100 ? 2 : 1); }, 0);
}
export function clipLine(text, columns) {
  let result = '', used = 0;
  for (const c of String(text)) {
    if (unsafe(c.codePointAt(0))) continue;
    const width = textWidth(c); if (used + width > columns) break; result += c; used += width;
  }
  return result;
}
export function formatBytes(value) {
  const bytes = n(value);
  if (bytes < 1024) return bytes + ' B';
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10) - 1);
  return (bytes / 1024 ** (index + 1)).toFixed(1) + ' ' + units[index];
}
export function formatDuration(value) {
  const seconds = Math.floor(n(value) / 1000);
  return Math.floor(seconds / 3600) + ':' + String(Math.floor(seconds / 60) % 60).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
}
const time = at => Number.isSafeInteger(at) && at >= 0 && at <= 8640000000000000 ? new Date(at).toISOString().slice(11, 19) + 'Z' : '未记录';
function age(at, now) { return !Number.isSafeInteger(at) || at < 0 ? '未记录' : n(now) < at ? '时钟已变化' : Math.floor((n(now) - at) / 1000) + '秒前'; }
const sum = (buckets, field) => Math.min(Number.MAX_SAFE_INTEGER, Object.values(buckets).reduce((total, bucket) => total + bucket[field], 0));
function eventText(e) {
  if (e.type === 'http') return 'HTTP ' + e.kind + ' / ' + e.state + (e.status ? ' / ' + e.status : '');
  if (e.type === 'history') return '历史保存禁用 / ' + pick(reasons, e.reason);
  return e.type + ' / ' + e.state + (e.attempt ? ' / #' + e.attempt : '');
}

// Fixed templates and strictly validated counters/events only; no config, credentials or network.
export function renderPanel(snapshot, { columns = 80, rows = 24, now = Date.now(), version = '' } = {}) {
  const s = snapshot, stats = validateStatistics(s.statistics), current = stats.current, cumulative = stats.cumulative;
  const width = Number.isInteger(columns) ? Math.max(1, Math.min(240, columns - 1)) : 79;
  const height = Number.isInteger(rows) ? Math.max(1, Math.min(80, rows - 1)) : 23;
  const v = typeof version === 'string' && version.length <= 32 && /^[0-9]+[.][0-9]+[.][0-9]+(?:-[A-Za-z0-9.-]+)?$/.test(version) ? ' ' + version : '';
  const footer = 'Ctrl-C 停止桥接；会影响其他工具 | 云端释放未核验';
  const base = [
    'HAI Bridge' + v + '  本次 ' + formatDuration(current.uptime_ms),
    '本地 ' + pick(local, s.local.state) + ' 127.0.0.1:' + n(s.local.port),
    'SSH ' + pick(ssh, s.ssh.state) + ' #' + n(s.ssh.attempt),
    'TLS ' + pick(checks, s.tls.state) + ' / ' + age(s.tls.checked_at, now),
    '链路 ' + pick(checks, s.end_to_end.state) + ' / ' + age(s.end_to_end.checked_at, now),
    '缓存 ' + (s.ready === true ? '有效（短期）' : '无有效就绪缓存；不是断网证明'),
    '本次HTTP ' + sum(current.requests, 'received') + '（模型 ' + current.requests.model.received + ' / 检查 ' + current.requests.probe.received + ' / 其他 ' + current.requests.other.received + '）',
    '活动 ' + Math.min(Number.MAX_SAFE_INTEGER, stats.active.model + stats.active.probe + stats.active.other) + ' | 完成 ' + sum(current.requests, 'completed') + '（仅HTTP）',
    'HTTP错误 ' + sum(current.requests, 'http_error') + ' / 取消 ' + sum(current.requests, 'cancelled') + ' / 传输错误 ' + sum(current.requests, 'transport_error'),
    '拒绝 ' + sum(current.requests, 'rejected') + ' / 停止终止 ' + sum(current.requests, 'shutdown'),
    '本次正文 ↑ ' + formatBytes(sum(current.requests, 'request_bytes')) + ' ↓ ' + formatBytes(sum(current.requests, 'response_bytes')),
    '累计HTTP ' + sum(cumulative.requests, 'received') + ' | 重连 本次 ' + current.reconnects + ' / 累计 ' + cumulative.reconnects,
    '累计正文 ↑ ' + formatBytes(sum(cumulative.requests, 'request_bytes')) + ' ↓ ' + formatBytes(sum(cumulative.requests, 'response_bytes')) + ' | 运行 ' + formatDuration(cumulative.uptime_ms),
    '历史 ' + pick(saved, stats.persistence.state) + (stats.persistence.reason ? ' / ' + pick(reasons, stats.persistence.reason) : '') + ' | 丢事件 ' + stats.persistence.dropped_events,
    '上次保存 ' + time(stats.persistence.last_saved_at) + ' | 字节非公网流量，不估费用',
  ];
  let lines = base;
  if (height < 10) lines = [base[0], base[2], base[4], base[6], base[13]];
  else if (width < 55) lines = base.map(line => line.replace('（仅HTTP）', '(HTTP)').replace('无有效就绪缓存；不是断网证明', '无有效缓存（非断网证明）'));
  const room = height - lines.length - 2;
  if (room > 0) lines = [...lines, '近期安全事件（UTC）', ...stats.recent_events.slice(-Math.min(room, 5)).map(e => time(e.at) + ' ' + eventText(e))];
  return [...lines.slice(0, Math.max(0, height - 1)), footer].map(line => clipLine(line, width)).join(String.fromCharCode(13, 10));
}
