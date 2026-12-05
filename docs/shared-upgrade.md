# 0.6.x：Windows 一次升级与集中检查

0.6.2：B 客户端工具默认 --approve-for-me 自动审核，保留显式权限/审批参数和原设备身份。交付/检查脚本接受 0.6.0、0.6.1、0.6.2，并在报告中记录实际版本。

0.6.1仅新增A快捷入口，已有B0.6.0不必因此升级。交付/检查脚本现在接受明确的0.6.0或0.6.1，报告记录实际运行版本；不表示任意未来版本兼容。以下保留0.6.0文件名示例，收到0.6.1外层包时只将第一行包路径改为实际hai-bridge-0.6.1-shared-delivery.tgz，并使用其可信新哈希，不能混用旧哈希/脚本。Mac A优先普通包，见[Mac安装](mac-publisher.md)。

仅适用于已有成功真实 HAI 配置的 B。程序与凭据分开：保留原 client.json、device/TLS 目录和 SSH 文件，不重新登记或审批。A 的既有 publisher、HAI、VPN 和 ECS 配置不变。

## 只传一个交付包

从可信 Mac 发送端取得 hai-bridge-0.6.0-shared-delivery.tgz 及其外层 SHA-256。包包含普通安装 tgz、Node 检查脚本、PowerShell 升级脚本、本文和文件哈希清单；没有配置、设备私钥或 HAI 认证。正式文档仍需遵守分享范围。

在普通 PowerShell 中运行下列整个代码块。先在自己的终端 Ctrl-C 停止旧 B 桥接/会话，避免继续使用旧代码；不停止 A。修改前两行，填入实际下载位置和可信发送端提供的外层64位哈希。不要仅信下载目录里的清单。

~~~powershell
& {
    $ErrorActionPreference = 'Stop'
    $haiBundle = (Resolve-Path -LiteralPath './hai-bridge-0.6.0-shared-delivery.tgz').Path
    $haiExpectedOuterHash = '替换为可信发送端提供的64位SHA256'
    if ($haiExpectedOuterHash -notmatch '^[a-fA-F0-9]{64}$') { throw '请填写可信外层哈希。' }
    if ((Get-FileHash -LiteralPath $haiBundle -Algorithm SHA256).Hash -ne $haiExpectedOuterHash) { throw '哈希不符，未解压或执行。' }
    $haiUnpack = Join-Path $env:TEMP ('hai-shared-delivery-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $haiUnpack -ErrorAction Stop | Out-Null
    tar.exe -xzf "$haiBundle" -C "$haiUnpack"
    if ($LASTEXITCODE -ne 0) { throw '解压失败，未安装。' }
    $haiDelivery = Join-Path $haiUnpack 'shared-delivery'
    $haiManifest = Get-Content -LiteralPath (Join-Path $haiDelivery 'delivery.json') -Raw | ConvertFrom-Json
    & (Join-Path $haiDelivery 'windows-shared-upgrade.ps1') -ExpectedRuntimeSha256 $haiManifest.runtime.sha256
}
~~~

先校验外层再解压/执行，不能反过来。脚本只在一次调用中执行，失败不会继续后续阶段。PowerShell 若拒绝执行这个已校验的脚本，停止并报告原错误；不修改执行策略或管理员限制。日常 npm/haib 用 .cmd。

默认原配置位置是用户目录下 .hai-bridge-v2-hai/client.json。不同位置时，在最后调用上加 -ExistingClientConfig '原配置绝对路径'。Node.js 22+、npm、OpenSSH Client 须可用；实际工具运行另需安装 Codex。

## 默认检查范围

脚本更新当前 npm 全局 prefix 的程序，核对0.6.0，然后运行8项合成检查：原配置仅JSON/元数据读取、共享拥有者、重复启动与状态零额外隧道/GET、两实际 Node 工具子进程、取消一份不影响另一份、统计/TUI安全快照、保存/锁/自有端口释放、重启恢复累计而非当前值。检查失败停在当前阶段，不重放模型任务。全部通过后 use-client 仅保存原配置路径。

这些检查使用注入的 HTTP/readiness/SSH-TCP 替身和合成工具，不证明真实 TLS、设备认证、完整 haib codex CLI 或 Windows 终端视觉。无需 OpenSSL，不读原设备/SSH私钥，不发真实 HAI GET/模型 POST。安全报告写入用户 .hai-bridge/results/shared-upgrade-随机值.json；可将报告反馈给开发端，不传凭据。

可选在线检查：A/VPN/HAI 已运行，旧 B 自有桥接已停止时，在脚本调用末尾加 -OnlineHelp。沿原 B→ECS→A 路径使用原身份，额外检查共享 ready、模型列表和已安装 Codex --help、正常停止与自有端口释放。不推理，但会访问真实服务并读取原 B 身份；help 成功不证明工具可读写。没有选择该选项时，不建立真实连接。

## 以后怎么用

一个专用终端：

~~~powershell
haib.cmd
~~~

每个项目终端：

~~~powershell
cd 'F:/codes/你的项目'
haib.cmd codex
~~~

haib 只拥有桥接；多个 haib codex 共享它，退出一个 Codex 不结束桥接或其他工具。工具入口不暗中启动第二个桥接；未启动时提示先运行 haib。重复裸 haib 核验已有同配置服务后退出，不开第二套隧道。状态：haib.cmd status；显式完整非推理检查：haib.cmd status --check。非TTY或 haib.cmd --plain 使用普通事件文本。

Windows Codex 保留 workspace-write/MXC 默认值和用户显式权限选择；只读用 haib.cmd codex -- --sandbox read-only。实际任务可能发送项目内容并计费。旧 hai-bridge.cmd start 仍可合并启动一次桥接+Codex，但不能与同端口共享 haib 混跑。Claude Code 尚未实现。

命令找不到时，用脚本打印的完整 haib.cmd 路径；不安装公开同名包，不改 PATH/prefix 或执行策略。

## 回退与验收边界

旧隔离 runtime-clockfix、源配置及身份保留；升级会替换当前全局 prefix 的同名程序。恢复该全局程序需重新离线安装旧可信 tgz；旧 hai-bridge start 长命令可继续用隔离旧程序。升级失败不自动回滚程序，不删除凭据重配。解压目录保留便于检查，不批量删除临时目录。

本机 Mac 合成回归/离线安装与 Windows 脚本静态检查不等同 Windows 执行。实际 Windows TUI字体/缩放/Ctrl-C、ACL/文件占用、真实任务、WSL/其他B系统、VPN/休眠/A外链恢复和长期稳定性均须分别记录。无需重复已经成功的收费修复任务来补测试数。
