# 验证记录

## 0.6.2 客户端默认自动审核（Windows / WSL）

haib codex 与旧 start/codex 入口默认自动审核，保留显式沙箱、权限 profile、审批策略和 Windows MXC。新增默认参数、子命令位置、显式参数优先级与两个独立工具启动的断言；review 使用配置兼容路径。

Windows Node 24.22.3：337项中329通过、8项原有平台条件跳过，无失败。WSL Ubuntu / Node 24.23.0：337/337通过，无跳过。两端语法检查84模块通过。回归只使用合成SSH/上游和临时身份，不调用真实模型。

本轮修正测试夹具的随机端口重复/重用、硬编码个人端口、OpenSSL重签证书方式、CRLF输出、Windows ACL警告预期、JSON路径断言和跨平台测试进程正常退出；没有改变设备认证或TLS协议。安装检查单独核对离线包哈希、安装版本、默认参数、已安装Codex的帮助解析和8项合成共享检查。实际模型任务、自动审核服务的模型调用、终端视觉和长期恢复不由这些检查证明。

## 0.6.1 Mac A入口（2026-11-29）

新增15项A参数/默认指针保全与安全拒绝、真实回环TLS+SSH替身、端口冲突与普通包隔离安装后的短/旧两个A入口回归；Node24/22均335/335、84模块语法通过。没有读取个人HAI凭据、改默认项/全局安装或连接真实HAI/ECS。传输/身份协议未变，已有B0.6.0无强制更新；实际Windows0.6.0↔Mac0.6.1混合版本链路仍未验。Windows升级脚本仅静态检查。[本批安全证据](../explore/2026-11-29-mac-publisher/README.md)。旧0.6.0历史包/失败记录保留，本批不commit/push。

## 0.6.0 T06集中交付（2026-11-26）

新增8项交付回归，Node24.14.0/npm11.9.0/OpenSSL3.6.4与Node22.22.2/npm10.9.7/LibreSSL3.3.6各320/320，无失败/跳过；npm run check各82模块通过。验证原配置JSON/身份元数据读取而不加载私钥、8项合成集中检查、取消/失败停止后续阶段与自有清理、在线help分支的注入替身、PowerShell静态安全路径、实际外层包文件/哈希及普通包隔离离线安装后执行交付脚本。

发现并修复macOS临时目录/var与/private/var入口比较导致脚本未执行却退出0的问题；实际解压/安装回归覆盖。首次候选319/320保留为失败，不当作通过；最终结果见[安全摘要](../explore/2026-11-26-haib-shared-delivery/README.md)。版本0.6.0，基线HEAD5b0491a、dirty=true，未commit/push，普通包/外层包均不带凭据，旧0.5.1资产不覆盖。

默认交付脚本替换TLS/设备/SSH为HTTP/readiness/TCP替身，以实际Node工具测试共享/隔离/统计/保存；本机没有真实HAI/ECS/模型/个人身份读取或安装变更。可选在线help必须显式选择，沿原身份/链路仅GET与Codex帮助，不推理；本机在线分支测试不是真实服务调用。PowerShell仅文本/结构检查，Windows执行、完整真实新CLI、TUI视觉/Ctrl-C/缩放、ACL/文件占用、WSL/其他B、VPN/休眠/A外链/长期稳定性仍未验。[升级步骤](shared-upgrade.md)。

以下T01—T05的未发布/版本/测试数描述为各批当时历史，不覆盖成新版实测。

T06另一次Node22并行候选为319/320、原因未定位，后续独立全量320/320；该间歇失败保留为待跟踪，不将所有运行都描述为稳定通过。

## 0.6.0 T05轻量TTY面板（2026-11-26，未发布）

最终Node24.14.0/npm11.9.0/OpenSSL3.6.4与Node22.22.2/npm10.9.7/LibreSSL3.3.6各312/312，无失败/跳过，79模块语法通过。新增15项：14UI/CLI/真实Writable测试和1实际合成桥接集成。首轮311/311通过后补恢复期间异步Writable错误保护，最终结果312，不跳过边界测试。

固定模板/统计schema、UTF8保守显示宽度/窄矮窗口、计时/历史/最近事件、毒化字段不泄露、文本/JSON/非TTY/TERM=dumb降级、事件/resize不立即重画、输出阻塞暂停帧、信号/退出/启动错误一次恢复、UI失败不破坏桥接及真实Writable未完成回调/恢复期间错误均通过。真实本机合成HTTP/TLS桥接getter100次刷新，上游GET/POST和请求计数不增加；重复实例不获getter。离线安装含两个ui模块，白名单仍拒绝私密文件/子目录。旧start/独立工具回归保留。

[安全摘要](../explore/2026-11-26-haib-tui/README.md)不是Windows报告或原始stdout。没有真实HAI/模型/ECS/SSH调用、个人安装/身份迁移或VPN/MDM改动；版本仍0.5.1，未commit/push或生成新版交付包。Windows Terminal/PowerShell/WSL字体/备用屏幕/缩放/Ctrl-C、ACL、VPN/休眠/A外链、强杀/掉电与长期运行未验。伪TTY/真实Writable不当作实机TUI效果证明。

## 0.6.0 T04统计与安全历史（2026-11-26，未发布）

新增27项（8统计/12历史/7集成）；本机Node24.14.0/npm11.9.0/OpenSSL3.6.4与Node22.22.2/npm10.9.7/LibreSSL3.3.6各297/297回归，无失败/跳过，76模块语法通过。共享haib启用本次/累计统计及有限JSON/JSONL；旧start/connect-app不启用观察/写入钩子，旧已交付包不变，版本暂仍0.5.1。

