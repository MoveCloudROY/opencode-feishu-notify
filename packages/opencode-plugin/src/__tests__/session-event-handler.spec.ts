import { describe, expect, it, vi } from "vitest";

import {
  createSessionEventHandler,
  mapOpenCodeEventToSessionEventPayload
} from "../runtime/session-event-handler.js";

describe("session event handler", () => {
  const bridgeIngressUrl = "https://bridge.local/plugin-ingress";
  const bridgeSharedSecret = "shared-secret-shared-secret";
  const now = new Date("2026-03-27T12:00:00.000Z");

  it("maps session.idle to task.completed payload", () => {
    const operation = mapOpenCodeEventToSessionEventPayload("session.idle", "session-1", {
      reason: "inactivity"
    });

    expect(operation).toEqual({
      operation: "session_event",
      sessionId: "session-1",
      eventType: "session.idle",
      mappedType: "task.completed",
      payload: { reason: "inactivity" }
    });
  });

  it("session.idle sends session_event then record_outbound_delivery", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-idle-123",
      defaultOpenId: "ou_123",
      fetchImpl,
      now: () => now
    });

    await handler.handleEvent({
      type: "session.idle",
      properties: { reason: "inactivity" }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const [, firstInit] = fetchImpl.mock.calls[0]!;
    const firstBody = JSON.parse((firstInit as RequestInit).body as string) as {
      operation: { operation: string; mappedType?: string };
    };
    expect(firstBody.operation.operation).toBe("session_event");
    expect(firstBody.operation.mappedType).toBe("task.completed");

    const [, secondInit] = fetchImpl.mock.calls[1]!;
    const secondBody = JSON.parse((secondInit as RequestInit).body as string) as {
      operation: {
        operation: string;
        outboundDelivery: { eventType: string };
      };
    };
    expect(secondBody.operation.operation).toBe("record_outbound_delivery");
    expect(secondBody.operation.outboundDelivery.eventType).toBe("task.completed");
  });

  it("session.error sends session_event mapped to task.interrupted", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-error-456",
      defaultOpenId: "ou_456",
      fetchImpl,
      now: () => now
    });

    await handler.handleEvent({
      type: "session.error",
      properties: { error: "connection_lost" }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [, firstInit] = fetchImpl.mock.calls[0]!;
    const firstBody = JSON.parse((firstInit as RequestInit).body as string) as {
      operation: { operation: string; mappedType?: string };
    };

    expect(firstBody.operation.operation).toBe("session_event");
    expect(firstBody.operation.mappedType).toBe("task.interrupted");
  });

  it("session.created sends informational session_event without mappedType", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-created-789",
      defaultOpenId: "ou_789",
      fetchImpl,
      now: () => now
    });

    await handler.handleEvent({
      type: "session.created",
      properties: { source: "plugin" }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [, init] = fetchImpl.mock.calls[0]!;
    const body = JSON.parse((init as RequestInit).body as string) as {
      operation: { operation: string; mappedType?: string };
    };

    expect(body.operation.operation).toBe("session_event");
    expect(body.operation.mappedType).toBeUndefined();
  });

  it("skips unknown events and emits debug log", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const debug = vi.fn();
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-unknown-001",
      defaultOpenId: "ou_000",
      fetchImpl,
      now: () => now,
      logger: {
        debug,
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });

    await handler.handleEvent({ type: "session.custom" });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledTimes(1);
  });

  it("skips when getSessionId returns null and logs warning", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const warn = vi.fn();
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => null,
      defaultOpenId: "ou_123",
      fetchImpl,
      now: () => now,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn,
        error: vi.fn()
      }
    });

    await handler.handleEvent({
      type: "session.idle",
      properties: { reason: "inactivity" }
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("catches fetch errors and logs without throwing", async () => {
    const error = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-fetch-error",
      defaultOpenId: "ou_123",
      fetchImpl,
      now: () => now,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error
      }
    });

    await expect(
      handler.handleEvent({
        type: "session.idle",
        properties: { reason: "inactivity" }
      })
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("question.asked sends session_event then record_outbound_delivery", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-q-123",
      defaultOpenId: "ou_123",
      fetchImpl,
      now: () => now
    });

    await handler.handleEvent({
      type: "question.asked",
      properties: { id: "q_123", sessionID: "session-q-123", questions: [] }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [, firstInit] = fetchImpl.mock.calls[0]!;
    const firstBody = JSON.parse((firstInit as RequestInit).body as string) as {
      operation: { operation: string; eventType: string; mappedType?: string };
    };
    expect(firstBody.operation.operation).toBe("session_event");
    expect(firstBody.operation.eventType).toBe("question.asked");
    expect(firstBody.operation.mappedType).toBeUndefined();

    const [, secondInit] = fetchImpl.mock.calls[1]!;
    const secondBody = JSON.parse((secondInit as RequestInit).body as string) as {
      operation: { operation: string; outboundDelivery: { eventType: string } };
    };
    expect(secondBody.operation.operation).toBe("record_outbound_delivery");
    expect(secondBody.operation.outboundDelivery.eventType).toBe("question.asked");
  });

  it("permission.asked sends session_event then record_outbound_delivery", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const handler = createSessionEventHandler({
      bridgeIngressUrl,
      bridgeSharedSecret,
      getSessionId: () => "session-p-456",
      defaultOpenId: "ou_456",
      fetchImpl,
      now: () => now
    });

    await handler.handleEvent({
      type: "permission.asked",
      properties: { id: "p_456", sessionID: "session-p-456", permission: "fs:read" }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [, firstInit] = fetchImpl.mock.calls[0]!;
    const firstBody = JSON.parse((firstInit as RequestInit).body as string) as {
      operation: { operation: string; eventType: string; mappedType?: string };
    };
    expect(firstBody.operation.operation).toBe("session_event");
    expect(firstBody.operation.eventType).toBe("permission.asked");
    expect(firstBody.operation.mappedType).toBeUndefined();

    const [, secondInit] = fetchImpl.mock.calls[1]!;
    const secondBody = JSON.parse((secondInit as RequestInit).body as string) as {
      operation: { operation: string; outboundDelivery: { eventType: string } };
    };
    expect(secondBody.operation.operation).toBe("record_outbound_delivery");
    expect(secondBody.operation.outboundDelivery.eventType).toBe("permission.asked");
  });
});
