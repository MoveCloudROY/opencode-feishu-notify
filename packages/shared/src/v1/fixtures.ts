import type {
  CorrelationRecord,
  InboundFeishuEvent,
  V1DeliveryState,
  V1DomainEvent
} from "./contracts.js";
import type { OpenCodeLifecycleObservation } from "./state-mapping.js";

export const V1_FIXTURE_TIMESTAMPS = {
  observedAt: "2026-03-21T08:00:00.000Z",
  receivedAt: "2026-03-21T08:00:05.000Z",
  createdAt: "2026-03-21T08:00:10.000Z",
  expiresAt: "2026-03-21T08:30:10.000Z"
} as const;

export const OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES: readonly OpenCodeLifecycleObservation[] =
  [
    {
      taskId: "task-completed",
      openId: "ou_123",
      status: "completed",
      observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
      payload: { summary: "done" }
    },
    {
      taskId: "task-interrupted",
      openId: "ou_123",
      status: "interrupted",
      observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
      payload: { reason: "cancelled" }
    },
    {
      taskId: "task-awaiting",
      openId: "ou_123",
      status: "awaiting_human_reply",
      correlationId: "corr-awaiting-1",
      observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
      payload: { prompt: "Need confirmation" }
    },
    {
      taskId: "task-reply",
      openId: "ou_123",
      status: "reply_received",
      correlationId: "corr-awaiting-1",
      observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
      payload: { replyText: "approved" }
    }
  ];

export const EXPECTED_V1_DOMAIN_EVENT_FIXTURES: readonly V1DomainEvent[] = [
  {
    type: "task.completed",
    taskId: "task-completed",
    openId: "ou_123",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { summary: "done" }
  },
  {
    type: "task.interrupted",
    taskId: "task-interrupted",
    openId: "ou_123",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { reason: "cancelled" }
  },
  {
    type: "task.awaiting_human_reply",
    taskId: "task-awaiting",
    openId: "ou_123",
    correlationId: "corr-awaiting-1",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { prompt: "Need confirmation" }
  },
  {
    type: "task.reply_received",
    taskId: "task-reply",
    openId: "ou_123",
    correlationId: "corr-awaiting-1",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { replyText: "approved" }
  }
];

/** Additional fixtures for event types not derived from lifecycle observations. */
export const EXTRA_V1_DOMAIN_EVENT_FIXTURES: readonly V1DomainEvent[] = [
  {
    type: "question.asked",
    taskId: "task-question",
    openId: "ou_123",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { prompt: "Which option?" }
  },
  {
    type: "permission.asked",
    taskId: "task-permission",
    openId: "ou_123",
    occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
    payload: { operation: "fs:write" }
  }
];

/** All V1 domain event fixtures, including extra types not from lifecycle mapping. */
export const ALL_V1_DOMAIN_EVENT_FIXTURES: readonly V1DomainEvent[] = [
  ...EXPECTED_V1_DOMAIN_EVENT_FIXTURES,
  ...EXTRA_V1_DOMAIN_EVENT_FIXTURES
];

export const CORRELATION_RECORD_FIXTURES: readonly CorrelationRecord[] = [
  {
    correlationId: "corr-awaiting-1",
    taskId: "task-awaiting",
    openId: "ou_123",
    state: "awaiting_human_reply",
    createdAt: V1_FIXTURE_TIMESTAMPS.createdAt,
    expiresAt: V1_FIXTURE_TIMESTAMPS.expiresAt
  },
  {
    correlationId: "corr-awaiting-1",
    taskId: "task-awaiting",
    openId: "ou_123",
    state: "reply_received",
    createdAt: V1_FIXTURE_TIMESTAMPS.createdAt,
    expiresAt: V1_FIXTURE_TIMESTAMPS.expiresAt
  }
];

export const INBOUND_FEISHU_EVENT_FIXTURES: readonly InboundFeishuEvent[] = [
  {
    eventType: "im.message.receive_v1",
    openId: "ou_123",
    receivedAt: V1_FIXTURE_TIMESTAMPS.receivedAt,
    messageId: "om_message_1",
    body: { text: "hello" }
  },
  {
    eventType: "card.action.trigger",
    openId: "ou_123",
    receivedAt: V1_FIXTURE_TIMESTAMPS.receivedAt,
    actionTag: "approve",
    body: { value: "approved" }
  }
];

export const DELIVERY_STATE_FIXTURES: readonly V1DeliveryState[] = [
  "pending",
  "processing",
  "delivered",
  "failed"
];
