import { z } from "zod";

export const CANONICAL_FEISHU_USER_KEY = "open_id" as const;

export const V1_DOMAIN_EVENT_TYPES = [
  "task.completed",
  "task.interrupted",
  "task.awaiting_human_reply",
  "task.reply_received",
  "question.asked",
  "permission.asked"
] as const;

export const V1DomainEventTypeSchema = z.enum(V1_DOMAIN_EVENT_TYPES);

export const V1_DELIVERY_STATES = [
  "pending",
  "processing",
  "delivered",
  "failed"
] as const;

export const V1DeliveryStateSchema = z.enum(V1_DELIVERY_STATES);

export const V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES = [
  "im.message.receive_v1",
  "card.action.trigger"
] as const;

export const V1SupportedInboundFeishuEventTypeSchema = z.enum(
  V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES
);

export const CorrelationRecordSchema = z.object({
  correlationId: z.string().min(1),
  taskId: z.string().min(1),
  openId: z.string().min(1),
  state: z.enum(["awaiting_human_reply", "reply_received", "expired"]),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime()
});

export const V1DomainEventSchema = z.object({
  type: V1DomainEventTypeSchema,
  taskId: z.string().min(1),
  openId: z.string().min(1),
  occurredAt: z.string().datetime(),
  correlationId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).default({})
});

export const InboundFeishuEventSchema = z.object({
  eventType: V1SupportedInboundFeishuEventTypeSchema,
  openId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  body: z.record(z.string(), z.unknown()).default({})
});

export type V1DomainEventType = z.infer<typeof V1DomainEventTypeSchema>;
export type V1DeliveryState = z.infer<typeof V1DeliveryStateSchema>;
export type V1SupportedInboundFeishuEventType = z.infer<
  typeof V1SupportedInboundFeishuEventTypeSchema
>;
export type CorrelationRecord = z.infer<typeof CorrelationRecordSchema>;
export type V1DomainEvent = z.infer<typeof V1DomainEventSchema>;
export type InboundFeishuEvent = z.infer<typeof InboundFeishuEventSchema>;

export const assertSupportedInboundFeishuEventType = (
  eventType: string
): V1SupportedInboundFeishuEventType => {
  const parsed = V1SupportedInboundFeishuEventTypeSchema.safeParse(eventType);
  if (!parsed.success) {
    throw new Error(
      `Unsupported Feishu callback/event type for v1: ${eventType}`
    );
  }

  return parsed.data;
};

export const assertSingleActiveAwaitingHumanTask = (
  records: readonly CorrelationRecord[]
): void => {
  const activeAwaitingCountByOpenId = new Map<string, number>();

  for (const record of records) {
    if (record.state !== "awaiting_human_reply") {
      continue;
    }

    activeAwaitingCountByOpenId.set(
      record.openId,
      (activeAwaitingCountByOpenId.get(record.openId) ?? 0) + 1
    );
  }

  for (const [openId, activeAwaitingCount] of activeAwaitingCountByOpenId) {
    if (activeAwaitingCount > 1) {
      throw new Error(
        `Only one active awaiting-human task is allowed per user in v1. open_id=${openId}`
      );
    }
  }
};