覆盖received/accepted/唯一终止及model/probe/other分类、本地控制排除、有限安全schema、观察器失败隔离、认证前不提前消费正文、Unicode/压缩正文字节、四并发渐进SSE/取消/主动shutdown、429/503原样返回不重放。active只在内存；HTTP completed不当作模型任务成功，字节不折算token/费用。

历史验证包括30秒周期及正常退出保存、累计恢复/初始化期间计数合并、串行原子替换/关闭后不再写入、3个各1MiB日志与256条队列上限、损坏/坏schema/权限/符号链接/目标改动/磁盘模拟/队列溢出禁用写入、旧资产及残留/替换锁保留。延迟最终保存期间HTTP监听仍由旧实例持有，后续拥有者正确恢复累计；既有临时离线包双工具测试同时检查metrics与写锁释放。桥接快照schema2/统计schema1，旧T03开发快照安全拒绝，HMAC线协议/设备身份不变。

[安全摘要](../explore/2026-11-26-haib-statistics-history/README.md)由助手整理，不是原始stdout或Windows实机报告。没有真实HAI/模型/ECS/SSH调用、个人profile/凭据迁移、VPN/MDM改动、交付新包或commit/push；仅临时合成身份、回环HTTP/TLS、SSH/工具替身与离线安装。TUI未实现，Windows/WSL/Mac-B、NTFS替换与ACL、真实TTY、VPN/睡眠/A外链、掉电/强杀/长期稳定性未验证；残留锁不自动清理，不承诺零丢失/完整审计。T01—T03历史记录保留原值。

## 0.6.0 T03独立工具与新haib源码入口（2026-11-26，未发布）

新增16项独立启动/程序定位/CLI测试；本机Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6各270/270回归，69模块语法通过，git diff --check通过。旧start测试仍覆盖合并生命周期；旧已交付包不改变，新源码bin/haib已拆分，版本暂仍0.5.1。

一个共享实例供两个不同项目工具使用：正常、非零、重复取消和启动失败不停止其他工具/桥接；实际临时离线包中的两个Node工具与一SSH TCP替身验证相同语义。缺桥接、缺工具、旧/陌生监听、错秘密/配置、模型缺失、私有/祖先/链接项目拒绝，不自动启动服务或下载。默认status/重复haib零上游，帮助/替身不发模型POST；合成SSE关闭取消一次、无重放，桥接退出不跨终端杀工具。v1/v2合成HAI均可启动，既有v2合成身份文件未修改。

Windows参数分支保留显式read-only/backend，token仅在子进程环境，安全报告不含凭据或原错误。初次直接node --test单文件时，14项通过、离线打包项因没有npm_execpath按约拒绝；改用规定npm test后完整通过，不是产品网络/设备失败。

[安全摘要](../explore/2026-11-26-haib-independent-tools/README.md)是助手汇总，不是Windows实机结果；没有真实HAI/ECS/SSH请求、个人身份迁移、VPN/MDM改动或commit/push。TUI/统计/持久化未实现，新Windows/WSL/Mac-B、多终端TTY、ACL、VPN/睡眠/外链与长期恢复另验。T01/T02历史记录不改写。

## 0.6.0 T02内部共享运行时（2026-11-26，CLI未启用）

新增21项（7状态/14运行时）；Node24.14.0/npm11.9.0/OpenSSL3.6.4与Node22.22.2/npm10.9.7/LibreSSL3.3.6均254/254、66个.mjs语法检查通过。临时离线安装含新增runtime模块，旧CLI及213+20项历史回归保留；未交付新Windows包，版本仍0.5.1，未commit/push。

实际两个Node拥有者进程竞争只产生一HTTP服务/一自有TCP SSH替身；陌生监听、旧Bridge、错配置/token不接管、无Bearer泄露。状态/重复启动零上游，控制路由隔离，MAC/重放/大小/超时/限速/容量受限。就绪GET检查single-flight/5秒缓存，新attempt/过期作废旧ready，不因读取快照探测HAI；固定TLS失败不输出原错误或猜测证书原因。

v1合成HAI/v2独立mock认证就绪通过；v2 mock SSE关闭取消一次/活动归零/不重放。observer/取消/重试耗尽/SSH停止超时/local close失败保持自有清理和不确定状态。没有真实HAI/ECS/SSH请求或个人身份/VPN/MDM改动，云端释放仍not_checked。

[安全摘要](../explore/2026-11-26-haib-shared-runtime/README.md)不是原始stdout/Windows结果。独立多工具/新haib CLI、历史保存和TUI尚未实现；实际B平台、TTY/ACL、VPN/睡眠/A外链与长期恢复待独立验收。

## 0.6.0 T01基础施工（2026-11-26，未发布）

本机Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6均233/233回归通过；新增20项参数解析/Agent边界/纯本地控制协议测试，原213项保留。两环境npm run check均61个.mjs语法通过。实际临时离线打包/安装覆盖新增目录，旧CLI/start/haib和合成工具流程仍通过；git diff --check通过。

版本仍0.5.1，新haib语义未接入。控制协议是纯模块测试，不是HTTP身份入口/竞争已上线；共享运行时、限速执行器、状态/统计保存、TUI与多工具均未完成。历史保存规则已批准写入[方案](haib-shared-plan.md)，不会采集正文/秘密。没有真实HAI/SSH/ECS请求、个人身份迁移、VPN/MDM修改或commit/push，旧干净程序包保留。

