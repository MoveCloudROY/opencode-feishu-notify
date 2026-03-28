# Plugin API

`packages/opencode-feishu-plugin` 提供了两种使用模式：**运行时插件 (Runtime Plugin)** 和 **SDK 辅助工具 (SDK Helpers)**。

## 运行时插件 vs SDK

| 模式 | 加载方式 | 核心功能 |
|---|---|---|
| **运行时插件** | 由 OpenCode 通过 `.opencode/plugins/` 自动加载 | 注册 `feishu.awaitHumanReply` 工具 |
| **SDK 辅助工具** | 从 `@feishu-opencode/opencode-feishu-plugin/sdk` 显式导入 | 提供 `BridgePublisher` 与 `BridgeWaitClient` |

### 运行时插件 (Runtime Plugin)

运行时插件是 OpenCode 任务执行环境的一部分。它通过根入口 `src/index.ts` 仅导出 `plugin` 函数，确保 OpenCode 加载器不会误加载其他辅助 API。

- **注册工具**：`feishu.awaitHumanReply`
- **配置方式**：通过 `.opencode/opencode.json` 的 `plugins` 配置项传入 `bridgeIngressUrl` 与 `bridgeSharedSecret`。

### SDK 辅助工具 (SDK Helpers)

如果您需要在自定义逻辑中手动投递事件或管理回复轮询，请使用 SDK 子路径导出。

> **注意**：请务必从 `/sdk` 子路径导入，不要直接从包根路径导入。

```typescript
import { 
  createBridgePublisher, 
  createBridgeWaitClient 
} from "@feishu-opencode/opencode-feishu-plugin/sdk";
```

## BridgePublisher

用于将 OpenCode 任务生命周期事件投递至 Bridge。

### 创建实例

```typescript
import { createBridgePublisher } from "@feishu-opencode/opencode-feishu-plugin/sdk";

const publisher = createBridgePublisher({
  // bridgeSharedSecret: "your-secret-min-16-chars",  // 可选：不传时回退读取 BRIDGE_PLUGIN_SHARED_SECRET
  bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",  // 可选，默认此值
  // logger?: OpenCodeLogger        // 可选，调试日志
  // fetchImpl?: typeof fetch       // 可选，自定义 fetch 实现
  // now?: () => Date               // 可选，自定义时钟（测试用）
  // requestIdFactory?: () => string
  // deliveryIdFactory?: (event) => string
});
```

### `publish(event)`

```typescript
const result = await publisher.publish(event);

// result 类型：
// | { published: true; requestId: string; deliveryId: string }
// | { published: false; reason: "unsupported_event_type" }
```

- 支持的事件类型：`task.completed`、`task.interrupted`、`task.awaiting_human_reply`
- 不支持的事件类型（如 `task.reply_received`）返回 `{ published: false, reason: "unsupported_event_type" }`，**不**抛出异常
- Bridge 返回非 `202` 状态码时抛出异常

### 事件对象结构（V1DomainEvent）

```typescript
{
  type: "task.completed" | "task.interrupted" | "task.awaiting_human_reply" | "task.reply_received",
  taskId: string,
  openId: string,           // 飞书用户 open_id
  occurredAt: string,       // ISO 8601 时间戳
  correlationId?: string,   // 关联 ID（等待回复场景必填）
  payload: Record<string, unknown>  // 默认 {}
}
```

## BridgeWaitClient

用于在 `task.awaiting_human_reply` 场景下管理等待绑定与回复轮询。

### 创建实例

```typescript
import { createBridgeWaitClient } from "@feishu-opencode/opencode-feishu-plugin/sdk";

const client = createBridgeWaitClient({
  // bridgeSharedSecret: "your-secret-min-16-chars",  // 可选：不传时回退读取 BRIDGE_PLUGIN_SHARED_SECRET
  bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",  // 可选
  // fetchImpl?: typeof fetch
  // now?: () => Date
  // requestIdFactory?: () => string
});
```

### `upsertAwaitingBinding(input)`

向 Bridge 注册等待绑定关系：

```typescript
await client.upsertAwaitingBinding({
  correlationId: "corr-abc",
  taskId: "task-123",
  openId: "ou_xxx",
  createdAt: "2024-01-01T00:00:00.000Z",
  expiresAt: "2024-01-02T00:00:00.000Z"
});
// Bridge 返回非 202 时抛出异常
```

### `publishAwaitingHumanReplyEvent(event)`

发送 `task.awaiting_human_reply` 事件至 Bridge（通过内部 `BridgePublisher`）：

```typescript
await client.publishAwaitingHumanReplyEvent(event);
// 发布失败时抛出异常
```

### `pollReply(input)`

轮询 Bridge 的回复解析结果：

```typescript
const result = await client.pollReply({
  openId: "ou_xxx",
  correlationId: "corr-abc",
  nowIso: new Date().toISOString()
});

// result 类型：
// | { status: "pending" }
// | { status: "success"; reply: ReplyObject }
// | { status: "expired"; reason: "binding_expired" | "binding_not_active" }
// | { status: "rejected"; reason: string; continueWaiting: boolean }
```

Bridge 返回非 `200` 时抛出异常。

## 默认值

| 参数 | 默认值 |
|---|---|
| `bridgeIngressUrl` | `http://127.0.0.1:4319/plugin-ingress` |
| `bridgeSharedSecret` | 若未显式传入，则读取 `BRIDGE_PLUGIN_SHARED_SECRET` |
| 投递超时（`expiresInSeconds`） | `1800`（30 分钟） |

## 实现位置

- `packages/opencode-feishu-plugin/src/sdk/bridge-publisher.ts`
- `packages/opencode-feishu-plugin/src/sdk/bridge-await-human-reply-client.ts`
- `packages/opencode-feishu-plugin/src/tools/await-human-reply.ts`（接口类型定义）

## 迁移与快速上手

### OpenCode 运行时用户 (如何加载插件)

1. **创建 Shim 文件**：在 OpenCode 项目根目录创建 `.opencode/plugins/feishu-opencode-plugin.ts`：
   ```typescript
   export { plugin } from "@feishu-opencode/opencode-feishu-plugin";
   ```
   *注：本地开发时可直接指向源码路径 `packages/opencode-feishu-plugin/src/index.js`。*
2. **配置参数**：在 `.opencode/opencode.json` 中配置 Bridge 连接信息：
   ```json
   {
     "plugins": {
       "feishu-opencode-plugin": {
         "config": {
           "bridgeIngressUrl": "http://127.0.0.1:4319/plugin-ingress",
           "bridgeSharedSecret": "your-secret-min-16-chars"
         }
       }
     }
   }
   ```
3. **V1 能力范围**：当前版本已支持 `feishu.awaitHumanReply`、`feishu.awaitSelection`、`permission.ask`、事件钩子（含 `session.idle`/`session.error` 触发的生命周期投递）以及插件心跳机制。

### SDK 消费者 (如何使用辅助 API)

1. **子路径导入**：所有辅助 API 必须从 `@feishu-opencode/opencode-feishu-plugin/sdk` 导入。直接从包根路径导入将无法获取这些工具。
2. **核心工具**：
   - `createBridgePublisher`：手动投递任务生命周期事件。
   - `createBridgeWaitClient`：管理等待绑定与回复轮询。
