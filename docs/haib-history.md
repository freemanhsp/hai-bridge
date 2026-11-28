# 共享桥接统计与轻量历史（0.6.0）

2026-11-26：0.6.0共享haib启用本次/累计统计和安全历史保存。旧hai-bridge start/connect-app不启用写入，旧包不自动更新。[程序升级](shared-upgrade.md)不改设备身份；没有数据库、第三方依赖、流量抓包或完整审计承诺。

## 数据在哪里

热路径在内存，关闭后当前活动/连接状态消失；累计计数单独保存。默认是B的个人~/.hai-bridge/runtime/<profile_digest>/，--profile-dir选择其他私有profile根。使用--client-config并不把统计写到该配置旁边。请把profile放在项目与安装目录以外；内部runSharedBridge未显式指定historyRoot时仅内存，自动测试不会触及个人默认目录。

只有实际取得HTTP监听所有权的桥接打开历史。重复haib、haib codex和status均不作为写入者，失败竞争者不读取/修改历史。

- metrics.json：schema1、公开配置摘要、保存时间及累计计数；每30秒串行合并保存，正常退出再保存。同目录随机临时文件、私有权限、原子替换；首建使用排他目标，不覆盖意外出现的文件。
- events.jsonl、events.1.jsonl、events.2.jsonl：安全生命周期、检查和HTTP异常事件；每个最多1MiB。最旧备份按轮转淘汰，不保留完整历史，不碰其他文件。
- .writer.lock：本次拥有者的随机实例标记，不含PID或凭据。仅自有锁可以释放；不能通过清理它来抢占另一个实例。

JSONL异步队列最多256条，近期事件内存最多20条。正常成功请求不逐条记日志，本地控制查询完全排除；初始化事件也只有20条暂存，溢出记入dropped_events。状态刷新不触发历史保存或上游检查，周期保存独立运行。

## 怎么看

~~~sh
# 已运行共享桥接，同配置读取安全快照
node bin/haib.mjs status --client-config /ABS/PATH/client.json
node bin/haib.mjs status --client-config /ABS/PATH/client.json --json
~~~

文本显示本次/累计模型HTTP数、活动数、正文观测字节和保存状态；JSON给出完整statistics字段。整个桥接快照已升为schema2，统计自身为schema1；HMAC线协议、设备身份和A认证不变。旧T03开发桥接快照不兼容时明确拒绝，用户升级后需正常重启自己B端haib，不重新登记、不接管旧监听。

## 计数含义

请求分model（当前OpenAI模型POST白名单）、probe（health/models GET）及other。设备挑战/session是原认证层的直接TLS控制，不算B HTTP模型请求；所有/_haib本地控制都排除。

received是B收到的非控制请求，包含本地拒绝；accepted表示B本地认证/路径检查通过，不证明A已经批准或模型成功。活动数从B收到请求计至唯一终止，包含本地检查阶段；累计不恢复active/ready，也不统计工具窗口数。当前未饱和计数满足received = active + 全部终止数（含本地拒绝），不能用accepted替代received来对账。

每请求只记一个终止结果，优先为shutdown → cancelled → rejected → transport_error → http_error → completed：

- shutdown：共享桥接主动停止时终止。
- cancelled：调用方取消/提前断开。
- rejected：B本地认证/路由拒绝。
- transport_error：本地认证准备、TLS/连接/超时或请求体上限等转发错误。
- http_error：HTTP错误响应已完整返回，包括429/503；另有有限状态分组及429/503计数。
- completed：HTTP完整结束，不代表模型任务成功；流式正文不被解析。

输入字节取自原请求limiter，提前被本地拒绝、未进入转发的正文不计算；输出取自透传Transform及B生成的错误正文。它们是B观测的HTTP正文字节，可能包含缓冲后未被调用方收取的部分；压缩内容按原压缩字节计算。不是TLS/SSH/公网完整流量，不换算token、费用或平台额度。

本次重连按新SSH attempt计数，运行时长用B本地单调计时，停止后冻结；累计只加已保存历史与本次。历史accepted可能大于终止数（例如强杀），不编造结束结果来补平。

## 失败与收尾

符号链接、非私有Unix权限、损坏/陌生schema、目标被改动、已有写锁、磁盘错误或队列溢出会禁用本次持久化并给安全警告；转发和内存统计继续。已验证的旧文件不删库重建，不输出文件正文/原始错误。轮转是有限文件移动，不是多文件事务，文件系统中途失败可能留下部分备份排列；下一次仍验证所有文件。

正常收尾先取消检查/控制和新请求、销毁自身外发/HTTP连接，终止计数收敛；在HTTP监听仍由本实例持有时排空日志并保存，之后释放自有写锁/监听。已关闭写入器不会再次保存；新实例不能被旧收尾覆盖。最终监听关闭之后的stopped/cleanup结果仍在内存/终端中，磁盘事件不能据此充当完整退出审计或云端释放证明。

Node强杀/崩溃可能丢失最近30秒计数，留下随机临时文件或.writer.lock。不会自动删除/抢占残留锁；下次桥接可继续内存运行，但显示locked。先确认自己的旧haib确已结束，保留历史资产并明确核对该目录锁的归属，再处理精确目标；不要删除凭据、整个profile或其他监听。没有自动导出/清理命令。

Node no-follow及元数据检查不等于能隔离同一用户的恶意程序，也不是硬件身份认证。Windows chmod不是ACL证明；NTFS文件占用/替换、Windows/WSL实机、掉电/SIGKILL、VPN/睡眠和长期稳定性另验。本机Node22/24各297/297、76模块语法通过，[安全证据](../explore/2026-11-26-haib-statistics-history/README.md)不替代这些验收。