[安全摘要](../explore/2026-11-26-haib-foundation/README.md)是助手汇总，不是Windows新结果；新Windows/WSL/Mac-B、TTY/ACL、VPN/睡眠/外链和长期稳定性待独立验证。

## Windows 实战与 0.5.1 封装（2026-11-25）

证据来自用户终端日志与反馈，不是助手在Windows直接执行。Codex 0.171.0 / Node24.22.3 / win32，真实v2 provider为hai-bridge。首次完整验收显示read-only且读取命令被策略拒绝，原报告FAIL保留；Bridge能返回模型回复，不等于B工具权限正常。

用户随后无模型sandbox/managed workspace读写检查成功，再显式workspace-write + windows.sandbox="mxc"运行真实任务：读取合成项目、仅将src/sum.mjs的减法改为加法，模型内4/4测试成功；第二次任务读取已修复文件，独立终端4/4通过。其间一次独立测试命令因粘贴粘连报MODULE_NOT_FOUND，最终正确命令通过，不归因Bridge。用户最新反馈临时haib交互式启动正常。这些任务已实际计费，不为了补原报告再次重跑。

0.5.1将参数封装为平台默认、保留显式只读/权限/backend选择，新增haib与use-client路径指针。npm test本机212/212、npm run check通过；临时密钥/回环上游/SSH和Codex替身，实际离线打包/安装/异地短入口及默认指针回归通过。最初受限沙箱运行因listen EPERM失败，在获准回环测试环境重跑全部通过；不是Windows产品结果。官方OpenAI Docs页面访问403，兼容依据为用户实测和本机CLI解析，不声称核验官方最新支持范围。

新包Windows安装/haib.cmd、原集中脚本重跑、自动无模型工具权限预检、A外链/根轮换/撤销实机、VPN/休眠、Windows ACL、WSL/其他B系统和长期稳定性仍未验证；不将原FAIL改写为PASS。[安全证据摘要](../explore/2026-11-25-windows-launcher/README.md)。

## 分批归档与 npm 生命周期防护（2026-11-25）

按用户要求在本地分批commit，不推送；共享文件拆分暂存，再用独立临时快照验证，不覆盖工作区修改。首个0.5.1候选包保留原git_dirty/哈希，提交后可另生成干净构建，不改写先前交付记录。

隔离快照使用Node22.22.2/npm10.9.7时发现既有打包测试执行prepare，尽管命令带ignore-scripts；本机npm10所用pacote目录prepare路径未检查ignoreScripts。首批相同代码在Node24.14.0/npm11.9.0为144/144，表明这是既有打包兼容/防护缺口，不是Windows模型/设备认证失败。

修复为在调用npm前拒绝prepare/prepack/postpack/prepublish/prepublishOnly/preinstall/install/postinstall hook，保留手工npm run publish快捷入口。回归要求hook存在时连不存在的npm路径都不调用，输出目录不创建；原源码/脚本不删除，不在业务系统执行脚本。

LibreSSL 3.3.6 不接受原测试夹具的 x509 -days 0。只调整过期叶证书测试：以临时 CA/CSR 和显式过去的生效/到期日期签发，并断言已经过期；未跳过测试，未改变运行时证书校验或真实证书。

最终源码回归：Node22.22.2/npm10.9.7/LibreSSL3.3.6 的索引快照 213/213，Node24.14.0/npm11.9.0/OpenSSL3.6.4 的工作区 213/213，均无失败/跳过；npm run check、53个 src/bin/scripts/test 模块语法检查及 git diff --check 通过。新增一项生命周期 hook 防护测试，原212项是上一候选构建的历史记录，不改写。当前受限环境仍因回环监听 EPERM 首次失败，获准本机合成回环测试后重跑通过；不把环境失败隐去。

代码按清理、打包防护、设备认证/诊断、集中验收、0.5.1封装五批提交，文档/证据另为一批；[分批安全摘要](../explore/2026-11-25-windows-launcher/results-commits-local.json)。未推送，没有真实 SSH/HAI/模型请求、个人凭据迁移或 VPN/MDM 修改。新的普通包应在文档提交后从干净工作区生成，并以各自 release.json 为准；原候选包保留。

## v2 双机时间差修复（2026-11-25，前批历史）

用户 Windows 已完成 v2 登记/批准，但首次 check-device 只有第一项失败、B 自有两端口释放成功。后续[用户诊断原文](../explore/2026-11-25-device-auth/diagnostic-windows-user-clock-skew.json)确认 TLS 已验证、挑战HTTP200、B算出121853ms剩余时间而旧代码上限120000ms，随后本地503/authentication_unavailable。HTTP Date 秒精度估计 A-minus-B 为1465ms，不把这个值当作毫秒级准确的时钟测量。审批/挑战成功不等于会话/模型协议验收通过。

B 修复使用受信 TLS 响应中的 A 时间及请求耗时计算有效期，不直接比较两机墙钟；保守扣除1秒精度/往返耗时，缓存使用 B 两种相对时钟。A挑战/会话期限、签名格式、身份、撤销及不重放保持不变；现有A无需为本次升级重启。新增7项回归先对旧代码复现4项失败，修复后完整 npm test 183/183及 npm run check通过。[本机修复摘要](../explore/2026-11-25-device-auth/results-clockfix-local.json)与用户失败证据分开。

覆盖 B 快/慢1853ms及2小时、运行中前后跳钟、单调时钟暂停的模拟睡眠、挑战/会话缺失/错误/不一致时间头、Date精度和耗时扣除、坏会话期限/不超期缓存、过慢挑战、失败报告安全HTTP边界。均为临时合成配置和本机loopback，没有新调用真实HAI或连接ECS/修改VPN/MDM；不证明真实睡眠或Windows修复后通过。下一次只升级 B 程序并重跑 check-device，保留现有设备登记。

