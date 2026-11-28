# T04：共享桥接统计与安全历史

2026-11-26，本机darwin，起点5b0491a，源码仍0.5.1，目标0.6.0；T01—T04工作树尚未提交、未发布新包。[results-local.json](results-local.json)是助手整理的自动化安全摘要，不是原始stdout或Windows报告。T01的233、T02的254、T03的270项历史保留，不改写。

## 结果与实现

Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6各297/297，无失败/跳过；npm run check各76模块，git diff --check通过。新增8统计、12历史、7集成测试；已有离线安装双工具测试增加metrics/写锁核验。

共享haib启用统计；旧start/connect-app不启用。桥接快照schema2，statistics/metrics为schema1；HMAC线协议与设备身份不变。旧T03开发实例不兼容时安全拒绝，升级需正常重启自己的B桥接，不接管、不重新登记。

- 本次/累计、model/probe/other、唯一终止、正文观测字节/重连/单调时长；本地控制完全排除。active仅内存，不恢复ready；HTTP completed不代表模型成功，不估token/费用。
- 原limiter观测输入、可选透传Transform观测输出；无额外request data监听提前消费认证前正文。Unicode/压缩、四并发渐进SSE、取消/主动停止、429/503不重放、观察器失败隔离通过。
- 仅HTTP拥有者打开私有profile runtime/<digest>历史；工具/status/重复启动与失败竞争者不写。初始化累计基数不会覆盖本次已有计数。
- metrics每30秒及正常退出串行原子保存；events.jsonl及两备份各最多1MiB，队列256、近期20条。no-follow/权限/有限schema校验，不存正文/headers/query/原始错误/任意路径/私钥/token。
- 损坏、目标被改动、权限、磁盘模拟、队列溢出和残留/替换写锁禁用本次写入，内存/转发继续，旧资产保留。锁不含PID/秘密，不自动删除或抢占；有限轮转不是多文件事务。
- 停止先取消请求并收敛终止计数，最终保存/排空/释放写锁期间仍拥有HTTP监听，之后才释放；新拥有者正确恢复累计，关闭写入器不会再次保存。强杀可能丢最近一个保存间隔并留锁，不补造终止结果。

## 边界

本轮只有临时合成身份与回环HTTP/TLS、SSH TCP/工具替身、离线包安装；没有真实HAI/模型/ECS/SSH请求、个人配置/凭据迁移、新网络路径或VPN/MDM变更。没有交付或覆盖旧0.5.1包，没有commit/push。

TUI留给T05；Claude Code适配器、自动工具权限预检未实现。Windows/WSL/其他Mac-B、NTFS文件占用/替换、Windows ACL、真实TTY、VPN/睡眠/A外链、掉电/强杀和长期稳定性未验。本机故障注入不等于真实磁盘满或掉电保证，no-follow/Unix权限不等于同用户恶意程序隔离。云端释放仍not_checked，不承诺完整审计或零丢失。

正式保存位置/计数/恢复说明见[haib-history.md](../../docs/haib-history.md)，下一批见[开发交接](../../docs/next-development.md)。
