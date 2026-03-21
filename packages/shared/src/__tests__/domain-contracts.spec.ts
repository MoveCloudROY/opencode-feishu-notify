import { describe, expect, it } from "vitest";

import {
  CANONICAL_FEISHU_USER_KEY,
  CorrelationRecordSchema,
  DELIVERY_STATE_FIXTURES,
  InboundFeishuEventSchema,
  V1DeliveryStateSchema,
  V1DomainEventSchema,
  V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES,
  assertSingleActiveAwaitingHumanTask,
  assertSupportedInboundFeishuEventType
} from "../index.js";

describe("v1 domain contracts", () => {
  it("freezes the canonical v1 user identifier key to open_id", () => {
    expect(CANONICAL_FEISHU_USER_KEY).toBe("open_id");
  });

  it("accepts only the supported inbound Feishu callback/event types", () => {
    expect(V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES).toEqual([
      "im.message.receive_v1",
      "card.action.trigger"
    ]);

    expect(assertSupportedInboundFeishuEventType("im.message.receive_v1")).toBe(
      "im.message.receive_v1"
    );
    expect(assertSupportedInboundFeishuEventType("card.action.trigger")).toBe(
      "card.action.trigger"
    );
  });

  it("rejects unsupported callback types", () => {
    expect(() => assertSupportedInboundFeishuEventType("im.message.receive"))
      .toThrowErrorMatchingInlineSnapshot(
        `[Error: Unsupported Feishu callback/event type for v1: im.message.receive]`
      );
  });

  it("locks v1 delivery states", () => {
    expect(DELIVERY_STATE_FIXTURES.map((state) => V1DeliveryStateSchema.parse(state))).toEqual(
      DELIVERY_STATE_FIXTURES
    );
    expect(() => V1DeliveryStateSchema.parse("queued")).toThrow();
  });

  it("validates canonical domain and inbound event payloads", () => {
    const domainEvent = V1DomainEventSchema.parse({
      type: "task.awaiting_human_reply",
      taskId: "task-1",
      openId: "ou_1",
      occurredAt: "2026-03-21T08:00:00.000Z",
      correlationId: "corr-1",
      payload: { prompt: "confirm" }
    });

    const inboundEvent = InboundFeishuEventSchema.parse({
      eventType: "card.action.trigger",
      openId: "ou_1",
      receivedAt: "2026-03-21T08:00:01.000Z",
      actionTag: "approve"
    });

    expect(domainEvent.type).toBe("task.awaiting_human_reply");
    expect(inboundEvent.eventType).toBe("card.action.trigger");
  });

  it("rejects multiple active waiting tasks for one user", () => {
    const records = [
      CorrelationRecordSchema.parse({
        correlationId: "corr-a",
        taskId: "task-a",
        openId: "ou_123",
        state: "awaiting_human_reply",
        createdAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T09:00:00.000Z"
      }),
      CorrelationRecordSchema.parse({
        correlationId: "corr-b",
        taskId: "task-b",
        openId: "ou_123",
        state: "awaiting_human_reply",
        createdAt: "2026-03-21T08:01:00.000Z",
        expiresAt: "2026-03-21T09:01:00.000Z"
      })
    ];

    expect(() => assertSingleActiveAwaitingHumanTask(records))
      .toThrowErrorMatchingInlineSnapshot(
        `[Error: Only one active awaiting-human task is allowed per user in v1. open_id=ou_123]`
      );
  });
});