## 个人设备认证 v2 初始本机批次（2026-11-25，历史）

独立schema2/app-device，未迁移个人凭据/默认项、未启动真实HAI/ECS、未commit/push或生成用户交付包。npm test本机176/176通过（保留原P0 158项，新增18项v2），npm run check及所有src/bin/scripts/test模块语法检查通过；普通包白名单/临时离线安装回归包含新模块且不包含身份。

临时密钥/证书/私有目录、实际服务器TLS、loopback TCP SSH替身与合成HAI覆盖：B单一私钥本机生成/不导出；邀请消费与pending/本机批准；错误签名/实例/挑战重放；CA/服务器pin/name/根过期/明文拒绝；会话过期自动刷新、旧会话拒绝/不重放；Unicode/四并发SSE/取消/429/503；撤销旧会话和活动流；A同公钥续订、临期/已过期叶启动续订；状态损坏/写锁/symlink/权限/签发键错配；v1隔离/default/CLI；HAI认证延迟到授权模型路径才读取；登记拥有者清理/外部端口保护；B15项集中检查及安全报告；A服务重启后一次401、下一新请求成功；合成工具启动器/本地项目边界。没有真实推理。

check-device是MOCK ONLY、自己拥有B HTTP/SSH的一次命令；本机替身15/15通过，不修改A、撤销设备或刷新A证书。Windows包装脚本已代码检查，Mac无PowerShell，未Windows实机运行。v1 check-app/try-hai/inspect-app明确不作为v2证据。

[本机摘要](../explore/2026-11-25-device-auth/results-local.json)是助手整理的摘要，不是原始stdout或跨设备报告。Windows/WSL/Linux/macOS-B、Windows ACL、真实HAI/工具任务、真实ECS/VPN/睡眠/强杀恢复与长期稳定性均未v2验收。历史v1 Windows21/21与真实5/5保留，不合并为v2通过。

## 本机生命周期与离线诊断（2026-11-25，上批历史）

起点为0.5.0 / fe3633f，本次工作区尚未提交或交付新包。npm test 158/158通过（相对137项基线新增21项），npm run check与所有src/bin/scripts/test模块语法通过。新增7项隧道拥有者异常/超时/竞争回归、2项应用失败清理、1项会话observer失败回收、11项应用离线诊断。首次最小observer复现对旧实现出现异步异常/测试等待不结束；仅终止已核实属于该合成测试的Node父/子进程，未启动真实SSH。新回归设有超时上限。

所有配置与身份来自临时合成fixture；实际mTLS/TCP仅loopback。inspect-app复用纯schema校验，元数据检查不读取SSH/TLS私钥、access.json或HAI auth内容；测试以读取白名单断言此边界，毒化错误/配置/证书不进入摘要。覆盖默认指针、期限/错配、权限/直接symlink、端口占用不接管、独占报告和CLI参数拒绝。Windows ACL测试仅注入win32分支，不是Windows实机。

[本机安全汇总](../explore/2026-11-25-lifecycle-diagnostics/results-local.json)是助手整理的测试摘要，不是原始stdout。普通打包/临时prefix离线安装回归仍通过，但没有生成供用户安装的新交付包。本次未改现有个人默认项/凭据、未连接ECS/真实HAI、未发送模型请求或改VPN/MDM。

Windows/WSL新版生命周期、A外层实际中断/云端释放、VPN/睡眠/父进程强杀、实际工具任务与长期稳定性仍未验收。正常stopped仅确认本机自有清理；远端释放为not_checked。历史Windows21/21及0.4.0真实5/5保留，不合并为新版通过证据。

## publisher体验与隔离修正（2026-11-21，历史）

代码提交7236950，版本号仍0.5.0。npm test最终137/137通过，npm run check与src/bin模块语法检查通过。新增5项回归：OpenSSH成功诊断分片/CRLF/重复/错误元组与每次重连独立确认、停止后不误报、publisher传递正确转发元组、中文状态边界、npm快捷入口与文本/JSON隔离。[安全汇总](../explore/2026-11-21-publisher/results-local.json)明确是助手整理的本机模拟结果，不是原始stdout或Windows实测。

另修正旧缺省publisher错误测试：显式使用不存在的临时profile-dir，不能依赖用户没有保存默认项。提交前首轮重跑发现该测试读到用户个人默认项并误启动测试自有publisher；已对确认归属的测试子进程发送TERM，随后只读ECS ss未见18083监听，没有HAI/模型请求、云端配置或用户其他进程修改。隔离修正后最终回归使用本地替身，不再启动实际SSH；该次正常清理观察不证明异常断网/强杀回收。

旧端口冲突的用户root输出确认是旧sshd反向监听；用户随后提供空监听结果，记录为该次占用清除。用户再次启动后的listening/starting仅表示前台尝试，没有完整新版forward_ready/真实工具任务报告，不标记其验收通过。无法从旧会话元数据断言具体因某次开发、MDM、休眠或版本造成。

当前Windows mock21/21与0.4.0真实HAI5/5仍有效，分别保留原报告；0.5.0启动器/新版提示、Windows真实Ctrl-C进程树、WSL/Linux/macOS-B、A异常恢复、VPN/休眠和长期稳定性仍未验收。状态提示不是异常清理修复，后续见[开发交接](next-development.md)。下文按批次保留历史，不把当时前台运行描述当作现在的进程状态。

