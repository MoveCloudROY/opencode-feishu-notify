# Plugin API

本页描述 `packages/opencode-plugin` 对外暴露的两个主要接口：`BridgePublisher`（事件投递）和 `BridgeAwaitHumanReplyClient`（等待回复）。

## BridgePublisher

用于将 OpenCode 任务生命周期事件投递至 Bridge。

### 创建实例

```typescript
import { createBridgePublisher } from "@feishu-opencode/opencode-plugin";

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

## BridgeAwaitHumanReplyClient

用于在 `task.awaiting_human_reply` 场景下管理等待绑定与回复轮询。

### 创建实例

```typescript
import { createBridgeAwaitHumanReplyClient } from "@feishu-opencode/opencode-plugin";

const client = createBridgeAwaitHumanReplyClient({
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

- `packages/opencode-plugin/src/bridge-publisher.ts`
- `packages/opencode-plugin/src/tools/bridge-wait-client.ts`
- `packages/opencode-plugin/src/tools/await-human-reply.ts`（接口类型定义）
