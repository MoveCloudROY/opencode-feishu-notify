import { z } from "zod";

export const BRIDGE_WRITE_ACTOR = "feishu-bridge" as const;

const BindingStateSchema = z.enum(["awaiting_human_reply", "reply_received", "expired"]);
const DeliveryStateSchema = z.enum(["pending", "processing", "delivered", "failed"]);

const JsonObjectSchema = z.record(z.string(), z.unknown());

export const OutboundDeliveryLedgerEntrySchema = z.object({
  deliveryId: z.string().min(1),
  dedupeKey: z.string().min(1),
  eventType: z.string().min(1),
  taskId: z.string().min(1),
  openId: z.string().min(1),
  correlationId: z.string().min(1).optional(),
  state: DeliveryStateSchema.default("pending"),
  attemptCount: z.number().int().nonnegative().default(0),
  providerMessageId: z.string().min(1).optional(),
  nextRetryAt: z.string().datetime().optional(),
  lastError: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime()
});

export const InboundEventLedgerEntrySchema = z.object({
  ingressId: z.string().min(1),
  dedupeKey: z.string().min(1),
  eventType: z.string().min(1),
  openId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  signature: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).default({}),
  processedAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime()
});

export const BindingRecordSchema = z.object({
  correlationId: z.string().min(1),
  taskId: z.string().min(1),
  openId: z.string().min(1),
  state: BindingStateSchema,
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime()
});

const ResolvedReplyAcceptedLedgerEntrySchema = z.object({
  correlationId: z.string().min(1),
  state: z.literal("accepted"),
  dedupeKey: z.string().min(1),
  openId: z.string().min(1),
  reply: JsonObjectSchema
});

const ResolvedReplyRejectedLedgerEntrySchema = z.object({
  correlationId: z.string().min(1),
  state: z.literal("rejected"),
  dedupeKey: z.string().min(1),
  openId: z.string().min(1),
  rejection: JsonObjectSchema
});

export const ResolvedReplyLedgerEntrySchema = z.discriminatedUnion("state", [
  ResolvedReplyAcceptedLedgerEntrySchema,
  ResolvedReplyRejectedLedgerEntrySchema
]);

export type BindingRecord = z.infer<typeof BindingRecordSchema>;
export type OutboundDeliveryLedgerEntry = z.infer<typeof OutboundDeliveryLedgerEntrySchema>;
export type InboundEventLedgerEntry = z.infer<typeof InboundEventLedgerEntrySchema>;
export type ResolvedReplyLedgerEntry = z.infer<typeof ResolvedReplyLedgerEntrySchema>;