## 日常启动 0.5.0（2026-11-21）

新增16项默认回归后，本机132/132通过；npm run check、36个src/bin/scripts/test模块语法检查通过。setup-client私下复制已有B身份并保留端口/重连预算，setup-publisher只写原配置路径。start管理一次B连接与Codex，在固定mTLS及GET模型检查之后才启动工具；保持项目cwd、token仅子进程环境，不改全局Codex配置或网络权限。

覆盖正常/非零退出、启动前/握手中/工具运行中取消、TLS超时、缺失Codex、终止SSH认证失败不重启工具、既有HTTP/TLS监听保护、私有目录及symlink拒绝、CLI参数拒绝、Windows定向自有活跃PID终止/失败回退逻辑。实际普通tgz独立prefix离线安装后，异地项目中setup-client→start→合成Codex --help→退出/端口释放通过；测试使用合成HAI、真实mTLS、TCP/OpenSSH子进程替身，没有真实HAI调用或新网络路径。

[本机安全摘要](../explore/2026-11-21-session/results-local.json)仅记录测试结果，不含身份或业务内容。Mac未安装PowerShell，新增windows-session-checks.ps1经过代码检查但未实际运行；它供Windows一次校验/安装/导入后连续两次start -- --help，不做推理。Windows/WSL新版本实机、Windows Ctrl-C真实进程树、完整工具读写任务、A外层/VPN/休眠与长期稳定性仍未验证；旧0.4.0真实5/5用户报告不替代这些项目。既有A publisher未接管、重启或停止。

## 最小真实 HAI 应用接入 0.4.0（2026-11-20）

用户明确确认可尝试个人 Windows → 个人 ECS → 公司 Mac HAI 的既有路径。本轮新增隔离 --hai 配对/随机 token、固定 A loopback 上游及逐请求认证读取、B try-hai 与 Windows 私有一次试用包；check-app 和原 mock 交付仍只接受 mock。无 VPN/MDM/系统登录/云端权限修改，不导出 HAI key。

用户随后提交 [Windows 真实调用完整报告](../explore/2026-11-20-hai-app/results-windows-user.json)：0.4.0、win32、Node24.22.3、application-cli-real-HAI-B-ECS-A、mock=false，5/5 pass；真实模型列表与Responses SSE完成，结束后自有HTTP/TLS隧道端口释放。报告14个模型、配置模型可用、用量input11/output5 tokens。Windows→ECS→Mac→HAI最小真实流式调用据此记为通过（用户提供完整报告，非助手直接执行）。实际AI工具任务、WSL、A外层恢复、VPN/休眠和长期稳定性仍未验证；[证据来源与边界](../explore/2026-11-20-hai-app/README.md)分别保留，不与本机报告合并为一次调用。

新增11项合成 HAI 回归，默认116/116本机通过，npm run check 与模块语法检查通过。覆盖真实/模拟身份互斥、B-only交付、危险配置与公开 mock token 拒绝、A 凭证替换/文件更新、Unicode SSE、只读列表不发POST、显式单POST、429/503无重试、报告隐私/独占输出及离线安装。TLS 与本机 TCP 子进程替身不代表真实 SSH/ECS；Mac 无 PowerShell，Windows 结果来自上述独立用户报告。

Mac 真实已认证 HAI 模型列表HTTP200，14个模型，配置模型可用。随后仅发送一次固定无敏感短提示词，经本机 B 客户端适配器 → A mTLS bridge → HAI，HTTP200、response.completed成功，报告用量input11/output5 tokens。无正文或凭证日志，[原始安全报告](../explore/2026-11-20-hai-app/results-mac-local.json)明确标记 Mac-local-client-TLS-A-real-HAI-not-B-ECS-A。这是一次计费调用，不重复发送；不证明 Windows/WSL/ECS端到端或实际 Codex 会话。

助手自有旧 mock publisher 已正常停止0，新真实 publish-app 保持前台，A TLS18081与ECS loopback18083沿用既有路径；其listening/starting不代表远端就绪，须以B结果确认。操作与下一次集中试用见[真实接入](real-hai.md)。

后续Mac重复启动失败时，只读检查确认已有同配置publisher监听18081，mTLS /healthz返回200，未停止旧进程或新发模型请求。用户按说明继续后反馈“好的成功了”，记录为启动流程成功反馈；没有完整Codex任务/读写输出，不据此宣布工具任务已验收。

## 应用 CLI 0.3.0（2026-11-20）

本轮交付后，用户提供完整 Windows JSON：[原报告](../explore/2026-11-20-app-cli/results-windows-user.json)与[证据边界](../explore/2026-11-20-app-cli/README.md)。win32、Node 24.22.3、application-cli-B-ECS-A，21/21 pass，mock=true、hai=not_called。据此记录 Windows 新 CLI 的双向 TLS、协议与 B 自有 SSH 受控中断后的正式控制器自动恢复、无 POST 重放、清理与端口释放通过（用户提交报告，非助手直接执行）。原 JSON 未含 CLI 版本、包哈希或执行时间，不补造。WSL、A 外层恢复、VPN/休眠、真实 HAI 与实际 AI 工具会话仍未验证。

增加13项正式封装回归后，默认105/105本机通过。覆盖版本化mock配置、B-only身份导出/导入、输出不覆盖、凭证环境隔离、错误模式/版本/字段/端口/root/文件权限拒绝、TLS身份不匹配、证书/密钥文件夹带其他身份拒绝、单层ECS参数与保留旧默认检查、启动取消/端口冲突回收、认证失败不重试及安全报告。

