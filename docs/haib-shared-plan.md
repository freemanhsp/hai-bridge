# 0.6.0 共享桥接开发方案

2026-11-26用户已批准施工。T01—T06实现共享haib/独立Codex/status、本次/累计统计与安全历史、轻量TUI，以及0.6.0交付包/一次Windows集中脚本。旧包不会自动更新，沿用原配置/身份，不改A/ECS。[命令操作](haib-shared-usage.md)，[升级与检查](shared-upgrade.md)。Windows实机结果独立记录。

## 命令与生命周期

T03已接入命令，T04统计/历史与T05面板已补齐：

- `haib`：一个专用终端前台运行共享B HTTP/SSH桥接，不启动Codex。
- `haib codex`：核验已运行桥接后，只启动本终端的Codex；多个项目终端可并用。没有桥接时提示先运行haib，不自动启动或后台化。
- `haib status`：核验本地实例并读取安全快照，不请求HAI。`--check`显式才做有界TLS/健康/models GET，不推理。
- `haib --plain` / `--json`：显式提供文本/JSON，默认TTY轻量面板已实现；刷新画面不请求上游。
- `haib codex --project PATH -- CODEX_ARGS`：工具参数在分隔符后原样转交；`haib codex --help`是Bridge帮助，`haib codex -- --help`是工具帮助。

重复haib通过可信实例核验后退出0，不启动第二条SSH；未知监听拒绝接管、不杀进程。启动竞争由实际端口绑定裁决，不靠预检结果。退出一个Codex不停止共享桥接；桥接Ctrl-C取消自身连接，但不跨终端强杀其他Codex。没有stop接口、PID管理或守护服务。

旧`hai-bridge start`保持“连接+一次Codex”生命周期。原凭据/设备批准、A服务和ECS设置不变；完成新版后升级B普通程序包，不重新登记。Claude Code不实现，只保留静态Adapter边界；当前只注册Codex。

## 职责与批次

| 批次 | 内容 | 本轮状态 |
| --- | --- | --- |
| T01 | CLI纯解析、Codex模块/兼容出口、静态registry、本地协议、有限打包白名单 | 已实现并接入源码 |
| T02 | 共享HTTP/SSH、可信重复启动/竞争、本地status、分层就绪/退出 | 已接入haib；旧start/connect-app不启用 |
| T03 | 核验共享实例后独立运行Codex，多终端隔离；接入新CLI | 已实现，历史本机270/270 |
| T04 | 本次/累计统计、安全事件、JSON/JSONL持久化 | 已实现，历史本机297/297 |
| T05 | Node原生TTY/ANSI、文本/JSON降级、终端恢复 | 已实现，历史本机312/312 |
| T06 | 0.6.0版本、升级文档、普通包与一次B侧集中脚本 | 已实现；Windows执行仍待报告 |

新增`src/cli/`、`src/runtime/`、`src/agents/`、`src/observability/`，旧传输/认证模块暂留原处。Codex参数与进程逻辑抽到agents，src/client.mjs保留同一函数的兼容导出。observability归约安全快照并保存有限历史，ui只渲染快照，不接触配置/凭据或控制SSH。不会全面搬仓库或引入动态插件。

## 本地控制协议v1（T03已接入源码haib）

复用B现有HTTP回环端口，保留精确命名空间`/_haib/local/v1/`；控制请求绝不转发到A。T02新增local-http/bridge-state/shared-bridge模块：可选localControl钩子只在共享构造器启用，旧start/connect-app不添加接口、不改变生命周期。

1. POST identity：规范JSON正文只有`protocol: 1`与32字节随机`client_nonce`，不发送Bearer或本地token。
2. 服务签名回复：`protocol/client_nonce/challenge/instance_id/profile_digest/origin/mac`。challenge由服务器独立随机产生；instance_id每次启动重生成；origin必须精确为`http://127.0.0.1:PORT`。
3. POST status或check：签名上述身份上下文及`method/route/body`；body只允许空对象。实际HTTP方法/路径必须与签名字段一致，身份证明通过才发请求。
4. 回复签名`protocol/request_hash/status/body`；客户端核对完整请求摘要和实际HTTP状态。正文由handler挑选安全快照字段，签名本身不等于脱敏。

所有MAC为HMAC-SHA256，由现有B本地token通过`hai-bridge/local-control/v1/key`用途派生密钥；identity/request/response各自域分离。nonce、challenge、instance ID、摘要和MAC用64位小写十六进制编码。核验MAC用常量时间比较，不输出密钥。

