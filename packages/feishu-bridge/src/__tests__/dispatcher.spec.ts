import { describe, expect, it, vi } from "vitest";

import { createOutboundDispatcher } from "../services/outbound/dispatcher.js";
import type { OutboundDeliveryLedgerEntry } from "../db/contracts.js";

const FIXED_NOW = "2026-03-21T09:00:00.000Z";

const makePendingEntry = (overrides: Partial<OutboundDeliveryLedgerEntry> = {}): OutboundDeliveryLedgerEntry => ({
  deliveryId: "d-1",
  dedupeKey: "dk-1",
  eventType: "task.completed",
  taskId: "task-1",
  openId: "ou_1",
  state: "pending",
  attemptCount: 0,
  payload: { occurredAt: FIXED_NOW },
  createdAt: FIXED_NOW,
  expiresAt: "2026-03-21T10:00:00.000Z",
  ...overrides
});

describe("createOutboundDispatcher", () => {
  it("calls deliveryService.deliver for each pending entry on first poll", async () => {
    const sendSingleUserMessage = vi.fn().mockResolvedValue({
      ok: true,
      response: { messageId: "om_msg_1" }
    });
    const markProcessing = vi.fn();
    const recordAttempt = vi.fn();

    const entry = makePendingEntry();

    const dispatcher = createOutboundDispatcher({
      transport: { sendSingleUserMessage },
      ledger: { recordOutboundDeliveryAttempt: recordAttempt },
      dispatchLedger: {
        listPendingOutboundDeliveries: vi.fn().mockReturnValueOnce([entry]).mockReturnValue([]),
        markOutboundDeliveryProcessing: markProcessing
      },
      now: () => new Date(FIXED_NOW),
      pollIntervalMs: 60_000 // large to prevent re-poll during test
    });

    // Wait for the first immediate poll to complete
    await new Promise<void>((resolve) => {
      const stop = dispatcher.start();
      setTimeout(() => {
        stop();
        resolve();
      }, 50);
    });

    expect(markProcessing).toHaveBeenCalledWith("d-1");
    expect(sendSingleUserMessage).toHaveBeenCalledTimes(1);
    expect(recordAttempt).toHaveBeenCalledTimes(1);
    expect(recordAttempt).toHaveBeenCalledWith(expect.objectContaining({ state: "delivered" }));
  });

  it("skips entries with unsupported event types without crashing", async () => {
    const sendSingleUserMessage = vi.fn();
    const recordAttempt = vi.fn();

    const unsupportedEntry = makePendingEntry({
      deliveryId: "d-unsupported",
      eventType: "task.reply_received" // not rendered by message-renderer
    });

    const dispatcher = createOutboundDispatcher({
      transport: { sendSingleUserMessage },
      ledger: { recordOutboundDeliveryAttempt: recordAttempt },
      dispatchLedger: {
        listPendingOutboundDeliveries: vi.fn().mockReturnValueOnce([unsupportedEntry]).mockReturnValue([]),
        markOutboundDeliveryProcessing: vi.fn()
      },
      now: () => new Date(FIXED_NOW),
      pollIntervalMs: 60_000
    });

    await new Promise<void>((resolve) => {
      const stop = dispatcher.start();
      setTimeout(() => {
        stop();
        resolve();
      }, 50);
    });

    // delivery-service returns skipped, no transport call, no ledger record
    expect(sendSingleUserMessage).not.toHaveBeenCalled();
    expect(recordAttempt).not.toHaveBeenCalled();
  });

  it("handles transport failure and records failed attempt", async () => {
    const sendSingleUserMessage = vi.fn().mockResolvedValue({
      ok: false,
      failure: { message: "rate limit", statusCode: 429, retryable: true }
    });
    const recordAttempt = vi.fn();

    const entry = makePendingEntry({ eventType: "task.interrupted" });

    const dispatcher = createOutboundDispatcher({
      transport: { sendSingleUserMessage },
      ledger: { recordOutboundDeliveryAttempt: recordAttempt },
      dispatchLedger: {
        listPendingOutboundDeliveries: vi.fn().mockReturnValueOnce([entry]).mockReturnValue([]),
        markOutboundDeliveryProcessing: vi.fn()
      },
      now: () => new Date(FIXED_NOW),
      pollIntervalMs: 60_000
    });

    await new Promise<void>((resolve) => {
      const stop = dispatcher.start();
      setTimeout(() => {
        stop();
        resolve();
      }, 50);
    });

    expect(sendSingleUserMessage).toHaveBeenCalledTimes(1);
    expect(recordAttempt).toHaveBeenCalledWith(expect.objectContaining({ state: "failed" }));
  });

  it("stop() prevents further polling", async () => {
    const listPending = vi.fn().mockReturnValue([]);

    const dispatcher = createOutboundDispatcher({
      transport: { sendSingleUserMessage: vi.fn() },
      ledger: { recordOutboundDeliveryAttempt: vi.fn() },
      dispatchLedger: {
        listPendingOutboundDeliveries: listPending,
        markOutboundDeliveryProcessing: vi.fn()
      },
      now: () => new Date(FIXED_NOW),
      pollIntervalMs: 10 // very short, to verify stop prevents additional polls
    });

    const stop = dispatcher.start();

    // Allow one poll cycle
    await new Promise((resolve) => setTimeout(resolve, 30));
    const countBeforeStop = listPending.mock.calls.length;
    stop();

    // Wait more: further polls should NOT happen
    await new Promise((resolve) => setTimeout(resolve, 50));
    const countAfterStop = listPending.mock.calls.length;

    expect(countBeforeStop).toBeGreaterThanOrEqual(1);
    // At most 1 extra call may have been in-flight when stop() was called
    expect(countAfterStop).toBeLessThanOrEqual(countBeforeStop + 1);
  });
});