集成用正式runApplication与check-app核心、真实双向TLS和受控loopback TCP子进程替身：显式结束自身B传输后，正式runTunnel观察退出、退避和第二attempt，旧流清理/无POST重放、新Unicode SSE、HTTP/TLS端口释放通过。不是探针主动restart；没有实际SSH加密或ECS/Windows/WSL网络验证。A publisher逻辑亦测试一次模拟网络退出后的有界重试与主动停止，但不是实际A外层端到端恢复。

私有B交付包实际tar白名单为普通runtime.tgz、Windows脚本、说明、bundle.json与固定四份B身份；不含A私钥/SSH身份/CA签名私钥/HAI。独立临时目录离线安装后，安装版CLI帮助与init-app-client加载配对成功，不依赖B的OpenSSL。Mac 无 PowerShell，Windows 结果来自上述独立用户报告，不继承旧实验Windows全部PASS。使用见[应用CLI](application-cli.md)。

实际Mac已用init-app生成新版身份，并以publish-app启动A TLS18081及出站SSH；B身份访问本机TLS健康GET为200，ECS18083通过只读ss确认仅为127.0.0.1。只停止助手自己拥有的旧实验进程，旧资产保留。这些 Mac 冒烟检查仅证明 A 入口及远端监听准备；Windows 端到端与 B 自动恢复另据上述用户报告，不证明 WSL 或 A 外层恢复。没有真实HAI请求。历史实验独立7/7回归通过，npm run check与新模块语法检查通过。

## 应用双向 TLS（2026-11-20，新约束）

Jamf/统一日志确认管理策略关闭 Mac Remote Login，旧系统登录链路暂停。新增独立应用 TLS mock 实验；9 项新增测试后，默认 92/92 本机通过。核心集成完整运行 19 项集中验收，通过真实双向 TLS 和不终止 TLS 的本机 TCP relay；单独检查 A 固定客户端指纹、非受信/错误用途的客户端证书、假冒 TLS 服务和占用端口保护。中转捕获的二进制中未出现测试 token、请求路径或合成回复明文（仅针对该 mock 测试样本，不宣称元数据不可见）。

B 交付包实际 tar 清单与白名单一致，只包含短期 B TLS identity，不包含 A 私钥、CA 签名私钥、HAI 配置、mydocs 或其他本机配置。解包后的代码已在独立目录加载配对并访问合成健康入口；不依赖 B 安装 OpenSSL。CLI 的毒化认证环境隔离、报告不覆盖和安全输出均实测通过。

Mac 实际已启动 A 应用 TLS 18081 与 A→ECS 出站反向隧道，ECS 的 18083 通过只读 ss 检查确认为 127.0.0.1 监听；此检查不证明 B→ECS→A 的端到端链路。最终本机 CLI 报告为 20 项通过（19 项核心验收加透明中转捕获检查），保存在 explore/2026-11-20-app-tls/results-local.json。

用户随后在收到最终 Windows 包与命令后回复“全部pass”，据此将 Windows 原生→ECS→Mac 应用双向 TLS mock 的集中验收记为通过（用户报告，未收到完整 result-windows JSON，不补造实际逐项数量/版本/计数）。[原始反馈与边界](../explore/2026-11-20-app-tls/windows-user-report.md)另行保存；本机报告不改写为 Windows 报告，WSL 仍未验证。

B 故障恢复由验收脚本主动重建自己结束的 SSH，不等于产品自动重连。A 外层故障、VPN/休眠、真实 HAI/AI 工具会话、生产权限/撤销与长期稳定性未验证。新的[验收说明](application-tls-validation.md)与 explore 实验 README 提供集中操作步骤；旧 11 PASS 不迁移为新架构证据。

## 验证层次

1. `explore/2026-11-19-forwarding/` 保存最初的 HAI 行为探索。
2. `npm test` 用本机模拟上游验证桥接协议、认证隔离和异常行为，不调用真实模型。
3. `doctor` 验证桥接及配置上游的模型列表；模拟上游标记 `mock: true`、`hai: not_checked`，不证明真实 HAI 可用。
4. `probe --infer` 验证 Responses / SSE；连接真实上游时发送一个极短的计费请求，本机 `dev` 则返回不计费的合成输出。
5. 在 Windows 原生与 WSL 各执行连接、诊断、流式生成和 Codex 任务，完成跨设备验证。

## 历史自动化覆盖（0.2.0及更早）

截至 2026-11-20，默认 `npm test` 共 83 项通过。原有 14 项覆盖错误 token 不访问 HAI、凭证替换与工具头保留、路径/方法限制、SSE 首块及时到达、取消传播、压缩字节保持、429 及重试提示保留、超时与凭证错误、1 MiB 请求体完整性、请求体大小限制、配对隔离与 key 轮换、配置限制、Codex 凭证不进入参数、SSH 安全参数和参数注入拒绝。

新封装增加 17 项：publisher/relay client 配置边界、独立双身份 profile 与本机 `ssh -G` 解析、不覆盖旧文件、显式模拟/配对模式、扩展 SSH 字段、离线 CLI、SSH 失败分类与退避预算、前台取消/子进程回收，以及模拟上游的明确诊断。重连和故障分类使用注入的模拟进程，不是跨设备网络实测。

这些检查针对真实代理边界和故障行为，使用临时 loopback 服务及临时目录，运行结束清理测试资源。

