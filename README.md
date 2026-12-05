# HAI Bridge

0.6.2：B 的 haib codex 和旧 start/codex 工具入口默认使用 --approve-for-me 自动审核，保留 workspace-write 和 Windows MXC。显式沙箱、审批策略和权限配置优先；普通 codex 的 Plus 登录不由 Bridge 改写。详见[共享命令](docs/haib-shared-usage.md)。

2026-11-29：0.6.1 新增 Mac A 的 haib publish 和 use-publisher 原配置选择，[安装/启动与两端升级边界](docs/mac-publisher.md)。只改 A 入口，不改传输/设备认证；已有 Windows B 0.6.0 无需因此升级。不会自动安装或切换个人默认配置，实际混合版本链路仍未验证。

2026-11-26：0.6.0 实现独立共享桥接、多终端 Codex、status/--check、[轻量TUI](docs/haib-tui.md)及[JSON/JSONL安全历史](docs/haib-history.md)。B 只需更新程序，沿用原配置/设备批准；A/ECS不改。新版不会自动安装到其他设备。[一次Windows升级与检查](docs/shared-upgrade.md)，[共享命令](docs/haib-shared-usage.md)。本机结果不等同 Windows/WSL 实测。

2026-11-25 更新：0.5.1 新增持久短命令 haib、use-client 原配置路径选择，以及 Windows workspace-write / MXC 默认启动参数。用户已验证 Windows v2 真实 Codex 本地读写/修复/4项测试与临时快捷函数；新包 Windows 安装/入口仍需单独验收。[升级现有 Windows](docs/windows-upgrade.md)，不重建配置或重新登记。

[个人设备认证 v2](docs/device-auth.md)支持 B 本机长期密钥、A 批准/撤销、自动会话刷新与 A 服务器证书续订；现有 v1 与[应用离线诊断](docs/application-inspection.md)保留。WSL/其他 B 系统、VPN/休眠和长期恢复仍待独立验收。

让 B 上的 AI 工具经 SSH 访问 A 上已经认证的 HAI 代理。当前目标是 Mac A + Windows 11 原生 / WSL B，先验证 Codex 的完整请求与流式返回。

Mac 管理策略已关闭 Remote Login；当前不需要 Mac SSH 服务，也不在 ECS 部署 Bridge 应用。不要为了执行历史方案重新开启系统登录。

```text
B 本地工具 → B HTTP → 应用 TLS / ECS 出站 SSH 中转 → A TLS bridge → A:6655 HAI → 公司平台
```

HAI key 和公司登录凭证留在 A。v1 B 私有配对含短期 TLS 身份；v2 B 私钥在 B 本机生成，A 只保留公钥。私有身份/邀请都不能上传 GitHub。运行需要 Node.js 22+，没有第三方 npm 依赖。

v2 首次流程：A init-device → 私下传15分钟邀请 → B init-device-client / enroll-device → A 核对指纹 approve-device → B check-device 集中模拟验收。已登记设备不重复该流程；A日常publish-app，B共享haib + haib codex，旧start仍兼容。完整首次步骤见[新设备认证说明](docs/device-auth.md)。

## Mac 日常启动

安装普通0.6.1包后，一次选择原来成功的真实配置；合法旧默认指针可显式切换：

~~~sh
hai-bridge use-publisher --server-config /ABS/PATH/已有真实v2/server.json
# 以后在任意目录运行；同端口不要同时运行两份 publisher
haib publish
~~~

没有安装也可在源码目录执行 node bin/hai-bridge.mjs use-publisher --server-config PATH，以后 npm run publish。正确默认项不重复选择。保留原 hai proxy start、公司 VPN 和认证；publisher 前台终端保持打开，Ctrl-C停止自有转发。升级程序不改变凭据期限；v1短证书和v2自动会话不同，见[凭据与设备信任](docs/credentials.md)。

## 安装与版本（0.6.2）

源码工作区运行 npm run pack 可生成本地 .tgz 包和 SHA-256，方便将同一份代码交付其他设备。没有发布到 npm；安装包不含 .local、mydocs、explore 或凭证。

