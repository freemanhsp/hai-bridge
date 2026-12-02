# Mac A 快捷入口（0.6.1）

A 前台运行 publisher；B 在自己的终端运行共享桥接和工具。普通安装包包含两端代码，但不捆绑 Node、SSH 或凭据；A 不需要安装 Codex。此次仅改善 A 启动入口，没有增加后台服务、系统登录或网络路径。

## 安装一次

准备 Node.js 22+、npm、系统 OpenSSH Client，以及可信来源的普通 hai-bridge-0.6.1.tgz 和 SHA256SUMS。在包所在目录先比对发送端提供的预期哈希，再执行：

~~~sh
shasum -a 256 -c SHA256SUMS
# 上一步成功后才安装；只安装收到的本地包，不下载公开同名包
npm install --global --offline --ignore-scripts --no-audit --no-fund ./hai-bridge-0.6.1.tgz
hai-bridge --version
haib --version
~~~

全局目录没有写权限时不要 sudo；安装命令附加 --prefix "$HOME/.local/hai-bridge-runtime"，用 "$HOME/.local/hai-bridge-runtime/bin/haib" 运行，或自行将其 bin 加入 PATH。升级不会自动操作运行中的进程；想使用新代码，须在自己的旧 publisher 终端 Ctrl-C 后重启。

## 选择原配置一次

使用此前成功的真实 v2 server.json，不要运行 init-device/prepare-device-hai 生成新实例：

~~~sh
hai-bridge use-publisher --server-config /ABS/PATH/原真实v2/server.json
~~~

use-publisher 只在个人 ~/.hai-bridge/publisher-default.json 保存绝对路径。已有合法旧 v1 指针可以明确切换到原 v2；原配置、密钥、设备批准和旧文件不迁移或重建。指针损坏、权限过宽或符号链接则停止，不自动覆盖修复；旧 setup-publisher 仍拒绝覆盖。选择不启动服务，不改变已运行实例。

## 日常启动

先保持公司 VPN、原 HAI 登录与 hai proxy start 正常运行，再开一个专用终端：

~~~sh
haib publish
~~~

前台常驻，不启动 AI 工具或 B 面板。--plain 为文本，--json 为安全结构化事件。starting 只是连接中；forward_ready 只确认 ECS 回环监听，B→HAI 的完整就绪由 B 的 haib status --check 检查。Ctrl-C 只停止本次 publisher 的 TLS/SSH，不停止 HAI；云端监听释放仍标未核验。不同时启动两个同端口 publisher，不接管其他监听。

不保存默认项也可以 haib publish --server-config /ABS/PATH/原server.json。旧 hai-bridge publish-app 和源码 npm run publish -- --server-config PATH 保留，调用同一 A 生命周期。源码未安装时，一次执行 node bin/hai-bridge.mjs use-publisher --server-config PATH，之后 npm run publish 即可；无需打包才能使用。

## A/B 是否可以单独升级

可以分开部署：A/B 各自运行安装代码、配置和凭据；程序包相同并不表示必须同时更新。A 持有 HAI/服务器身份/设备登记，B 持有自己的设备身份/本地桥接/工具。ECS 仍只是原 SSH 中继，不安装 Bridge 应用。

- A 0.6.1 新增 CLI/配置路径选择，A/B app-tls schema1、app-device schema2 和设备认证通信未改；既有 B 0.6.0 不需要为了这次 A 快捷入口升级，也无需重新登记。
- 改通信协议、配置 schema、根信任或必需的服务端能力时，必须逐项评估两端兼容，不能保证任意新旧版本互通。以后在版本说明中明确最低对端版本；不要用修改版本号假冒兼容测试。
- 软件版本、通信 schema、凭据期限是三件不同的事。更新程序不延长 v1 证书，不修复根信任，不换设备密钥。原文件必须保留。

本轮本机合成测试覆盖配置切换/安全拒绝、真实回环 TLS 与 SSH 替身、自有停止/端口冲突，以及普通包隔离离线安装后两个 A 入口。没有运行真实 HAI/ECS、实际 Windows 0.6.0↔Mac 0.6.1 混合版本链路或 VPN/休眠测试；兼容判断依据是不改通信实现，不是新的实机 PASS。
