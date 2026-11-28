# T03：独立工具和共享haib入口（本机安全摘要）

日期2026-11-26，源码基线5b0491a / 0.5.1；T01/T02未提交改动保留。新增agent-session及CLI分发，源码haib已改变语义但未发布0.6.0，旧包不变。本文和results-local.json由助手汇总，不是原始stdout或Windows验收。

Node24.14.0/npm11.9.0/OpenSSL3.6.4及Node22.22.2/npm10.9.7/LibreSSL3.3.6各270/270，无失败/跳过；69模块语法检查及git diff --check通过。新增test/agent-session.test.mjs的16项，T02的254项保留。

- 共享实例与两个不同cwd的独立工具：正常、非零、取消、启动错误互不停止，不创建额外SSH。
- 实际临时离线安装包：一个haib桥接进程、一SSH TCP替身、两个工具Node进程；取消一个工具及桥接退出不会终止另一工具，重复haib/status不请求上游。
- v1/v2合成HAI通过；v2临时邀请/登记/批准只在夹具中进行，工具启动前后身份文件/私钥字节不变，不输出私钥。
- 缺桥接、旧/陌生监听、错配置/token、缺模型/工具、私有/祖先/链接cwd、未知cc均失败，不接管监听/下载/回退直连。未验证实例没有收到Bearer。
- 帮助/工具替身零模型POST；唯一流测试发的是临时合成POST，桥接停止活动归零、无重放、不跨终端杀工具。
- Windows权限参数分支保留read-only/backend；child env含本地token，argv/安全输出不含token、A配置或错误原文。

首轮直接node --test时离线包项因未提供npm_execpath拒绝（其他14项通过）；使用规定npm test后完整通过。后补v2夹具测试，全回归成为270项。这是测试运行入口约束，不隐去或改成Windows成功。

没有真实HAI/SSH/ECS连接、费用、个人凭据迁移、VPN/MDM操作或commit/push。临时测试目录/包已自行回收，原干净0.5.1包保留。统计/JSON历史/JSONL轮转/TUI未实现，下一批T04。真实Windows/WSL/Mac-B、TTY/ACL、VPN/睡眠/外链和长期恢复未验证。