既有安装包不会自动更新。npm run pack:shared一次生成程序+检查脚本的外层交付包，适合Windows集中升级；npm run pack仍仅生成普通安装包。每个构建记录HEAD/dirty/SHA-256，不覆盖旧包。11月26日的0.6.0交付包构建时含未提交改动，保留其原哈希/状态；11月29日按用户要求分批本地归档，不推送，也不将旧包改写为干净构建。0.5.1历史产物保留。

~~~sh
npm install --global --offline --ignore-scripts --no-audit --no-fund ./hai-bridge-0.6.2.tgz
hai-bridge --version
hai-bridge dev --port 0
~~~

先核对可信来源的校验值再安装。Windows 用 npm.cmd / hai-bridge.cmd / haib.cmd，WSL 独立安装。start 优先使用 use-client 保存的原配置路径，没有新指针时兼容个人 ~/.hai-bridge/client.json。详见 [安装说明](docs/installation.md)。

已有成功的真实 v2 B 设备时，升级后一次记住原配置，之后在项目目录执行：

~~~powershell
hai-bridge.cmd use-client --client-config "$env:USERPROFILE\.hai-bridge-v2-hai\client.json"
# 专用桥接终端保持打开
haib.cmd
# 其他项目终端可各启动一次
haib.cmd codex
~~~

haib只启动桥接，haib codex只启动本次工具；退出一个工具不影响桥接或其他工具。不要混跑同端口connect-app/start。旧hai-bridge start保留合并生命周期，0.5.1的裸haib仍是start别名，升级后含义不同。实际任务会计费。[日常启动](docs/daily-start.md)。

## 工作区

| 目录 | 用途 | Git |
| --- | --- | --- |
| `explore/` | 验证猜想的脚本、结果和历史资产 | 纳入 |
| `docs/` | 正式架构、使用和验证文档 | 纳入 |
| `mydocs/` | 开发过程笔记和临时文档 | 忽略 |
| `.local/` | 本机配置、配对文件和 token | 忽略 |
| `src/`、`bin/`、`test/` | MVP 实现、入口和测试 | 纳入 |

## 历史系统 SSH 实现（不继续部署）

以下至“纯本机开发”前的命令保留供历史查阅。当前请按[真实 HAI](docs/real-hai.md)或[应用 TLS mock](docs/application-cli.md)使用；不要开启 Mac Remote Login。

### 在 A 上启动（历史）

保持原来的 `hai proxy start` 运行。默认从当前用户的 `~/.codex/auth.json` 读取 `OPENAI_API_KEY`，不会导出其中的公司登录令牌。

```sh
node bin/hai-bridge.mjs init-server
node bin/hai-bridge.mjs pair --ssh-target user@mac-host
node bin/hai-bridge.mjs serve
```

将 `user@mac-host` 替换成 B 能通过 SSH 访问的 Mac 用户和地址，或 B 上的 SSH host 别名。将生成的 `.local/client.json` 通过获准的安全方式交给 B，放到 B 的项目目录中的同一路径。该文件包含桥接 token，应当保密。

Mac 需要已经启用远程登录，并配置 B 的 SSH 公钥。先在 B 手工执行一次 `ssh user@mac-host`，核对主机指纹并确认登录成功。工具保留 SSH 的主机密钥校验，使用 SSH agent / 公钥认证，不支持交互式密码重连。

### 在 B 上连接（历史）

Windows PowerShell 和 WSL 使用相同命令。先确认 `node --version` 和 `ssh -V` 可用，并将项目及配对文件放到 B 上。

终端一，保持隧道运行：

```sh
node bin/hai-bridge.mjs connect
```

终端二，先验证连接，再启动 Codex：

```sh
node bin/hai-bridge.mjs doctor
node bin/hai-bridge.mjs codex --
```

启动非交互任务：

```sh
node bin/hai-bridge.mjs codex -- exec "解释当前项目的结构"
```

