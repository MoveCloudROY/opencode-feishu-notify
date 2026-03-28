# 架构说明

本页描述 feishu-opencode-plugin 项目的包边界、运行时数据流、存储层设计与系统约束。

## 包结构

仓库采用 Bun workspace monorepo，包含以下三个主包：

### `packages/shared`

共享领域契约层，不依赖任何运行时服务：

- 定义 v1 Domain Event 类型与 Zod schema
- 定义投递状态（`V1_DELIVERY_STATES`）、支持的入站飞书事件类型（`V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES`）
- 定义规范用户 key（`CANONICAL_FEISHU_USER_KEY = "open_id"`）
- 提供 `assertSingleActiveAwaitingHumanTask` 守卫——每个 `open_id` 最多一条活跃等待记录
- 提供 fixture 集与状态映射工具

### `packages/opencode-feishu-plugin`

OpenCode 侧插件包，采用 **运行时插件 (Runtime Plugin)** 与 **SDK 辅助工具 (SDK Helpers)** 分离的架构：

- **运行时入口 (`src/index.ts`)**：仅导出 `plugin` 函数，供 OpenCode 运行时通过 `.opencode/plugins/` shim 加载。
- **SDK 子路径 (`src/sdk/index.ts`)**：导出 `BridgePublisher` 与 `BridgeAwaitHumanReplyClient` 等辅助工具，供集成开发者显式导入。
- **V1 注册范围**：插件注册了 `feishu.awaitHumanReply` 工具、`event` 钩子以及 `tool.execute.after` 钩子。通过监听 `session.idle` 和 `session.error` 事件，插件能够自动将任务完成（`task.completed`）或中断（`task.interrupted`）状态投递至 Bridge。
- **核心组件**：
  - `BridgePublisher` — 将 v1 Domain Event 签名后 POST 至 Bridge ingress。
  - `BridgeAwaitHumanReplyClient` — 在 `task.awaiting_human_reply` 场景下管理绑定写入与回复轮询。
- **默认配置**：连接 `http://127.0.0.1:4319/plugin-ingress`，可通过 `bridgeIngressUrl` 覆盖。
- **签名算法**：HMAC-SHA256，签名 = `sha256=${hmac(secret, "${timestamp}.${body}")}`。

### `packages/feishu-bridge`

Bridge 服务包（以独立进程运行）：

- **配置层**（`config/schema.ts`）：通过 Zod 校验所有环境变量，启动时强制验证
- **存储层**（`db/`）：SQLite via `better-sqlite3`，提供 `StorageDriver` 接口，同时支持 Node 和 Bun 适配器
- **仓储层**（`db/repositories.ts`）：封装 binding、delivery、inbound event、reply resolution 的读写操作
- **Plugin Ingress 处理器**（`server/plugin-ingress/handler.ts`）：验证 HMAC 签名与时间戳容忍窗口，分发四种操作
- **HTTP Host**（`server/http-host.ts`）：Node `node:http` 服务器，默认绑定 `127.0.0.1:4319`
- **回复解析运行时**（`services/reply-resolution/`）：解析入站飞书事件为人工回复，持久化至 SQLite
- **长连接运行时**（`runtime/long-connection/`）：接入飞书长连接 SDK，接收入站事件
- **BridgeApp 组合根**（`app/bridge-app.ts`）：编排上述所有依赖的 `start()` / `stop()` 生命周期
- **CLI**（`cli/opencode-bridge.ts`）：解析命令行参数，调用 `BridgeApp`，注册 SIGINT/SIGTERM 处理

## 运行时数据流