profile_digest绑定模式、传输、SSH目标/端口、relay/local/tunnel端口、模型及公开配对/设备信任身份（含CA摘要）；不绑定程序版本/安装路径、不读取私钥或token。换本地token仍会改变HMAC密钥，因此不能冒用旧证明。

线格式采用键名排序的规范JSON；拒绝非规范/重复字段、未知schema字段、原型污染、accessor、循环、非有限数。正文/完整消息最多16KiB、深度12、节点2048。challenge最多256条，15秒过期；MAC/上下文正确才消耗一次。过期依据服务器自己的墙钟及单调经过时间，不比较两端绝对时间；服务器跳钟/睡眠作废旧挑战。入口已执行全局16次/秒、突发32次、8个在途控制上限；正文2秒、控制总35秒截止，校验Host/Origin/content type，不接受Bearer或编码正文。无CORS/任意URL/stop接口。

证明的是“持有相同B秘密且声明相同配置的实例”，不是硬件/代码认证，也不隔离能读取同用户凭据的恶意程序。共享构造器拒绝公开token的v1 mock；v1真实、v2随机本地token的mock/真实可以使用，旧mock命令保留。升级程序不改变A认证或设备批准。

## T02状态、就绪与清理

实际HTTP绑定裁决竞争；失败者只核验已存在实例，不启动SSH、不结束未知监听。控制客户端用原生回环HTTP，不使用代理环境、不跟随重定向、不重试，初始请求不发token，后续只发域分离MAC。快照字段/schema严格白名单，绑定实例/配置/模式/传输。

状态只读不访问A；首次SSH attempt和显式check做固定TLS探测、健康GET/models GET，GET正文最多256KiB、整体32秒预算。v2必要的设备挑战/session控制POST仍由原认证层执行，不是模型推理POST，不计为新网络路径。模型不匹配、TLS/健康/models不可用分别给安全类别，不读取原始错误推断VPN/证书原因。

并发检查合并为一次；同attempt成功缓存5秒，快照ready到期自动变false且不刷新上游，旧检查时间/结果保留，不能把这个变化当作已经断网。SSH新attempt/退出立即作废旧缓存，迟到结果不能恢复旧ready。自动检查失败仍保留桥接供诊断；致命SSH错误/预算耗尽结束本次服务。

退出先取消本次检查/控制并停止新请求，再关闭自有SSH/外发连接；T04在HTTP监听仍由本实例持有时收敛终止事件、排空历史并保存，之后释放写锁和监听。重复信号、启动中取消、SSH_STOP_TIMEOUT/local close失败均不影响外部监听；云端释放保持not_checked。共享运行时不启动或管理Codex；T02竞争测试不证明多工具隔离，T03独立测试另记。

## T03独立启动边界

agent-session在异步加载前注册本次取消；选择既有配置、检查项目realpath，再通过静态Adapter只读取文件元数据/PATH确认Codex已安装。项目与配置/配对目录互不包含，拒绝凭据父目录及指向私有目录的链接。解析好的程序入口用于同一次spawn，不执行安装器或再次搜索程序。

本地身份签名核验先于check，check严格检查同配置模式、就绪缓存及模型可用；失败不构造任何HTTP/SSH服务。Adapter只收到origin/model/local token及本次argv/env/cwd，没有SSH/设备私钥/A凭据配置。工具启动/取消/退出只管理自有child，不调用共享服务stop；桥接停止也不跨终端结束工具。

新bin/haib接入纯解析/文本或JSON分发，help/version离线，工具参数强制--分隔。旧hai-bridge start保留原合并生命周期；新裸haib不再是旧别名，旧已交付包仍未自动更新。T03历史批次尚无统计/历史保存；T04已补齐，T05已实现TUI，新的Windows结果仍待验证，不改个人安装。

## T04统计与历史数据保存（已接入开发源码）

桥接安全快照为schema2，statistics与metrics自身schema1；HMAC线协议仍v1，设备身份不变。快照含current/cumulative/active/persistence/recent_events，schema严格白名单；旧T03开发实例安全拒绝，升级时正常重启自己B桥接即可。received包含本地拒绝，accepted只表示B本地检查通过；每请求唯一终止分类，不把HTTP完整结束当模型任务成功。所有本地控制排除，model/probe/other独立；字节从原limiter/可选Transform观测，不新增data监听提前消费正文。

热路径在内存；当前活动/连接状态每次启动重置，累计历史另存B个人profile的`runtime/<profile_digest>/`，不在项目、安装目录、Git或普通包。只有共享桥接写入，工具进程不写：

