import { z } from "zod";

import { OutboundDeliveryLedgerEntrySchema } from "../../db/contracts.js";

const InboundFeishuEventSchema = z.object({
  eventType: z.enum(["im.message.receive_v1", "card.action.trigger"]),
  openId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  body: z.record(z.string(), z.unknown()).default({})
});

const CorrelationRecordSchema = z.object({
  correlationId: z.string().min(1),
  taskId: z.string().min(1),
  openId: z.string().min(1),
  state: z.enum(["awaiting_human_reply", "reply_received", "expired"]),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime()
});

const InboundIngressOperationSchema = z.object({
  operation: z.literal("record_inbound_event"),
  ingressId: z.string().min(1),
  dedupeKey: z.string().min(1),
  expiresAt: z.string().datetime(),
  inboundEvent: InboundFeishuEventSchema
});

const BindingIngressOperationSchema = z.object({
  operation: z.literal("upsert_binding"),
  binding: CorrelationRecordSchema
});

const OutboundIngressOperationSchema = z.object({
  operation: z.literal("record_outbound_delivery"),
  outboundDelivery: OutboundDeliveryLedgerEntrySchema
});

const PollResolvedReplyOperationSchema = z.object({
  operation: z.literal("poll_resolved_reply"),
  openId: z.string().min(1),
  correlationId: z.string().min(1),
  nowIso: z.string().datetime().optional()
});

const RegisterPluginOperationSchema = z.object({
  operation: z.literal("register_plugin")
});

const HeartbeatOperationSchema = z.object({
  operation: z.literal("heartbeat"),
  sessionId: z.string().min(1),
  uptimeSeconds: z.number().int().nonnegative()
});

const SessionEventOperationSchema = z.object({
  operation: z.literal("session_event"),
  sessionId: z.string().min(1),
  eventType: z.enum(["session.idle", "session.error", "session.created", "session.updated", "question.asked", "permission.asked"]),
  mappedType: z.enum(["task.completed", "task.interrupted"]).optional(),
  payload: z.record(z.string(), z.unknown()).default({})
});

export const PluginIngressPayloadSchema = z.object({
  requestId: z.string().min(1),
  sentAt: z.string().datetime(),
  operation: z.discriminatedUnion("operation", [
    InboundIngressOperationSchema,
    BindingIngressOperationSchema,
    OutboundIngressOperationSchema,
    PollResolvedReplyOperationSchema,
    RegisterPluginOperationSchema,
    HeartbeatOperationSchema,
    SessionEventOperationSchema
  ])
});

export type PluginIngressPayload = z.infer<typeof PluginIngressPayloadSchema>;
export { HeartbeatOperationSchema, SessionEventOperationSchema };