Codex 需提前安装，当前验证版本为 0.163.0，启动器需要其支持 `--no-daemon`。启动入口通过进程参数设置桥接 provider，并将桥接 token 放入子进程环境变量 `HAI_BRIDGE_TOKEN`；运行时自动使用 `--no-daemon`，使凭证留在本次调用的进程环境中。现有 Codex 配置与认证文件不会被改写。

WSL 中使用 WSL 自己的 Node.js、SSH 和 Codex；直接在 WSL 中建立隧道即可，无需依赖 Windows / WSL 的 localhost 互通。如果两边同时运行，将其中一份 client 配置的 `local_port` 改成另一个端口，例如 16657。

同一局域网使用可到达的 Mac 地址。异地使用获准的网络、VPN 或已有 SSH 跳板配置；工具本身不提供公网打洞。

### ECS 中继封装（历史）

若已完成双层 SSH 的公钥与主机指纹准备，可以用新 CLI 替代手写 SSH：Mac `init-publisher` / `publish`，B `init-relay-client` / `connect`。两端保持前台，Ctrl-C 停止本命令拥有的 SSH；连接故障有有限重试，不重放模型请求。B 使用独立 SSH 配置和两个身份，不修改全局 SSH config。

当前先用 `--mock` 验证：B 18084→Mac 18080，内层 SSH 经 ECS 18083 终止于 Mac。真实 HAI 经个人 ECS 的具体授权当时尚未确认。旧命令的本机测试及 Mac publisher 已通过，Windows/WSL 封装端到端与实际自动恢复仍待验证；旧手工 Windows 模拟链路的 11 PASS 不替代这轮验收。

完整初始化、启动和迁移说明见 [中继 CLI](docs/relay-cli.md)，下一轮集中验收及后续阶段见 [推进计划](docs/roadmap.md)。

0.2.0 增加 Windows/WSL 共用的 B 端批量生命周期入口。它自己启动测试内层 SSH，显式选 --interrupt-ssh 后只中断自有子进程并检查自动恢复，不需手工查 PID/重启；报告保存到新的 --out 文件。仅接受 --mock 配置，Mac publisher/历史模拟服务需预先运行。见 [集中检查](docs/lifecycle-checks.md)，不要同时另开同端口 connect。

## 纯本机开发

不需要 SSH 或 HAI 登录，一条命令启动实际 bridge 与模拟上游：

~~~sh
npm run dev
~~~

默认端口 18090；启动输出会提供临时配置及可复制的 doctor/probe 命令。Ctrl-C 关闭自有服务并清理临时配置；不会修改现有配对文件或历史实验。端口冲突可用 npm run dev -- --port 0。详见 [本机开发说明](docs/development.md)。

## 验证与更多说明

源码回归只用本地模拟环境，不发送真实模型请求：

```sh
npm test
npm run check
```

`probe` 只读取健康状态和模型列表；`probe --infer` 会发送一个极短的流式生成请求，默认使用 `gpt-6-luna`。连接真实上游时会计费；连接本机 `dev` 环境时返回合成输出，不产生模型费用。

- [架构与边界](docs/architecture.md)
- [配置与排障](docs/configuration.md)
- [验证记录](docs/validation.md)
- [当前应用链路排障](docs/troubleshooting.md)
- [凭据与设备信任](docs/credentials.md)
- [后续推进顺序](docs/roadmap.md)
- [下一次开发任务](docs/next-development.md)
- [最初的可行性探索](explore/2026-11-19-forwarding/README.md)

v1/app-tls 离线检查：node bin/hai-bridge.mjs inspect-app --role publisher，B改为--role client。仅检查配置/公开证书/文件元数据/本地端口，不读私钥或HAI认证、不连接云端；v2尚不支持此入口。详细参数见[离线诊断](docs/application-inspection.md)与[排障说明](docs/troubleshooting.md)；旧doctor --offline仅用于历史SSH/dev配置。完整文档见[索引](docs/README.md)。

当前实现适用于本次已对齐范围内的个人MVP；不提供多人账号/额度隔离、GUI或后台部署管理。0.6.0只注册Codex，其他agent留适配器入口但未实现。下一步收集新版Windows报告/TUI观察，再做无模型权限预检/v2安全诊断；项目管理方式等待后续约定。
