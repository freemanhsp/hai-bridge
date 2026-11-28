# 0.6.0 T06：共享桥接交付与集中检查

助手本机执行/整理的合成回归与离线安装摘要，不是Windows报告或真实HAI结果。承接T05未提交树，HEAD基线5b0491a，package版本0.6.0，dirty=true；本轮未commit/push或更新个人安装。

T06新增8项测试，完整Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6各320/320、无失败/跳过，npm run check各82模块通过。T01—T05的233/254/270/297/312历史数值与资产保留，不改写为T06结果。

覆盖可信私有0.6.0 API要求、原配置仅JSON/身份元数据检查（合成私钥不可读）、8项集中检查、错误/链接配置拒绝、取消/工具失败收尾、显式在线分支的注入替身、脚本安全路径/控制字符与系统策略禁止项、实际外层包固定文件/哈希、普通runtime隔离离线安装及解压后的检查脚本执行。两个工具是实际Node子进程；默认SSH/TLS/设备层被HTTP/readiness/TCP替身替换，不当作真实TLS通过。

构建/检查阶段发现解压脚本的macOS /var与/private/var入口差异：直接比较字符串可能退出0却不执行。已用realpath比较修复，实际解压+安装+脚本回归覆盖该路径。第一次候选全量319/320未作为通过交付；修正后全量通过。普通包白名单/private=true/npm生命周期防护保持，旧0.5.1干净包未覆盖。

另一次Node22并行回归出现319/320，未定位具体原因；之后独立全量执行320/320。该次失败不改写为通过，作为间歇回归待跟踪。最终Node22日志留.local/t06-node22-final.log，不打包或上传完整日志。

交付默认不读个人私钥、不调用HAI/ECS/模型、不改VPN/MDM/Remote Login/sshd/安全组；仅临时自有配置、回环监听和进程。PowerShell文件静态检查，不声称在Windows执行。可选在线help必须由用户明确选择，其本机测试仍是注入替身；真实模型任务不是本次自动检查的一部分。

外层delivery-release.json与SHARED-SHA256SUMS位于每次新建的.local/artifacts目录，记录实际HEAD/dirty/哈希；不在此放凭据或完整stdout。只传外层包与可信外层SHA-256，先核验再解压执行。[升级说明](../../docs/shared-upgrade.md)。Windows/WSL/其他B系统、TUI视觉/缩放/Ctrl-C、ACL/文件占用、真实新CLI、VPN/休眠/A外链及长期稳定性仍待分别验收。
