# Plugin Ingress API

本页描述 Bridge 暴露的 HTTP Plugin Ingress 端点的鉴权机制、支持的操作与完整状态码规格。

## 端点

```
POST http://127.0.0.1:4319/plugin-ingress
Content-Type: application/json
```

## 鉴权

每个请求必须携带以下两个 HTTP 头：

| 请求头 | 说明 |
|---|---|
| `x-feishu-plugin-timestamp` | Unix 时间戳（秒），字符串格式 |
| `x-feishu-plugin-signature` | HMAC-SHA256 签名，格式：`sha256=${hex_digest}` |

**签名计算方式：**

```
signature = "sha256=" + HMAC-SHA256(sharedSecret, "${timestamp}.${rawBody}")
```

其中：
- `sharedSecret` = `BRIDGE_PLUGIN_SHARED_SECRET` 环境变量值
- `timestamp` = `x-feishu-plugin-timestamp` 头的值（字符串）
- `rawBody` = 请求体的原始 JSON 字符串

**时间戳容忍窗口：** `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS`（默认 300 秒）。超出窗口的请求返回 `401`。

## 请求体结构

所有操作共享以下顶层结构：

```json
{
  "requestId": "plugin-request-1",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": { ... }
}
```

## 支持的操作

### `upsert_binding`

注册或更新 OpenCode 任务与飞书用户的绑定关系。

```json
{
  "requestId": "req-1",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": {
    "operation": "upsert_binding",
    "binding": {
      "correlationId": "corr-abc",
      "taskId": "task-123",
      "openId": "ou_xxx",
      "state": "awaiting_human_reply",
      "createdAt": "2024-01-01T00:00:00.000Z",
      "expiresAt": "2024-01-02T00:00:00.000Z"
    }
  }
}
```

**响应：** `202 { "requestId": "req-1", "accepted": true }`

### `record_outbound_delivery`

记录一条出站 Domain Event 投递记录。

```json
{
  "requestId": "req-2",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": {
    "operation": "record_outbound_delivery",
    "outboundDelivery": {
      "deliveryId": "delivery-1",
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

**响应：** `202 { "requestId": "req-2", "accepted": true }`

### `record_inbound_event`

记录一条从飞书接收的入站事件（消息或卡片动作）。

```json
{
  "requestId": "req-3",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": {
    "operation": "record_inbound_event",
    "ingressId": "ingress-1",
    "dedupeKey": "feishu:im.message:msg-123",
    "inboundEvent": {
      "eventType": "im.message.receive_v1",
      "openId": "ou_xxx",
      "receivedAt": "2024-01-01T00:00:00.000Z",
      "messageId": "om_xxx",
      "body": {}
    },
    "expiresAt": "2024-01-08T00:00:00.000Z"
  }
}
```

支持的 `eventType` 值：`im.message.receive_v1`、`card.action.trigger`

**响应：** `202 { "requestId": "req-3", "accepted": true }`

### `poll_resolved_reply`

查询已到达的人工回复解析结果。

```json
{
  "requestId": "req-4",
  "sentAt": "2024-01-01T00:00:00.000Z",
  "operation": {
    "operation": "poll_resolved_reply",
    "openId": "ou_xxx",
    "correlationId": "corr-abc",
    "nowIso": "2024-01-01T00:00:00.000Z"
  }
}
```

**响应：** `200 { "requestId": "req-4", "result": { ... } }`

`result` 结构详见 [Plugin API → pollReply](plugin-api.md#pollreplyinput)。

## 状态码

| 状态码 | 含义 | 触发条件 |
|---|---|---|
| `202` | 已接受 | 操作成功写入（非 `poll_resolved_reply`） |
| `200` | 查询结果 | `poll_resolved_reply` 操作成功返回 |
| `400` | 请求错误 | JSON 解析失败或 payload schema 校验失败 |
| `401` | 鉴权失败 | 缺少鉴权头、时间戳超出容忍窗口、签名验证失败 |
| `503` | 服务不可用 | `poll_resolved_reply` 时回复解析运行时未初始化 |

## 实现位置

- Ingress 处理器：`packages/feishu-bridge/src/server/plugin-ingress/handler.ts`
- 鉴权逻辑：`packages/feishu-bridge/src/server/plugin-ingress/auth.ts`
- Payload schema：`packages/feishu-bridge/src/server/plugin-ingress/schema.ts`
- HTTP 服务器：`packages/feishu-bridge/src/server/http-host.ts`