离线自检另增加 14 项，覆盖静态双层 profile、不读私钥/不改文件、配置与权限错误、复杂可执行规则拒绝展开、端口警告与释放、信任缺失/撤销/哈希/非默认端口、环境覆盖、Windows ACL 未检查提示及 CLI 输出/退出码。实际 Mac publisher 配置的离线检查为 pass；只证明本机准备项，不连接 ECS 或 HAI。Windows ACL 分支使用注入环境测试，不代表 Windows 实机已经通过。

## 初始探索结果

2026-11-19，Mac，Node.js 24.14.0，HAI 1.4.9：直接与中转模型列表均成功，错误 key 返回 401；直接与中转的 Responses 均返回 SSE 和 `response.completed`，两次生成合计 32 tokens。详情见历史资产。

## MVP 本机验证

2026-11-19，Mac，Node.js 24.14.0，HAI 1.4.9，Codex 0.163.0：

| 检查 | 结果 |
| --- | --- |
| 自动化集成检查 | 14 / 14 通过 |
| 桥接 token → HAI key → 模型列表 | 成功，14 个模型，默认模型可用 |
| MVP `probe --infer` | HTTP 200，SSE completed，2 个输出字符，11 input + 5 output tokens |
| 真实 Codex 经 MVP | provider 为 `hai-bridge`，返回 `OK`，进程退出 0 |
| 原生 Windows / WSL 跨设备 | 尚未实测 |

Codex 验证使用低推理、只读 sandbox、ephemeral 会话及 `gpt-6-luna`；Codex 报告 tokens used 为 10,556。短提示词仍包含代理自身的系统上下文，所以用量比裸 API 探针大。

初次 Codex 验证发现：全局位置的 `-c` 配置在本机版本的 `exec --ignore-user-config` 路径没有生效，导致回退到默认 provider，连接未成功并已停止。修正为把 overrides 放在 `exec` 子命令之后，随后 `--strict-config` 和真实生成均通过。此兼容问题已加入回归检查，详情见 [MVP 历史记录](../explore/2026-11-19-mvp/README.md)。

本机 `.local/client.json` 是单机测试配对文件，SSH target 为 A 的 loopback；用于 B 前必须改成 B 能到达的 Mac 地址或 SSH 别名。

## 历史系统SSH方案的待测清单（已停止推进）

截至 2026-11-20，用户已报告 Windows→ECS 及经 ECS 的 Windows→Mac 免交互公钥认证成功；认证测试时 Mac 的组列表不含 `admin`。Windows 经该链路调用实际 bridge + 模拟上游的 models 和 SSE 也已提供成功输出并确认逐段到达；不代表真实 HAI 模型 API、Windows Codex 或 WSL 端到端通过。

- Windows 11 原生 npm Codex 入口与真实 AI 工具集成（OpenSSH 及模拟链路已验证）。
- WSL 独立 SSH、Node.js 和 Codex。
- Mac 远程登录与 B 公钥认证的长期稳定性、权限变化及撤销。
- 同局域网及异地获准网络路径。
- 休眠、断网后的有限重连与使用体验。
- 长时间、多工具调用、超大上下文、并发和真实 compaction。

本机测试结果不能标记为 Windows / WSL 跨设备已通过。上述Mac系统登录及旧内层SSH待测项不再推进；当前app-tls的待测项以本页最新状态为准。

## 纯模拟 ECS 中继准备（2026-11-20）

为减少 Windows 手工切换，实验新增批量 PowerShell 脚本和固定下载接口：十项自动协议/并发/长流检查，可选一项交互式在途 SSH 中断与手动恢复。下载内容和 SHA-256 已本机核对，现有 14 项及实验 7 项测试通过。用户随后报告 Windows 批量脚本 11 PASS，且明确按提示中断并重新启动原来的 Windows 内层 SSH；据此记录批量检查及内层 SSH 手动恢复通过（用户报告，未提供完整新汇总日志）。此前独立实验 6 项结果属于新增下载接口前的记录。

[实验资产](../explore/2026-11-19-ecs-relay/README.md)复用实际 bridge，固定上游为临时 loopback 模拟服务，不读取真实认证或访问 HAI。原有 `npm test` 14 项与独立实验测试 6 项全部通过，`npm run check` 和实验脚本语法检查通过。6 项实验测试需按实验文档单独运行，未纳入默认 `npm test`。

Mac 本机冒烟测试确认健康检查、Unicode SSE、completed 事件及取消传播；取消后模拟上游 `activeStreams: 0`、`completedStreams: 1`、`cancelledStreams: 1`。Windows 已提供模型列表和 Unicode SSE completed 的完整输出，并确认逐段显示；Mac 随后实测 completed 计数增至 2、活动流归零。

Windows 取消长流后，模拟上游 cancelled 计数从 1 增至 2、active 归零；429/503 的状态码、错误体及 `Retry-After: 7` 均原样返回。用户的 requests 8 到助手复查的 11，正好包含两次错误 POST 和一次 models 查询，本轮没有观测到额外重放。后续批量测试补齐了上游 idle 超时、上游断线、四路并发、20 秒持续流，以及 Windows 内层 SSH 的在途中断、上游清理和手动恢复，当前模拟 MVP 的基础协议验证可以收尾。

仍未验证：Mac→ECS 外层故障恢复、自动重连、真实网络故障/休眠、WSL、真实 AI 客户端与真实 HAI 中继。测试服务和隧道是临时进程，11 PASS 不意味着常驻、完整权限收紧或真实 HAI 中继已获批准；当前无重放/恢复结论仅适用于本轮模拟场景。

## 新前台 CLI（2026-11-20）

新增 `init-publisher` / `publish`、`init-relay-client`，沿用 `connect`；使用独立配置、严格主机校验与有限连接重试，不重放模型请求。使用见 [中继 CLI](relay-cli.md)。

