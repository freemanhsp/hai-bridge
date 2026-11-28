# 0.6.0 T01 基础批次（2026-11-26）

助手本机自动化结果，不是Windows用户报告或原始stdout。源码基线0.5.1 / 5b0491a，本批未提交、版本未升；bin/haib仍为旧start短入口。

新增20项：纯haib参数解析5项、Codex兼容/静态registry2项、本地hello/规范JSON/公开配置摘要/HMAC/挑战与响应13项；原213项保留。全量npm test在Node24.14.0/npm11.9.0/OpenSSL3.6.4与Node22.22.2/npm10.9.7/LibreSSL3.3.6均233/233，无失败/跳过；两环境npm run check均61个模块语法通过。

打包回归实际使用临时tarball/prefix离线安装，新增cli/runtime/agents模块能在安装目录导入，旧入口与合成Codex流程仍通过。有限白名单拒绝私密目录、未知目录、目录穿越、嵌套资产和非.mjs文件；生命周期防护保留。没有生成面向Windows的新交付包。

本地控制协议仍是纯模块：固定MAC向量、字段绑定、一次性服务challenge、256缓存/15秒本机相对时效、大小/深度/节点上限、异常对象/重放拒绝。跳钟/睡眠仅模拟时钟，不是实际VPN/休眠验收。全局16/s、burst32只是T02入口约定，限速执行器/HTTP控制路由/共享启动竞争尚未实现；不得将纯协议测试写为完整实例身份已上线。

历史保存规则已写入正式方案：metrics.json累计快照、3个1MiB安全事件日志、本次活跃不恢复、损坏保留/禁用持久化但继续转发。持久化、统计、TUI、独立工具共享会话尚未实现。

未读取个人凭据/默认profile启动真实服务、未连接ECS或调用HAI/模型、未改VPN/MDM/SSH策略，未commit/push。旧干净0.5.1程序包SHA256仍为af9199af2882e53ddef1cfc18017e15eaca54a03605ea393f42374fa1dee8ab0，未覆盖。mydocs与.local保持忽略。

[安全摘要](results-local.json)与[正式方案](../../docs/haib-shared-plan.md)。下一批T02共享运行时，Windows/WSL/Mac-B新功能、实际TTY/取消/睡眠/长期稳定性独立验收。
