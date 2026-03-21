# Domain Events API

本页描述 `packages/shared` 中定义的 v1 领域事件契约，包括事件类型、用户 key 规范、投递状态约束与守卫规则。

## 事件类型

v1 支持以下四种 Domain Event 类型（`V1_DOMAIN_EVENT_TYPES`）：

| 事件类型 | 说明 | 方向 |
|---|---|---|
| `task.completed` | OpenCode 任务完成 | Plugin → Bridge（出站） |
| `task.interrupted` | OpenCode 任务被中断 | Plugin → Bridge（出站） |
| `task.awaiting_human_reply` | OpenCode 任务暂停，等待人工回复 | Plugin → Bridge（出站，显式等待流程） |
| `task.reply_received` | 人工回复已被接收并处理 | Bridge 内部生成 |

> `task.awaiting_human_reply` 不是普通生命周期钩子事件。它属于显式等待流程的边界 API，由 Plugin 在调用 `BridgeAwaitHumanReplyClient` 时主动发送，不能被其他工具链随意触发。

## Domain Event 对象结构

```typescript
{
  type: V1DomainEventType,         // 事件类型（见上表）
  taskId: string,                  // OpenCode 任务 ID（非空）
  openId: string,                  // 飞书用户 open_id（非空）
  occurredAt: string,              // 事件发生时间，ISO 8601
  correlationId?: string,          // 关联 ID（等待回复场景必填，其余可选）
  payload: Record<string, unknown> // 泛型载荷（默认 {}）
}
```

## 规范用户 Key

飞书用户标识符在 v1 中固定使用 `open_id`：

```typescript
export const CANONICAL_FEISHU_USER_KEY = "open_id" as const;
```

所有跨模块的用户关联逻辑（绑定、投递路由、等待解析）均以 `open_id` 作为稳定标识符。

## 支持的入站飞书事件类型

v1 仅接受以下两种飞书入站事件类型（`V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES`）：

| 事件类型 | 描述 |
|---|---|
| `im.message.receive_v1` | 飞书消息接收事件 |
| `card.action.trigger` | 飞书卡片动作触发事件 |

不支持的入站事件类型由 `assertSupportedInboundFeishuEventType` 强制拒绝（抛出异常）。

## 投递状态

v1 投递记录（`outbound_deliveries`）的状态固定为以下四种（`V1_DELIVERY_STATES`）：

| 状态 | 含义 |
|---|---|
| `pending` | 已写入，等待处理 |
| `processing` | 正在投递中 |
| `delivered` | 已成功投递 |
| `failed` | 投递失败 |

v1 不允许其他投递状态。

## 关联记录状态

等待回复场景中，`CorrelationRecord` 的状态：

| 状态 | 含义 |
|---|---|
| `awaiting_human_reply` | 正在等待人工回复 |
| `reply_received` | 人工回复已到达 |
| `expired` | 等待已过期 |

## 守卫：单活跃等待限制

```typescript
assertSingleActiveAwaitingHumanTask(records: readonly CorrelationRecord[])
```

v1 限制：每个 `open_id` 同一时刻最多只能有一条状态为 `awaiting_human_reply` 的关联记录。违反此限制时抛出：

```
Only one active awaiting-human task is allowed per user in v1. open_id=<openId>
```

## 实现位置

- 契约定义：`packages/shared/src/v1/contracts.ts`
- Fixture 集：`packages/shared/src/v1/fixtures.ts`
- 状态映射工具：`packages/shared/src/v1/state-mapping.ts`
- 入口导出：`packages/shared/src/index.ts`
