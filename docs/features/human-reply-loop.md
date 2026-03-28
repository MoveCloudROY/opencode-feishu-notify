# 人工回复等待循环

## 功能概述

当 OpenCode 任务需要暂停等待飞书用户回复时，Plugin 通过 `feishu.awaitHumanReply` 工具触发显式等待流程：向 Bridge 注册等待绑定、发送 `task.awaiting_human_reply` 事件，然后轮询 Bridge 直到人工回复到达或等待超时。

## 流程步骤

```
Plugin
  │
  ├─ 1. POST /plugin-ingress  operation: upsert_binding
  │      （注册 awaiting_human_reply 绑定关系）
  │
  ├─ 2. POST /plugin-ingress  operation: record_outbound_delivery
  │      （发送 task.awaiting_human_reply 事件，通知飞书用户）
  │
  └─ 3. 轮询循环:
         POST /plugin-ingress  operation: poll_resolved_reply
             status: "pending"  → 继续等待
             status: "success"  → 返回回复内容，等待结束
             status: "expired"  → 绑定已过期，等待结束
             status: "rejected" → 回复被拒绝（continueWaiting 判断是否继续）
```

飞书用户回复路径：

```
飞书用户回复消息/点击卡片
    │
    ▼
Feishu 长连接 → Bridge InMemoryLongConnectionRuntime
    → ReplyAwareLongConnectionReceiver
    → SQLite: resolved_replies（持久化）
```

## 轮询返回值

| status | 含义 | 后续动作 |
|---|---|---|
| `pending` | 回复尚未到达 | 继续轮询 |
| `success` | 回复已到达，返回 `reply` 对象 | 结束等待，处理回复 |
| `expired` | 绑定已过期（`binding_expired` / `binding_not_active`） | 结束等待 |
| `rejected` | 回复被拒绝（见下方原因列表） | 根据 `continueWaiting` 决定 |

**`rejected` 原因：**

| reason | 含义 |
|---|---|
| `duplicate_reply` | 重复回复，已处理过 |
| `stale_no_active_binding` | 无活跃绑定 |
| `stale_binding_expired` | 绑定已过期 |
| `stale_correlation_mismatch` | correlationId 不匹配 |
| `ambiguous_multiple_active_bindings` | 存在多条活跃绑定（数据异常） |
| `ambiguous_anchor_mapping` | prompt anchor 映射不明确 |

## v1 单活跃等待限制

每个 `open_id` 同一时刻最多只能有一条活跃的 `awaiting_human_reply` 关联记录。超出限制时，共享层的 `assertSingleActiveAwaitingHumanTask` 会抛出错误。

## 回复内容结构

`status: "success"` 时返回的 `reply` 对象：

```typescript
{
  sourceEventType: "im.message.receive_v1" | "card.action.trigger",
  dedupeKey: string,
  openId: string,
  taskId: string,
  correlationId: string,
  receivedAt: string,       // ISO 8601
  messageId?: string,       // im.message.receive_v1 场景
  actionTag?: string,       // card.action.trigger 场景
  replyText?: string,       // 文本回复内容
  body: Record<string, unknown>
}
```

## 实现位置

- Plugin 等待客户端：`packages/opencode-feishu-plugin/src/sdk/bridge-await-human-reply-client.ts`
- Poll 接口定义：`packages/opencode-feishu-plugin/src/tools/await-human-reply.ts`
- Bridge ingress 处理：`packages/feishu-bridge/src/server/plugin-ingress/handler.ts`（`poll_resolved_reply` 分支）
- 回复解析运行时：`packages/feishu-bridge/src/services/reply-resolution/`

## 约束与边界

- Plugin 侧的轮询间隔与最大等待时长由调用方控制，框架不内置轮询间隔
- `poll_resolved_reply` 返回 `503` 表示 Bridge 的回复解析运行时不可用
- 仅支持 `im.message.receive_v1` 和 `card.action.trigger` 两种入站飞书事件类型
- 等待流程的完整离线验证参见：[测试与 Harness](testing-and-harness.md)
