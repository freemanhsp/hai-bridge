# haib 轻量终端面板（0.6.0）

共享桥接拥有者的专用终端默认显示状态面板。只有Node原生TTY/ANSI，无依赖、raw mode、菜单、后台或新停止接口；Codex终端不画面板。0.6.0[程序升级](shared-upgrade.md)沿用原配置/身份，不重新登记；Windows真实显示仍须观察。

## 用法

~~~sh
# B专用终端，已有成功的client.json
node bin/haib.mjs --client-config /ABS/PATH/client.json
# 普通日志或安全逐行JSON，无ANSI
node bin/haib.mjs --client-config /ABS/PATH/client.json --plain
node bin/haib.mjs --client-config /ABS/PATH/client.json --json
# 项目终端独立运行工具
node bin/haib.mjs codex --client-config /ABS/PATH/client.json --project /ABS/PATH/project
~~~

沿用use-client配置；非TTY、TERM=dumb/unknown、--plain或--json不进面板。status始终打印一次；可信重复haib不画第二面板、不增SSH。A/HAI/VPN、ECS和设备身份不改。

## 显示和刷新

显示本地/SSH/最近TLS与端到端检查、距今时间/短期ready、本次与累计HTTP/正文观测字节、活动/终止分类、重连/时长、历史状态/上次保存UTC时间及最近最多5条安全事件。starting不是在线证明，无有效ready缓存不是断网证明；HTTP完成不是模型成功，字节不是公网流量，不估费用、不统计工具窗口。详细[计数口径](haib-history.md)。

面板只拿HTTP实际拥有者的本地安全快照getter，不拿配置或凭据。首次绘制后每秒至多刷新一次；读快照不发控制/HAI请求、不保存历史。resize在下一次刷新读新尺寸，事件不逐条重画；输出阻塞时不排队更多画面，drain后恢复。检查链路需另用haib status --check。

宽/高裁剪，留最后一列/行避免滚屏；窄/矮窗口紧凑显示，停止提醒优先保留。字符宽度保守估计，不是完整Unicode grapheme/wcwidth；极小窗口会截断。状态固定映射、统计和事件严格白名单，不显示路径/原始错误/headers/提示词/回复。

无服务合成预览（只输出一次普通文本，不读个人配置或访问网络）：

~~~sh
node explore/2026-11-26-haib-tui/preview.mjs
~~~

## 退出与限制

Ctrl-C仍由原运行时停止共享桥接，不跨终端强杀Codex。面板信号监听仅恢复显示；普通退出、SIGINT/SIGTERM、启动/渲染错误、exit和uncaughtExceptionMonitor尽力恢复光标/备用屏幕，最终清理结果保持原提示，云端释放仍未核验。

显示故障关闭本次面板并给安全stderr提示；后续不向失败面板写业务事件，桥接继续。真实Writable未完成回调/错误在恢复阶段也受保护。输出已损坏/关闭时无法保证恢复；SIGKILL/掉电同样无法保证，不承诺处理残留SSH/写锁。

本机伪TTY和真实Writable测试不替代Windows Terminal/PowerShell/WSL字体、备用屏幕、resize/Ctrl-C实机观察；T06脚本也不声称视觉通过。[T05历史安全验证](../explore/2026-11-26-haib-tui/README.md)包含实际合成桥接百次刷新零上游，没有真实HAI/ECS/SSH、凭据或个人安装修改。
