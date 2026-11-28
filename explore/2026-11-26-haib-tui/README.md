# T05：只读快照的轻量TTY面板

2026-11-26，本机darwin，基线5b0491a，版本仍0.5.1/目标0.6.0。未提交、未交付新包，旧产物保留；[results-local.json](results-local.json)是助手整理的安全摘要，不是原始stdout或Windows用户报告。此前T01—T04历史计数不改写。

最终Node24.14.0/npm11.9.0/OpenSSL3.6.4和Node22.22.2/npm10.9.7/LibreSSL3.3.6各312/312，无失败/跳过；语法各79模块，git diff --check通过。新增14UI/CLI/真实Writable测试与1实际合成桥接百次刷新检查。首轮311项通过后补异步恢复故障测试，最终312项。

- 实际HTTP拥有者才交本地安全getter；共享haib专用TTY显示、重复实例不画第二面板、Codex/stdout及旧start保持原行为。
- 首次绘制后最多每秒一次，resize采用下一tick尺寸；画面/事件不驱动控制/HAI/历史保存。合成HTTP/TLS桥接百次绘制零额外上游GET/POST，HTTP计数不变。
- 安全固定状态/有限schema统计与事件；不读配置/私钥/HAI token，不输出headers/query/原始异常/提示词/回复。HTTP完成与模型成功、ready缓存与实时网络分开显示。
- 窄/矮布局有界、最后行列留白；保守字符宽度。plain/json/非TTY/TERM=dumb/unknown保留原输出；背压暂停帧，UI故障不影响桥接。
- 正常退出/信号/启动渲染失败尽力恢复光标/备用屏幕，释放定时器/监听。真实Writable未完成回调/恢复期间异步error不会变成未处理异常；输出破损、强杀/掉电不保证恢复。
- 有限打包白名单/临时离线安装含ui/format和panel，嵌套/私密资产拒绝；没有实际新包交付。

纯文本合成布局预览：[preview.mjs](preview.mjs)。它不读个人配置、不访问网络、不写历史，只输出一次；不是实际跨设备结果。

本轮仅临时合成身份、回环HTTP/TLS、SSH/工具替身、伪TTY、真实Writable及离线安装。没有真实HAI/模型/ECS/SSH调用或个人服务/凭据/VPN/MDM变更、commit/push。Windows/WSL/其他Mac-B、真实TTY字体/备用屏幕/resize/Ctrl-C、Windows ACL、VPN/睡眠/A外链、强杀/掉电/长期稳定性未验。下一批T06集中交付；[正式面板说明](../../docs/haib-tui.md)。
