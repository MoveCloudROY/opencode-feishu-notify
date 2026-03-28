# Plugin 事件钩子与心跳

## 功能概述

插件现在实现了完整的 OpenCode Plugin API，包括事件钩子（Event Hooks）、心跳机制（Heartbeat）和会话跟踪。这些机制确保了插件与 Bridge 之间的连接状态，并能够自动响应 OpenCode 的会话生命周期事件。

## 事件钩子 (Event Hooks)

插件通过 `event` 钩子监听 OpenCode 的会话事件。目前支持以下事件：

| 事件类型 | 描述 | 触发动作 |
|---|---|---|
| `session.created` | 会话创建 | 更新插件内部跟踪的 `currentSessionId` |
| `session.updated` | 会话更新 | 更新插件内部跟踪的 `currentSessionId` |
| `session.idle` | 会话空闲 | 映射为 `task.completed`，发送 `session_event` 和 `record_outbound_delivery` 到 Bridge |
| `session.error` | 会话错误 | 映射为 `task.interrupted`，发送 `session_event` 和 `record_outbound_delivery` 到 Bridge |

### 会话事件映射

当监听到 `session.idle` 或 `session.error` 时，插件会执行以下操作：
1. **发送 `session_event`**：向 Bridge 发送包含原始事件类型和映射后类型的操作。
2. **发送 `record_outbound_delivery`**：通过 `EventAdapter` 将会话事件转换为标准的 v1 领域事件，并触发飞书通知投递。

## 心跳机制 (Heartbeat)

插件启动后会开启一个后台心跳循环，定期向 Bridge 发送状态报告。

- **发送频率**：默认每 30 秒一次。
- **数据内容**：包含 `sessionId`（如果当前有活跃会话）和 `uptimeSeconds`（插件运行时间）。
- **鉴权**：心跳请求使用与其他插件操作相同的 HMAC-SHA256 签名协议。
- **日志**：Bridge 接收到心跳后会记录 debug 级别的日志，可通过 `--print-logs` 查看。

## 消息注入 (Message Injection)

插件内部集成了 `MessageInjector`，封装了 `ctx.client.session.prompt()` 方法，为未来的双向通信提供基础。

- `injectTextMessage`：向会话注入纯文本消息。
- `injectSelectionResult`：将选择结果以 JSON 格式注入会话。
- `injectAuthorizationResult`：将授权结果（允许/拒绝）注入会话。

## 架构说明

- **安全性**：所有从插件发往 Bridge 的请求（包括心跳和会话事件）都经过 HMAC 签名验证。
- **健壮性**：心跳失败不会导致插件崩溃，仅记录错误日志。
- **生命周期**：心跳在插件加载时启动，在进程退出前（`beforeExit`）停止。

## 实现位置

- 插件入口：`packages/opencode-feishu-plugin/src/runtime/plugin.ts`
- 心跳逻辑：`packages/opencode-feishu-plugin/src/runtime/heartbeat.ts`
- 事件处理：`packages/opencode-feishu-plugin/src/runtime/session-event-handler.ts`
- 消息注入：`packages/opencode-feishu-plugin/src/runtime/message-injector.ts`
