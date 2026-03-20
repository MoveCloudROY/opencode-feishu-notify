import {
  InboundFeishuEventSchema,
  V1SupportedInboundFeishuEventTypeSchema,
  type InboundFeishuEvent,
  type V1SupportedInboundFeishuEventType
} from "@feishu-opencode/shared";
import { z } from "zod";

const recordOfUnknownSchema = z.record(z.string(), z.unknown());

const stringOrUndefined = (value: unknown): string | undefined => {
  return typeof value === "string" && value.length > 0 ? value : undefined;
};

const asRecord = (value: unknown): Record<string, unknown> | null => {
  const parsed = recordOfUnknownSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

const lookup = (
  root: Record<string, unknown>,
  path: readonly string[]
): unknown => {
  let current: unknown = root;

  for (const key of path) {
    const currentRecord = asRecord(current);
    if (!currentRecord) {
      return undefined;
    }

    current = currentRecord[key];
  }

  return current;
};

export const NormalizedInboundReplySchema = z.object({
  sourceEventType: z.union([
    z.literal("im.message.receive_v1"),
    z.literal("card.action.trigger")
  ]),
  dedupeKey: z.string().min(1),
  openId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  replyText: z.string().min(1).optional(),
  body: z.record(z.string(), z.unknown()).default({})
});

export type NormalizedInboundReply = z.infer<typeof NormalizedInboundReplySchema>;

export type InboundNormalizationResult =
  | {
      ok: true;
      inboundEvent: InboundFeishuEvent;
      normalizedReply: Omit<NormalizedInboundReply, "dedupeKey">;
    }
  | {
      ok: false;
      reason:
        | "payload_not_object"
        | "missing_event_type"
        | "unsupported_event_type"
        | "missing_open_id"
        | "missing_message_id"
        | "missing_action_tag"
        | "invalid_received_at"
        | "schema_validation_failed";
      details?: string;
    };

const parseMessageBody = (
  content: unknown
): {
  body: Record<string, unknown>;
  replyText?: string;
} => {
  if (typeof content === "string") {
    try {
      const parsed = JSON.parse(content) as unknown;
      const body = asRecord(parsed);
      if (body) {
        return {
          body,
          replyText: stringOrUndefined(body.text)
        };
      }
    } catch {
      return {
        body: { text: content },
        replyText: content
      };
    }
  }

  const body = asRecord(content);
  if (body) {
    return {
      body,
      replyText: stringOrUndefined(body.text)
    };
  }

  return {
    body: {},
    replyText: undefined
  };
};

export const computeInboundDedupeKey = (event: InboundFeishuEvent): string => {
  if (event.messageId) {
    return `message:${event.messageId}`;
  }

  return `action:${event.openId}:${event.actionTag ?? "missing_action_tag"}`;
};

const normalizeTextReply = (
  payload: Record<string, unknown>,
  receivedAt: string
): InboundNormalizationResult => {
  const openId = stringOrUndefined(
    lookup(payload, ["event", "sender", "sender_id", "open_id"]) ??
      lookup(payload, ["event", "sender", "open_id"]) ??
      lookup(payload, ["event", "open_id"])
  );
  if (!openId) {
    return { ok: false, reason: "missing_open_id" };
  }

  const messageId = stringOrUndefined(
    lookup(payload, ["event", "message", "message_id"]) ?? lookup(payload, ["event", "message_id"])
  );
  if (!messageId) {
    return { ok: false, reason: "missing_message_id" };
  }

  const parsedBody = parseMessageBody(
    lookup(payload, ["event", "message", "content"]) ?? lookup(payload, ["event", "content"])
  );

  const parsedEvent = InboundFeishuEventSchema.safeParse({
    eventType: "im.message.receive_v1",
    openId,
    receivedAt,
    messageId,
    body: parsedBody.body
  });

  if (!parsedEvent.success) {
    return {
      ok: false,
      reason: "schema_validation_failed",
      details: parsedEvent.error.message
    };
  }

  return {
    ok: true,
    inboundEvent: parsedEvent.data,
    normalizedReply: {
      sourceEventType: "im.message.receive_v1",
      openId,
      receivedAt,
      messageId,
      replyText: parsedBody.replyText,
      body: parsedBody.body
    }
  };
};

const normalizeCardAction = (
  payload: Record<string, unknown>,
  receivedAt: string
): InboundNormalizationResult => {
  const openId = stringOrUndefined(
    lookup(payload, ["event", "open_id"]) ??
      lookup(payload, ["event", "operator", "operator_id", "open_id"]) ??
      lookup(payload, ["event", "operator", "open_id"])
  );
  if (!openId) {
    return { ok: false, reason: "missing_open_id" };
  }

  const actionTag = stringOrUndefined(lookup(payload, ["event", "action", "tag"]));
  if (!actionTag) {
    return { ok: false, reason: "missing_action_tag" };
  }

  const messageId = stringOrUndefined(
    lookup(payload, ["event", "open_message_id"]) ?? lookup(payload, ["event", "context", "open_message_id"])
  );

  const actionValue = asRecord(lookup(payload, ["event", "action", "value"])) ?? {};
  const replyText = stringOrUndefined(actionValue.replyText) ?? stringOrUndefined(actionValue.text);

  const parsedEvent = InboundFeishuEventSchema.safeParse({
    eventType: "card.action.trigger",
    openId,
    receivedAt,
    messageId,
    actionTag,
    body: actionValue
  });

  if (!parsedEvent.success) {
    return {
      ok: false,
      reason: "schema_validation_failed",
      details: parsedEvent.error.message
    };
  }

  return {
    ok: true,
    inboundEvent: parsedEvent.data,
    normalizedReply: {
      sourceEventType: "card.action.trigger",
      openId,
      receivedAt,
      messageId,
      actionTag,
      replyText,
      body: actionValue
    }
  };
};

export const normalizeInboundEventFromLongConnectionPayload = (
  payload: unknown,
  receivedAt: string
): InboundNormalizationResult => {
  const receivedAtParsed = z.string().datetime().safeParse(receivedAt);
  if (!receivedAtParsed.success) {
    return {
      ok: false,
      reason: "invalid_received_at",
      details: receivedAtParsed.error.message
    };
  }

  const root = asRecord(payload);
  if (!root) {
    return {
      ok: false,
      reason: "payload_not_object"
    };
  }

  const rawEventType = stringOrUndefined(lookup(root, ["header", "event_type"])) ??
    stringOrUndefined(lookup(root, ["event_type"]));
  if (!rawEventType) {
    return { ok: false, reason: "missing_event_type" };
  }

  const eventType = V1SupportedInboundFeishuEventTypeSchema.safeParse(
    rawEventType
  ) as
    | { success: true; data: V1SupportedInboundFeishuEventType }
    | { success: false };
  if (!eventType.success) {
    return { ok: false, reason: "unsupported_event_type" };
  }

  if (eventType.data === "im.message.receive_v1") {
    return normalizeTextReply(root, receivedAtParsed.data);
  }

  return normalizeCardAction(root, receivedAtParsed.data);
};
