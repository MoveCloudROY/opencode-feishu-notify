import { describe, expect, it, vi } from "vitest";

import type { InboundEventLedgerEntry } from "../db/contracts.js";
import {
  InMemoryLongConnectionRuntime,
  attachLongConnectionReceiver,
  createLongConnectionReceiver
} from "../runtime/long-connection/index.js";
import type { NormalizedInboundReply } from "../services/inbound/index.js";

describe("createLongConnectionReceiver", () => {
  it("ACKs quickly, persists a text event, and defers async handoff", async () => {
    const persisted: InboundEventLedgerEntry[] = [];
    const handoffs: NormalizedInboundReply[] = [];
    const scheduled: Array<() => void | Promise<void>> = [];
    let nowMs = Date.parse("2026-03-21T08:00:00.000Z");
    const ack = vi.fn(async () => {
      nowMs += 5;
    });

    const receiver = createLongConnectionReceiver({
      persistInboundEvent: (entry) => {
        persisted.push(entry);
        return true;
      },
      enqueueNormalizedReply: (payload) => {
        handoffs.push(payload);
      },
      scheduleAsync: (task) => {
        scheduled.push(task);
      },
      now: () => nowMs,
      expiresAt: () => "2026-03-21T08:30:00.000Z"
    });

    const outcome = await receiver.handleEnvelope({
      ingressId: "ingress-1",
      receivedAt: "2026-03-21T08:00:00.000Z",
      signature: "sig-1",
      payload: {
        schema: "2.0",
        header: { event_type: "im.message.receive_v1" },
        event: {
          sender: {
            sender_id: {
              open_id: "ou_123"
            }
          },
          message: {
            message_id: "om_message_1",
            content: '{"text":"approved"}'
          }
        }
      },
      ack
    });

    expect(outcome).toMatchObject({
      status: "accepted",
      dedupeKey: "message:om_message_1",
      ackWithinDeadline: true
    });
    expect(outcome.ackLatencyMs).toBeLessThanOrEqual(3000);
    expect(ack).toHaveBeenCalledTimes(1);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      ingressId: "ingress-1",
      dedupeKey: "message:om_message_1",
      eventType: "im.message.receive_v1",
      openId: "ou_123",
      messageId: "om_message_1"
    });

    expect(handoffs).toHaveLength(0);
    expect(scheduled).toHaveLength(1);
    await scheduled[0]?.();
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:om_message_1",
      openId: "ou_123",
      replyText: "approved"
    });
  });

  it("ACKs duplicates but avoids duplicate async handoff", async () => {
    const seenKeys = new Set<string>();
    const handoffs: NormalizedInboundReply[] = [];
    const receiver = createLongConnectionReceiver({
      persistInboundEvent: (entry) => {
        const inserted = !seenKeys.has(entry.dedupeKey);
        if (inserted) {
          seenKeys.add(entry.dedupeKey);
        }

        return inserted;
      },
      enqueueNormalizedReply: (payload) => {
        handoffs.push(payload);
      },
      scheduleAsync: (task) => {
        void task();
      },
      now: () => Date.parse("2026-03-21T08:00:01.000Z"),
      expiresAt: () => "2026-03-21T08:30:00.000Z"
    });

    const duplicatePayload = {
      header: { event_type: "card.action.trigger" },
      event: {
        open_id: "ou_456",
        action: {
          tag: "approve",
          value: { text: "Ship it" }
        },
        context: {
          open_message_id: "om_message_card_1"
        }
      }
    };

    const ackOne = vi.fn();
    const first = await receiver.handleEnvelope({
      ingressId: "ingress-1",
      receivedAt: "2026-03-21T08:00:01.000Z",
      signature: "sig-1",
      payload: duplicatePayload,
      ack: ackOne
    });

    const ackTwo = vi.fn();
    const second = await receiver.handleEnvelope({
      ingressId: "ingress-2",
      receivedAt: "2026-03-21T08:00:02.000Z",
      signature: "sig-2",
      payload: duplicatePayload,
      ack: ackTwo
    });

    expect(first.status).toBe("accepted");
    expect(second).toMatchObject({
      status: "duplicate",
      dedupeKey: "message:om_message_card_1"
    });
    expect(ackOne).toHaveBeenCalledTimes(1);
    expect(ackTwo).toHaveBeenCalledTimes(1);
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({
      sourceEventType: "card.action.trigger",
      openId: "ou_456",
      actionTag: "approve",
      replyText: "Ship it"
    });
  });

  it("contains malformed payloads safely and ACKs them", async () => {
    const persistInboundEvent = vi.fn();
    const enqueueNormalizedReply = vi.fn();
    const ack = vi.fn();

    const receiver = createLongConnectionReceiver({
      persistInboundEvent,
      enqueueNormalizedReply,
      now: () => Date.parse("2026-03-21T08:00:00.000Z")
    });

    const outcome = await receiver.handleEnvelope({
      ingressId: "ingress-malformed",
      receivedAt: "2026-03-21T08:00:00.000Z",
      signature: "sig-malformed",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          open_id: "ou_123",
          action: { value: { ignored: true } }
        }
      },
      ack
    });

    expect(outcome).toMatchObject({
      status: "malformed",
      reason: "missing_action_tag",
      ackWithinDeadline: true
    });
    expect(ack).toHaveBeenCalledTimes(1);
    expect(persistInboundEvent).not.toHaveBeenCalled();
    expect(enqueueNormalizedReply).not.toHaveBeenCalled();
  });

  it("binds receiver through in-memory runtime abstraction", async () => {
    const receiver = createLongConnectionReceiver({
      persistInboundEvent: () => true,
      enqueueNormalizedReply: () => {},
      now: () => Date.parse("2026-03-21T08:00:00.000Z"),
      expiresAt: () => "2026-03-21T08:30:00.000Z"
    });

    const runtime = attachLongConnectionReceiver(new InMemoryLongConnectionRuntime(), async (envelope) => {
      await receiver.handleEnvelope(envelope);
    });

    await runtime.start();
    const ack = vi.fn();
    await (runtime as InMemoryLongConnectionRuntime).emit({
      ingressId: "ingress-runtime-1",
      receivedAt: "2026-03-21T08:00:00.000Z",
      signature: "sig-runtime",
      payload: {
        header: { event_type: "im.message.receive_v1" },
        event: {
          sender: { sender_id: { open_id: "ou_runtime" } },
          message: { message_id: "om_runtime_1", content: '{"text":"runtime"}' }
        }
      },
      ack
    });
    expect(ack).toHaveBeenCalledTimes(1);
    await runtime.stop();
  });
});
