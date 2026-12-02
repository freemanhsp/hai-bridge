# 0.6.1：Mac A 安装后快捷入口

2026-11-29，本批从cf4cf1c接续；新增内容未commit/push，构建需记录dirty=true。正式使用见[Mac安装/启动](../../docs/mac-publisher.md)。0.6.0旧包不覆盖，不改写历史测试/dirty证据。

## 实现与本机证据

haib publish为A前台入口，共用旧publish-app的运行时；use-publisher原子选择已存在的真实A配置，只更新合法默认指针，不生成身份或切换运行中的实例。裸haib/haib codex保持B共享/独立工具含义，未加入A TUI、后台服务、新Agent或协议。

新增15项测试，覆盖A/B参数隔离、离线帮助/版本、v1→v2原文件/密钥/登记保全、旧setup拒绝覆盖、缺失/坏指针/权限/符号链接安全失败、错误脱敏、真实回环TLS与SSH替身、端口冲突不接管、普通tgz离线临时prefix安装后短/旧两个A入口和自有清理。源码[测试](../../test/publisher.test.mjs)不读取个人profile/HAI身份，不启动真实中继。

Node24.14.0/npm11.9.0与Node22.22.2/npm10.9.7全量均335/335，无失败/取消/跳过；两套npm run check各84模块。全部网络为本机回环，模型、SSH和工具为合成替身。0.6.0历史Node22间歇319/320失败仍保留，不能据本次PASS声称已定位历史原因。

本机已测试新普通包的安装和运行；Windows升级脚本改动只做静态/自动化结构检查，没有实际PowerShell执行。共享交付脚本明确接受0.6.0/0.6.1，报告使用实际运行版本，不支持任意未来版本。

## 兼容判断与未验证项

此次未修改app-tls/app-device通信、配置schema、设备认证或B本地控制协议；A/B安装/进程/凭据各自独立，已有Windows B0.6.0无需为了A快捷入口更新。这是代码检查得出的范围结论；没有新的Windows0.6.0↔Mac0.6.1混合版本实机报告。

未验证：真实HAI/ECS、实际Windows短命令/TTY/ACL、VPN/休眠/A外链/长期稳定性、WSL/Linux/其他Mac B、更多Agent和根轮换。没有收费模型请求、个人安装/默认项变更、自动配对迁移或公司安全策略改动。正常stopped的remote_release仍为not_checked。

普通包与SHA-256构建信息另记[安全结果](result.json)；包不带凭据。安装前需核对可信发送端哈希；软件更新与信任/期限不是一回事。