- `metrics.json`：schema、配置摘要、最后保存时间及累计请求/终止分类/字节/重连/运行时长。每30秒串行保存、正常退出再保存，同目录临时文件原子替换；强杀可能丢最近一个间隔。
- `events.jsonl`、`events.1.jsonl`、`events.2.jsonl`：只保留有界安全生命周期/检查/HTTP异常事件，每个最多1MiB。异步队列有上限，只处理精确自有目标、拒绝符号链接；不递归清理。
- TUI近期20条事件放内存，不为每个正常请求写完整日志；本地状态查询不制造日志风暴。

队列最多256条；.writer.lock只含随机实例标记。CLI选择的profile根决定保存位置，--client-config不会把记录放到配置旁边；内部runSharedBridge未显式提供historyRoot时仅内存。只有实际绑定HTTP的拥有者打开历史，重复/失败竞争者不读写。存在、残留或被替换的锁不自动接管或删除；损坏/不安全/队列溢出会禁用本次写入。具体文件、计数与恢复限制见[历史使用说明](haib-history.md)。

不存提示词、回复、headers、query、原始stderr/异常、任意路径、私钥或token。字节是B观测的HTTP正文字节，不是TLS/SSH完整流量，不估计token/费用，不把HTTP2xx当模型任务成功。

损坏schema、磁盘满/权限、Windows文件占用等保留旧文件、禁用本次持久化并安全警告；内存统计和转发继续。正常收尾在服务所有权释放前完成，避免旧写入覆盖新实例历史。历史accepted可因崩溃大于terminal，不编造结局补平；active/ready不从历史恢复。Windows ACL、原子替换和异常退出需独立验证，不承诺完整审计/零丢失。

## 验证与交付限制

T05的src/ui/format与panel只读本地安全快照，HTTP真正拥有者才提供getter；首次绘制后每秒至多刷新一次，不调用本地控制或HAI，不驱动保存。非TTY/TERM=dumb/unknown和显式plain/json不画面板，重复实例不画第二面板；背压暂停刷新、缩放下一tick排版，正常/信号/错误恢复备用屏幕/光标。输出损坏与强杀不能保证恢复。[面板说明](haib-tui.md)。

T05新增15项，两Node环境各312/312、79模块语法通过；含14项UI/CLI/真实Writable恢复期间异步错误及1项实际合成桥接100次刷新零上游/计数不变。UI模块纳入有限白名单，临时离线安装导入通过。[面板安全证据](../explore/2026-11-26-haib-tui/README.md)。

T01回归与临时离线安装只使用合成配置/服务/工具，不调用真实HAI，不碰日常实例；新增目录有限白名单、private=true及npm hook防护保留。`npm run check`改为递归检查bin/src/scripts/test的.mjs语法，不读取profile或执行模块。

T01本机Node22/24各233/233回归、61模块语法通过，新增20项基础测试；[历史证据](../explore/2026-11-26-haib-foundation/README.md)不证明后续批次完成。

T02新增7项状态和14项共享运行时测试，含两个实际Node进程竞争及v1/v2合成TLS/设备请求、mock SSE停止清理；Node22/24各254/254、66模块语法通过。[共享运行时证据](../explore/2026-11-26-haib-shared-runtime/README.md)不改写T01的233项历史记录。

T03新增16项独立启动/CLI/解析程序安装测试，含离线包中的两实际工具进程和一SSH TCP替身、v1/v2合成HAI与身份不改；Node22/24各270/270，69模块语法通过。[独立工具证据](../explore/2026-11-26-haib-independent-tools/README.md)。

T04新增27项（8统计/12历史/7集成），Node22/24各297/297、76模块语法通过；覆盖Unicode/压缩、四并发渐进SSE/取消/429/503不重放、唯一终止、观察失败隔离、原子保存/轮转/坏schema/权限/锁/磁盘与队列失败、停止保存先于监听释放和累计恢复。既有离线安装双工具测试同时核验历史和写锁释放。[统计历史证据](../explore/2026-11-26-haib-statistics-history/README.md)。

T05已补齐纯显示TUI/限频/终端恢复/非TTY降级；T06提供一次B侧集中交付。默认脚本用HTTP/readiness/SSH-TCP替身和两实际Node工具检查共享/隔离/统计/保存/自有清理；不证明真实TLS或完整CLI。显式在线help才使用原身份和链路做GET/工具help，不推理。不重复或改写前批历史证据。

本机通过不等于Windows/WSL/Mac-B端到端通过。外层交付包先校验可信SHA-256再解压执行；普通npm包仍仅含运行代码和正式文档，无凭据。安装只更新B程序，无需重登记；本轮未commit/push、未部署服务或调用真实模型。实际TTY/ACL/长期恢复需另验。
