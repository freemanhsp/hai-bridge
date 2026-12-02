# 文档索引

2026-11-29：0.6.1 增加 A 快捷入口/安全默认指针选择，不改 A/B 通信。已有 B 0.6.0 可保留；新版安装包与实际跨版本链路证据分开记录。

2026-11-26：0.6.0共享haib、独立多终端Codex、状态/TUI/统计与轻量历史，以及一次Windows升级交付。沿用既有配置/批准/A/ECS；默认合成检查，在线help需显式选择。旧0.5.1和真实工具用户反馈保留，不能冒充新版Windows验收；不继续历史系统登录方案。

## 当前使用与交付

- [日常启动](daily-start.md)：Mac短命令、Windows配置选择/haib、启动与限制。
- [Mac A 安装与快捷启动](mac-publisher.md)：haib publish/use-publisher、保留原身份、两端独立升级与兼容边界。
- [现有 Windows 升级](windows-upgrade.md)：校验/只升级程序、复用已批准设备、持久 haib.cmd，不重装凭据。
- [共享版一次升级与检查](shared-upgrade.md)：0.6.0/0.6.1外层包、可信哈希、默认8项合成检查与可选在线help；没有模型任务重试。
- [个人设备认证 v2](device-auth.md)：私密邀请、本机生成设备密钥、A批准/撤销、自动会话与服务器证书续订、B整批mock检查。
- [v2一键验收与实战](device-acceptance.md)：复用已安装程序，一份独立B脚本串起mock、真实登记/批准、推理与本地Codex任务；首次配对有两个暂停点。
- [安装与版本](installation.md)：普通包白名单、哈希、离线安装、同版本不同构建。
- [真实HAI首次接入](real-hai.md)：0.4.0私有试用历史；已有成功配对不重复计费探针。
- [凭据与设备信任](credentials.md)：v1包/7天期限与v2设备密钥、会话/根信任的区别。
- [应用链路排障](troubleshooting.md)：状态含义、只读诊断、端口残留与安全清理边界。
- [应用离线诊断](application-inspection.md)：inspect-app、安全报告、证书到期与自有清理限制。
- [架构与边界](architecture.md)：当前职责/认证/协议/生命周期，哪些能力尚未实现。

## 开发与证据

- [轻量TTY面板](haib-tui.md)：只读快照、文本/JSON降级、窄窗口、背压与退出恢复；Windows视觉待验。
- [0.6.0共享桥接方案](haib-shared-plan.md)：T01—T06实现与交付边界。
- [统计与轻量历史](haib-history.md)：本次/累计、metrics.json、三文件JSONL轮转、写锁/损坏保护与未验证限制。
- [共享haib使用](haib-shared-usage.md)：独立桥接、多项目Codex、status/--check及与旧0.5.1包的区别。
- [纯本机开发](development.md)：dev合成服务、默认回归、测试隔离。
- [应用mock CLI](application-cli.md)与[应用TLS实验](application-tls-validation.md)：独立mock验证，不冒充真实任务。
- [验证记录](validation.md)：实测、用户报告、历史与未验证项。
- [推进顺序](roadmap.md)与[下一次开发任务](next-development.md)：新版Windows集中报告/TUI观察优先；权限预检/v2诊断另排。
- [探索索引](../explore/README.md)：原始历史资产和安全测试汇总。

## 历史入口

[旧配置](configuration.md)后半、[中继CLI](relay-cli.md)、[旧生命周期验收](lifecycle-checks.md)和[离线doctor](offline-checks.md)主要面向旧SSH方案；不能直接用于app-tls或据此重新开启Mac Remote Login。当前应用离线诊断使用inspect-app。