```
OpenCode (task lifecycle & session events)
    │
    ▼
[packages/opencode-feishu-plugin]
    BridgePublisher.publish(event)          → POST /plugin-ingress (operation: record_outbound_delivery)
    BridgeAwaitHumanReplyClient             → POST /plugin-ingress (operation: upsert_binding)
                                            → POST /plugin-ingress (operation: poll_resolved_reply) [轮询]
    Heartbeat                               → POST /plugin-ingress (operation: heartbeat) [定期]
    SessionEventHandler                     → POST /plugin-ingress (operation: session_event) [事件触发]
    │
    ▼ HTTP (HMAC signed)
[packages/feishu-bridge] — opencode-bridge start
    PluginIngressHandler
        → upsert_binding          → SQLite: bindings
        → record_outbound_delivery → SQLite: outbound_deliveries
        → record_inbound_event    → SQLite: inbound_events
        → poll_resolved_reply     → ReplyResolutionRuntime → SQLite: resolved_replies
        → heartbeat               → Debug Log
        → session_event           → Info Log
    │
    ▼ 长连接
[Feishu 飞书]
    发送消息 → 用户收到通知
    用户回复 → FeishuLongConnectionRuntime → ReplyAwareLongConnectionReceiver → SQLite
    │
    ▼
[packages/opencode-feishu-plugin]
    BridgePublisher.publish(event)          → POST /plugin-ingress (operation: record_outbound_delivery)
    BridgeAwaitHumanReplyClient             → POST /plugin-ingress (operation: upsert_binding)
                                            → POST /plugin-ingress (operation: poll_resolved_reply) [轮询]
    │
    ▼ HTTP (HMAC signed)
[packages/feishu-bridge] — opencode-bridge start
    PluginIngressHandler
        → upsert_binding          → SQLite: bindings
        → record_outbound_delivery → SQLite: outbound_deliveries
        → record_inbound_event    → SQLite: inbound_events
        → poll_resolved_reply     → ReplyResolutionRuntime → SQLite: resolved_replies
    │
    ▼ 长连接
[Feishu 飞书]
    发送消息 → 用户收到通知
    用户回复 → FeishuLongConnectionRuntime → ReplyAwareLongConnectionReceiver → SQLite
```

## 存储层设计

- 存储使用 SQLite（`better-sqlite3`）
- `StorageDriver` 接口抽象底层驱动，支持 Node 适配器（`createNodeStorageDriver`）和 Bun 适配器
- 数据库路径由 `BRIDGE_SQLITE_PATH` 环境变量控制（默认 `.data/feishu-bridge.sqlite`）
- Bridge 启动时执行 schema migration（`prepareSqliteDatabase`）
- 回复解析状态持久化：Bridge 进程重启后，Plugin 的 `poll_resolved_reply` 仍可获取已到达的回复

## 默认端点行为

- HTTP ingress 绑定地址：`127.0.0.1:4319`，路径 `/plugin-ingress`
- 完整默认 URL：`http://127.0.0.1:4319/plugin-ingress`
- 地址在代码中硬编码为默认值，当前版本不支持通过环境变量覆盖 host/port

## 系统约束

- **v1 单活跃等待限制**：每个 `open_id` 同一时刻最多一条活跃的 `awaiting_human_reply` 关联记录，由 `assertSingleActiveAwaitingHumanTask` 在共享层强制执行
- **本地优先**：Plugin 和 Bridge 默认在同一机器上运行，通过 localhost 通信；远端部署需要显式覆盖 `bridgeIngressUrl`
- **无鉴权持久化**：HMAC 签名仅用于 Plugin → Bridge 的传输鉴权，SQLite 层不加密
- **无生产部署编排**：本仓库不包含容器镜像、部署脚本或运维自动化
- **长连接运行时**：生产环境 `start` 命令使用 `FeishuLongConnectionRuntime`（真实飞书长连接 SDK，需要企业凭据）；测试中使用 `InMemoryLongConnectionRuntime`

## 测试边界

- `tests/harness/` 在无网络情况下完整覆盖 ingress→SQLite→回复解析的完整路径
- `tests/workspace/` 验证 CLI 包的 bin entry 可执行性（smoke）
- `tests/docs/` 验证文档结构契约（docs-check）
- 无真实飞书 API 调用；长连接运行时在测试中使用 `InMemoryLongConnectionRuntime`
