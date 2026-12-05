# 共享 haib 使用说明（0.6.2）

0.6.2：客户端工具默认自动审核，haib codex 无需再手工追加 --approve-for-me。旧 hai-bridge start/codex 共用同一个默认策略。

2026-11-26：0.6.0包含共享桥接、独立工具、本次/累计统计、安全历史与纯显示TUI。[一次升级与检查](shared-upgrade.md)只更新B程序，不重新登记或更改A/ECS。以前安装的0.5.1包/临时函数不会自动改变语义；本文不是新版Windows验收结果。

## 启动顺序

以下示例用于B设备上的新源码，PATH为已有成功的B client.json。A继续运行原publisher/HAI，公司VPN和ECS配置不变；不从这台Mac测试用的B入口启动真实服务。

~~~sh
# B专用终端：只启动共享桥接，前台保持打开
node bin/haib.mjs --client-config /ABS/PATH/client.json

# B项目终端：可同时开启多个，各自指定本地项目
node bin/haib.mjs codex --client-config /ABS/PATH/client.json --project /ABS/PATH/project

# 同一配置的状态：不访问HAI
node bin/haib.mjs status --client-config /ABS/PATH/client.json

# 显式有界TLS/health/models检查：不调用模型推理
node bin/haib.mjs status --client-config /ABS/PATH/client.json --check --json
~~~

路径有空格时按本机shell引用。保存use-client默认项后可省client-config；--profile-dir选择另一个默认目录，与client-config互斥。项目realpath必须与配置及配对/设备目录互不包含，符号链接也检查；不要在包含凭据的父目录启动工具。

安装0.6.0后使用haib / haib codex / haib status（Windows用haib.cmd）。源码示例也保持有效。本机测试仅在临时前缀离线安装，不改个人安装；Windows交付检查默认使用合成替身。仅注册Codex，没有haib cc。

## 参数与权限

工具参数必须放在分隔符后：

~~~sh
node bin/haib.mjs codex --client-config /ABS/PATH/client.json --project /ABS/PATH/project -- exec --sandbox read-only "任务"
~~~

haib codex --help只显示Bridge帮助，离线且不加载默认配置。haib codex -- --help启动已安装工具的帮助，仍需可信桥接并做就绪检查，没有推理POST；不把帮助成功视作读写权限通过。

默认 --approve-for-me 将审批交给自动审核，并保留 workspace-write；Windows 仍使用 MXC，其他系统无 Windows 键。自动审核仍可拒绝操作。显式 --sandbox、--permission-profile、-a/--ask-for-approval 或 approval_policy/approvals_reviewer 配置优先，不额外注入自动审核参数；用户自行传入 --approve-for-me 时也不重复添加。管理配置仍生效。review 子命令没有本地 --approve-for-me 参数，使用 sandbox_mode/approvals_reviewer 配置实现同一默认策略。

需要人工审批时用 haib codex -- -a on-request；只读时用 haib codex -- --sandbox read-only。默认审批只影响 Bridge 启动的工具子进程，不改写普通 Codex 的配置或 Plus 认证文件。

程序只检查已安装Codex的文件/执行权限，不运行安装器或下载；HAI_CODEX_EXECUTABLE可设为绝对可执行路径或npm codex.js，拒绝cmd/bat。工具启动前解析一次，同一程序入口传给本次spawn；token仅放子进程环境，不写argv/全局配置。

## 生命周期与提示

- 无共享桥接：退出1并提示先在专用终端运行haib，不自动启动HTTP/SSH或回退直连。
- 已有可信同配置桥接：重复haib退出0，不新增SSH；陌生/旧start/connect-app监听、错配置或秘密不接管，也不结束它们。
- Codex正常/非零退出或Ctrl-C：只处理本次自有工具；桥接与其他终端继续运行。工具非零退出码保留，取消为130。
- 桥接Ctrl-C：取消本次HTTP/TLS/SSH，但不跨终端强杀Codex。其他工具后续请求可能失败，需要用户自行处理；不自动重启收费会话或重放POST。
- starting仅为连接尝试，不等于端到端就绪。status默认只看安全快照；ready是5秒缓存，过期不等于已经断网，--check才显式刷新检查。

当前默认TTY面板，非TTY/TERM=dumb降级文本，--plain明确文本，--json提供桥接事件/状态快照；工具stdout保持原输出，Bridge提示走stderr。T04已加入本次/累计统计、JSON/JSONL安全历史，[TTY面板已接入T05](haib-tui.md)；[计数含义、保存位置与限制](haib-history.md)。桥接快照schema2，与旧T03开发实例不兼容时明确拒绝；正常重启自己B端haib即可，不重新登记。清理区分本地/自有SSH与云端释放未核验，无stop/PID接管接口。

旧hai-bridge start始终保留“桥接+一次Codex，退出一并清理”的原语义；旧haib裸工具参数在新入口拒绝，并提示迁移为haib codex -- TOOL_ARGS。

## 验证范围

T05历史本机Node22/24各312/312、79模块语法通过，新增14UI/CLI/真实Writable测试与1合成桥接百次刷新零上游；[TUI证据](../explore/2026-11-26-haib-tui/README.md)。T06另增交付包/集中脚本回归；这些不替代Windows实际显示/缩放/Ctrl-C，[交付边界](shared-upgrade.md)。

T03本机Node22/24各270/270回归通过，临时离线安装使用两实际Node工具进程和一SSH TCP替身；v1/v2合成HAI、不同cwd、取消/退出隔离、桥接关闭合成SSE不重放、信任/权限/路径保护均覆盖。[独立工具历史证据](../explore/2026-11-26-haib-independent-tools/README.md)。T04本机两环境各297/297、76模块语法通过，新增统计/保存/轮转/失败保留/收尾竞争等27项，并扩展同一离线安装测试检查持久化。[统计历史证据](../explore/2026-11-26-haib-statistics-history/README.md)。真实Windows/WSL/Mac-B、多终端TTY、ACL、VPN/睡眠/外链和长期稳定性仍待独立验证。本轮没有真实模型请求、服务部署、凭据迁移或commit/push。
