# Plugin → Bridge 投递流程

## 功能概述

当 OpenCode 任务发生生命周期事件时，Plugin 将事件序列化为 v1 Domain Event，通过 HMAC 签名后以 HTTP POST 发送至 Bridge 的 Plugin Ingress 端点，Bridge 验证签名并将投递记录写入 SQLite。

## 支持的出站事件类型

仅以下三种事件类型会被投递（其余类型被静默丢弃）：

| 事件类型 | 触发时机 |
|---|---|
| `task.completed` | OpenCode 任务完成 |
| `task.interrupted` | OpenCode 任务被中断 |
| `task.awaiting_human_reply` | OpenCode 任务暂停，等待人工回复 |

> `task.reply_received` 由 Bridge 内部生成，不由 Plugin 直接投递。

## 签名协议

每次 HTTP 请求携带两个鉴权头：

- `x-feishu-plugin-timestamp`：Unix 时间戳（秒，字符串）
- `x-feishu-plugin-signature`：`sha256=` + HMAC-SHA256 摘要

签名计算方式：

```
HMAC-SHA256(sharedSecret, "${timestamp}.${rawBody}")
```

摘要以十六进制编码，前缀为 `sha256=`。

## 请求格式

```json
{
  "requestId": "plugin-request-1",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": {
    "operation": "record_outbound_delivery",
    "outboundDelivery": {
      "deliveryId": "plugin-delivery-task-123-1",
      "dedupeKey": "event:task.completed:task-123:2024-01-01T00:00:00.000Z",
      "eventType": "task.completed",
      "taskId": "task-123",
      "openId": "ou_xxx",
      "correlationId": "corr-abc",
      "state": "pending",
      "attemptCount": 0,
      "payload": {},
      "createdAt": "2024-01-01T00:00:00.000Z",
      "expiresAt": "2024-01-01T00:30:00.000Z"
    }
  }
}
```

## 响应

- `202 Accepted`：Bridge 已接受并写入投递记录
- `401 Unauthorized`：签名验证失败或时间戳超出容忍窗口
- `400 Bad Request`：JSON 解析失败或 schema 校验失败

## 幂等去重

每条投递记录携带 `dedupeKey`（格式：`event:${eventType}:${taskId}:${occurredAt}`）。Bridge 使用 `dedupeKey` 实现幂等写入，重复投递同一事件不会产生重复记录。

## 实现位置

- Plugin 侧：`packages/opencode-feishu-plugin/src/sdk/bridge-publisher.ts`
- Bridge 侧：`packages/feishu-bridge/src/server/plugin-ingress/handler.ts`（`record_outbound_delivery` 分支）
- 共享契约：`packages/shared/src/v1/contracts.ts`

## 约束

- 投递超时默认为 30 分钟（`expiresInSeconds = 30 * 60`），超时后记录过期
- Plugin 侧无重试逻辑；投递失败会抛出异常
- Bridge 的时间戳容忍窗口由 `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS` 控制（默认 300 秒）
