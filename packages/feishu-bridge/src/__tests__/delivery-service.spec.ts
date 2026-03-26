import { describe, expect, it, vi } from "vitest";

import { EXPECTED_V1_DOMAIN_EVENT_FIXTURES } from "../../../shared/src/v1/fixtures.js";

import type { BridgeLogger } from "../logger.js";

import type { OutboundDeliveryLedgerEntry } from "../db/contracts.js";
import { createOutboundDeliveryService } from "../services/outbound/delivery-service.js";

const FIXED_NOW = "2026-03-21T09:00:00.000Z";

const getFixtureEvent = (type: (typeof EXPECTED_V1_DOMAIN_EVENT_FIXTURES)[number]["type"]) => {
  const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((item) => item.type === type);
  if (!event) {
    throw new Error(`Missing fixture event for type=${type}`);
  }

  return event;
};

describe("createOutboundDeliveryService", () => {
  it("delivers a text status event and stores returned Feishu message ID", async () => {
    const attempts: OutboundDeliveryLedgerEntry[] = [];
    const sendSingleUserMessage = vi.fn().mockResolvedValue({
      ok: true,
      response: { messageId: "om_delivered_1" }
    });

    const service = createOutboundDeliveryService({
      transport: { sendSingleUserMessage },
      ledger: {
        recordOutboundDeliveryAttempt: (entry) => attempts.push(entry)
      },
      now: () => new Date(FIXED_NOW),
      deliveryIdFactory: () => "delivery-completed-1"
    });

    const result = await service.deliver(getFixtureEvent("task.completed"));

    expect(result).toEqual({
      status: "delivered",
      deliveryId: "delivery-completed-1",
      attemptCount: 1,
      messageId: "om_delivered_1"
    });
    expect(sendSingleUserMessage).toHaveBeenCalledTimes(1);
    expect(sendSingleUserMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        receiveIdType: "open_id",
        receiveId: "ou_123",
        msgType: "text"
      })
    );
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      deliveryId: "delivery-completed-1",
      state: "delivered",
      attemptCount: 1,
      providerMessageId: "om_delivered_1"
    });
  });

  it("schedules deterministic retry only for retryable transport failures", async () => {
    const attempts: OutboundDeliveryLedgerEntry[] = [];
    const service = createOutboundDeliveryService({
      transport: {
        sendSingleUserMessage: vi.fn().mockResolvedValue({
          ok: false,
          failure: {
            message: "rate limit",
            statusCode: 429,
            code: "too_many_requests",
            retryable: true
          }
        })
      },
      ledger: {
        recordOutboundDeliveryAttempt: (entry) => attempts.push(entry)
      },
      now: () => new Date(FIXED_NOW),
      deliveryIdFactory: () => "delivery-awaiting-1"
    });

    const result = await service.deliver(getFixtureEvent("task.awaiting_human_reply"));

    expect(result).toMatchObject({
      status: "failed",
      retryable: true,
      deliveryId: "delivery-awaiting-1",
      attemptCount: 1,
      nextRetryAt: "2026-03-21T09:00:30.000Z"
    });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      deliveryId: "delivery-awaiting-1",
      state: "failed",
      attemptCount: 1,
      nextRetryAt: "2026-03-21T09:00:30.000Z"
    });
    expect(attempts[0]?.lastError).toContain("status=429");
    expect(attempts[0]?.lastError).toContain("code=too_many_requests");
  });

  it("marks terminal failures without retry scheduling", async () => {
    const attempts: OutboundDeliveryLedgerEntry[] = [];
    const service = createOutboundDeliveryService({
      transport: {
        sendSingleUserMessage: vi.fn().mockResolvedValue({
          ok: false,
          failure: {
            message: "bad request",
            statusCode: 400,
            code: "invalid_param",
            retryable: false
          }
        })
      },
      ledger: {
        recordOutboundDeliveryAttempt: (entry) => attempts.push(entry)
      },
      now: () => new Date(FIXED_NOW),
      deliveryIdFactory: () => "delivery-interrupted-1"
    });

    const result = await service.deliver(getFixtureEvent("task.interrupted"));

    expect(result).toMatchObject({
      status: "failed",
      retryable: false,
      deliveryId: "delivery-interrupted-1",
      attemptCount: 1
    });
    expect(result).not.toHaveProperty("nextRetryAt");
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      state: "failed",
      attemptCount: 1
    });
    expect(attempts[0]?.nextRetryAt).toBeUndefined();
  });

  it("skips unsupported events without ledger writes", async () => {
    const recordOutboundDeliveryAttempt = vi.fn();
    const sendSingleUserMessage = vi.fn();

    const service = createOutboundDeliveryService({
      transport: { sendSingleUserMessage },
      ledger: {
        recordOutboundDeliveryAttempt
      },
      now: () => new Date(FIXED_NOW)
    });

    const result = await service.deliver(getFixtureEvent("task.reply_received"));

    expect(result).toEqual({
      status: "skipped",
      reason: "unsupported_event_type"
    });
    expect(sendSingleUserMessage).not.toHaveBeenCalled();
    expect(recordOutboundDeliveryAttempt).not.toHaveBeenCalled();
  });
});

  it("logs info on successful delivery", async () => {
    const logCalls: Array<{ level: string; obj: Record<string, unknown> }> = [];
    const makeLoggerWithBindings = (bindings: Record<string, unknown>): BridgeLogger => {
      const makeLevel = (level: string) => (obj: Record<string, unknown> | string, msg?: string) => {
        const record = typeof obj === "string" ? { ...bindings, msg: obj } : { ...bindings, ...obj, msg };
        logCalls.push({ level, obj: record });
      };
      return { level: "info", info: makeLevel("info"), warn: makeLevel("warn"), debug: makeLevel("debug"), error: makeLevel("error"), child: (b) => makeLoggerWithBindings({ ...bindings, ...b }) };
    };
    const logger = makeLoggerWithBindings({});

    const service = createOutboundDeliveryService({
      transport: { sendSingleUserMessage: vi.fn().mockResolvedValue({ ok: true, response: { messageId: "om_1" } }) },
      ledger: { recordOutboundDeliveryAttempt: vi.fn() },
      now: () => new Date(FIXED_NOW),
      logger
    });

    await service.deliver(getFixtureEvent("task.completed"));

    expect(logCalls.some((c) => c.level === "info" && String(c.obj["event"] ?? "").includes("delivered"))).toBe(true);
  });

  it("logs warn on failed delivery", async () => {
    const logCalls: Array<{ level: string; obj: Record<string, unknown> }> = [];
    const makeLoggerWithBindings = (bindings: Record<string, unknown>): BridgeLogger => {
      const makeLevel = (level: string) => (obj: Record<string, unknown> | string, msg?: string) => {
        const record = typeof obj === "string" ? { ...bindings, msg: obj } : { ...bindings, ...obj, msg };
        logCalls.push({ level, obj: record });
      };
      return { level: "info", info: makeLevel("info"), warn: makeLevel("warn"), debug: makeLevel("debug"), error: makeLevel("error"), child: (b) => makeLoggerWithBindings({ ...bindings, ...b }) };
    };
    const logger = makeLoggerWithBindings({});

    const service = createOutboundDeliveryService({
      transport: { sendSingleUserMessage: vi.fn().mockResolvedValue({ ok: false, failure: { message: "rate limited", retryable: true } }) },
      ledger: { recordOutboundDeliveryAttempt: vi.fn() },
      now: () => new Date(FIXED_NOW),
      logger
    });

    await service.deliver(getFixtureEvent("task.completed"));

    expect(logCalls.some((c) => c.level === "warn" && String(c.obj["event"] ?? "").includes("failed"))).toBe(true);
  });
