# 核心概念

本页定义 feishu-opencode-plugin 项目中的关键术语，帮助开发者与运维者建立统一的概念认知。

## Plugin

**Plugin**（`packages/opencode-feishu-plugin`）是 OpenCode 侧的集成模块。它作为 **运行时插件 (Runtime Plugin)** 被 OpenCode 加载，负责：

- **注册工具**：在 OpenCode 运行时注册 `feishu.awaitHumanReply` 工具。
- **事件投递**：将任务生命周期事件序列化为 v1 Domain Event，通过 HMAC 签名后投递至 Bridge。
- **回复轮询**：在 `task.awaiting_human_reply` 场景下，向 Bridge 轮询回复结果，阻塞 OpenCode 工作流直到人工回复到达或超时。

### 加载机制

Plugin 通过 `.opencode/plugins/` 目录下的 shim 文件（如 `feishu-opencode-plugin.ts`）被 OpenCode 自动加载。OpenCode 加载器会遍历该模块导出的所有函数并执行。为了确保加载器仅执行插件入口，`packages/opencode-feishu-plugin` 的根入口仅导出 `plugin` 函数。

Plugin 默认连接本地 Bridge（`http://127.0.0.1:4319/plugin-ingress`），可通过 `bridgeIngressUrl` 参数覆盖。

## Bridge

**Bridge**（`packages/feishu-bridge`）是独立运行的服务进程，负责：

- 接收来自 Plugin 的签名 ingress 请求，验证 HMAC 签名与时间戳容忍窗口
- 持久化投递记录、绑定关系与回复解析状态至 SQLite
- 通过飞书长连接运行时将消息转发给对应飞书用户
- 接收飞书入站事件（消息/卡片动作），解析为人工回复，供 Plugin 轮询获取

Bridge 以 `opencode-bridge start` 命令启动，通过 SIGINT/SIGTERM 信号优雅停止。

## Domain Event

**Domain Event**（领域事件）是 Plugin 向 Bridge 发送的标准化事件对象，定义在 `packages/shared` 的 v1 契约中。

v1 支持的事件类型：

| 事件类型 | 触发时机 |
|---|---|
| `task.completed` | OpenCode 任务完成 |
| `task.interrupted` | OpenCode 任务被中断 |
| `task.awaiting_human_reply` | OpenCode 任务暂停，等待人工回复 |
| `task.reply_received` | 人工回复已被接收并处理 |

每个事件携带：`taskId`、`openId`、`occurredAt`、可选的 `correlationId`、以及泛型 `payload` 对象。

> `task.awaiting_human_reply` 不是普通的钩子触发事件，它属于显式等待流程的边界 API，由 Plugin 在进入等待状态时主动发送。

## Binding

**Binding**（绑定）记录 OpenCode 任务与飞书用户之间的关联关系，以 `open_id` 作为飞书用户的规范标识符。

- 绑定通过 `upsert_binding` 操作写入 Bridge
- 绑定记录有 TTL（`BRIDGE_BINDING_TTL_SECONDS`，默认 86400 秒）
- Bridge 依据绑定关系将 Domain Event 路由至对应的飞书用户

## Delivery（投递）

**Delivery**（投递记录）追踪单条 Domain Event 的投递状态。v1 投递状态：

| 状态 | 含义 |
|---|---|
| `pending` | 已写入，等待处理 |
| `processing` | 正在投递中 |
| `delivered` | 已成功投递 |
| `failed` | 投递失败 |

投递记录通过 `record_outbound_delivery` 操作写入 Bridge，包含 `dedupeKey` 用于幂等去重。

## Reply Resolution（回复解析）

**Reply Resolution**（回复解析）是 Bridge 对人工回复的解析与持久化机制：

- Bridge 接收飞书入站事件（`im.message.receive_v1`、`card.action.trigger`），通过 `record_inbound_event` 操作记录
- 回复解析结果持久化至 SQLite，保证在 Bridge 进程重启后仍可被 Plugin 通过 `poll_resolved_reply` 轮询获取
- 每个 `open_id` 在同一时刻最多只能有一条活跃的 `awaiting_human_reply` 关联记录（v1 单活跃等待限制）

## Plugin Ingress

**Plugin Ingress**（插件入口）是 Bridge 暴露的 HTTP 端点，接受来自 Plugin 的签名操作请求。

- 默认地址：`http://127.0.0.1:4319/plugin-ingress`
- 鉴权方式：HMAC-SHA256，使用 `x-feishu-plugin-timestamp` 与 `x-feishu-plugin-signature` 请求头
- 支持的操作：`upsert_binding`、`record_outbound_delivery`、`record_inbound_event`、`poll_resolved_reply`

详细接口规格参见：[Plugin Ingress API](apis/plugin-ingress-api.md)

## Canonical User Key

飞书用户的规范标识符在 v1 中固定为 `open_id`（`CANONICAL_FEISHU_USER_KEY`）。所有跨模块的用户关联逻辑均以 `open_id` 作为稳定 key。