| 检查 | 结果与边界 |
| --- | --- |
| 默认本机自动化 | 31 / 31 通过，无真实模型请求 |
| 实验回归 | 独立 7 / 7 通过，按实验入口运行，未加入默认测试 |
| 新 Mac publisher 实际 SSH | 独立测试端口 18085 的 ECS 实际监听为 127.0.0.1；透过该端口取得的 SSH 主机指纹匹配 Mac |
| 新 Mac publisher Ctrl-C | 退出 0，18085 消失，旧 18083 隧道仍保留 |
| 新 Windows / WSL CLI | 尚未端到端实测；不能继承旧手工 Windows 11 PASS |
| 实际有限自动恢复 | 尚未验证内层、外层网络故障；本机测试只证明控制逻辑 |

此次 Mac 冒烟仅传输 SSH 元数据，无真实 HAI 或业务请求；没有接管原有隧道，也没有修改 VPN、安全组或 root 策略。下一轮重点是封装生命周期与恢复，基础模拟协议测试可以停止重复。

## 本机诊断与运行状态（2026-11-20）

先交付离线自检并在 45 项本机测试通过后单独提交；随后增加 4 项状态/提示测试，当前默认 49 / 49 通过。新增覆盖起停/等待事件顺序、失败/预算耗尽的安全原因与提示、等待中取消只停止一次，以及真实 CLI 的逐行 JSON 输出。CLI JSON 测试用临时本机 SSH stub，不连接远端；该 stub 测试仅适用于类 Unix，Windows 分支跳过，不能据此标记 Windows 实机通过。

实际 Mac 的既有 publisher 配置运行离线 doctor 为 pass，只查询本机文件元数据及已有主机记录；ECS 远端端口和实时指纹明确未检查。未启动新隧道、未修改信任/文件权限、未调用真实 HAI，也未替换旧运行中的测试进程。

## 纯本机开发模式（2026-11-20）

新增 14 项后，当前默认 63 / 63 本机测试通过。dev 复用真实 bridge，独立创建模拟上游和临时 client，覆盖 loopback、认证隔离、Unicode SSE、取消/错误/无重放、输出文件保护、启动失败与活动流清理、停止中断、local_only 和 CLI 隔离。临时 SSH 配置不参与该模式；历史 explore 脚本不改动。

Mac 实际运行新 dev CLI（随机端口）后，doctor 为 mock=true、hai=not_checked；probe 的合成 SSE HTTP200/completed、11个输出字符、input/output tokens均0。Ctrl-C退出0并输出 stopped；确认本次临时配置及目录消失。旧中继和历史模拟服务没有接管/重启。

CLI 环境隔离测试给子进程注入非真实的毒化认证值，仍只使用固定模拟凭证；未读取真实认证文件或调用真实模型。类Unix CLI SIGTERM测试通过，Windows该项跳过，不能标记Windows/WSL实机通过。原有默认测试和独立实验回归分开执行。

## 本地安装与版本交付（2026-11-20）

增加 7 项交付回归后，默认 70 / 70 本机通过；历史模拟实验独立 7 / 7 通过。npm run check、全部 src/bin/scripts/test 模块语法与 Git 差异检查通过。

覆盖版本信息从包位置读取而非当前目录、无配置离线输出、文件白名单/缺失入口、意外 npm 自动包含文件拒绝、私有包约束、禁用生命周期脚本、排除合成私密文件、SHA-256、一批产物不覆盖上一批、临时 prefix 离线安装及 npm bin 入口。探针 User-Agent 与 CLI 共用 package.json 版本。

Mac 实际安装包在含空格/单引号的独立临时目录使用，远离源码目录执行 --version 和帮助；安装后 dev 打印的两条安全引用命令实际执行，doctor mock=true/hai=not_checked，SSE completed=true、input/output tokens 均为0。SIGTERM 退出0且临时配置已删除，临时安装目录由测试清理。未改系统全局安装，未访问真实 HAI/SSH，未接管旧服务。

Windows 引用规则有注入测试；安装后 dev 的 Unix SIGTERM 检查在 Windows 跳过，Windows .cmd/PowerShell 与 WSL 实机结果仍未取得。交付方式见 [安装说明](installation.md)，此批不等于真实中转已获授权或端到端已验证。

## B 端集中生命周期入口（2026-11-20）

版本0.2.0增加check-lifecycle，新增13项后默认83/83本机通过。它自己管理一条专用内层SSH，默认不起故障注入；显式--interrupt-ssh后才结束自己的SSH子进程，保留控制循环观察退避、后续attempt与HTTP/统计恢复。报告保存安全元数据，不含token/目标/身份路径/原stderr/模型文本；Mac外层等未测项另列。

本机集成使用实际bridge、历史模拟上游、独立loopback TCP转发替身，验证在途流中断、取消统计、自动重建控制、无多余请求迹象、恢复后新SSE、主动停止和端口释放。刻意插入额外POST时正确报失败；非mock模型列表只发GET、不进入POST。另覆盖真实/dev/无界配置拒绝、原监听保护、模拟认证失败、超时、信号取消、报告独占创建及离线检查失败。

这里的传输替身不是OpenSSH，不证明Windows/WSL或ECS实际恢复。CLI启动前拒绝项由实际Node子进程执行；本轮未新建真实SSH连接、未停止旧隧道或模拟服务、未访问真实HAI。阶段2仍未完成，操作与报告判读见 [集中生命周期检查](lifecycle-checks.md)。
