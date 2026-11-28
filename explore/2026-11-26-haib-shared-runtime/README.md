# 0.6.0 T02 内部共享运行时（2026-11-26）

助手整理的本机自动化摘要，不是原始stdout或Windows报告。版本仍0.5.1，源码基线5b0491a，T01/T02未提交；旧bin/haib、start和connect-app语义保留，新CLI尚未启用。

本批新增21项：7个状态/缓存/取消/schema测试、14个共享HTTP/SSH/控制测试。Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6均254/254，无失败/跳过；npm run check各66模块语法通过。原T01的233项历史记录保留。

主要证据：

- 两个实际Node进程同时竞争同配置，最终一HTTP拥有者、一自有TCP SSH替身；失败者零SSH创建，不停止成功者。不是实际ECS/SSH加密验证。
- 普通HTTP/旧Bridge/错profile/token不接管，陌生监听没有收到Bearer。控制请求在B截获，默认状态/重复启动零上游请求。
- 请求方法/路径与签名绑定；MAC/重放/非规范/超大正文、Host/Origin约束、16/s/burst32、8在途、正文/总截止保持有界；关闭会取消在途控制。
- check有固定TLS/健康/models GET、single-flight和5秒同attempt成功缓存；ready到期只改变本地快照、不自动探测。新attempt作废旧结果，迟到工作不能恢复旧ready。错误不输出原始内容或猜成证书/VPN问题。
- v1合成HAI及已批准v2独立mock均能就绪；v2 mock SSE在桥接停止后活动归零、取消一次、不重放模型POST。所有模型POST只有合成mock，未真实推理。
- 启动取消、重复信号、observer故障、SSH_STOP_TIMEOUT、local close失败与耗尽重试按自身资源清理；未确认仍保留not_confirmed，云端释放仍not_checked。
- 临时离线安装含local-http/bridge-state/shared-bridge与依赖，旧CLI/会话回归未退化。没有新Windows交付包。

没有个人默认profile/凭据变更、实际ECS/HAI访问、VPN/MDM/SSH策略修改、commit/push。旧干净0.5.1程序包保留。

独立多工具/新CLI（T03）、累计统计与JSON/JSONL（T04）、TUI（T05）仍待施工；Windows/WSL/Mac-B、实际TTY/ACL、VPN/睡眠/A外链、长期稳定性另验。不能把共享拥有者竞争等同于两个Codex会话已经测试。

[机器可读摘要](results-local.json)、[正式方案](../../docs/haib-shared-plan.md)、[下一批任务](../../docs/next-development.md)。
