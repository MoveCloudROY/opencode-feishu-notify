import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFeishuLongConnectionRuntime } from "../runtime/long-connection/feishu-runtime.js";

const config = {
  BRIDGE_FEISHU_APP_ID: "cli_app_id",
  BRIDGE_FEISHU_APP_SECRET: "cli_app_secret"
} as const;

class MockWebSocket {
  public static instances: MockWebSocket[] = [];
  public onopen: (() => void) | null = null;
  public onmessage: ((event: { data?: unknown }) => void) | null = null;
  public onclose: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public readonly close = vi.fn(() => {});

  public constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  public emitOpen(): void {
    this.onopen?.();
  }

  public emitMessage(data: unknown): void {
    this.onmessage?.({ data });
  }

  public emitClose(): void {
    this.onclose?.();
  }

  public emitError(): void {
    this.onerror?.();
  }
}

describe("createFeishuLongConnectionRuntime", () => {
  const originalWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;

  beforeEach(() => {
    MockWebSocket.instances = [];
    (globalThis as { WebSocket?: unknown }).WebSocket = MockWebSocket;
  });

  afterEach(() => {
    (globalThis as { WebSocket?: unknown }).WebSocket = originalWebSocket;
    vi.useRealTimers();
  });

  it("maps websocket messages to inbound envelopes and calls the handler", async () => {
    const runtime = createFeishuLongConnectionRuntime(config);
    let capturedEnvelope: unknown;
    const handler = vi.fn(async (envelope: unknown) => {
      capturedEnvelope = envelope;
    });
    runtime.setInboundHandler(handler);

    const startPromise = runtime.start();
    MockWebSocket.instances[0]?.emitOpen();
    await startPromise;
    expect(MockWebSocket.instances).toHaveLength(1);

    MockWebSocket.instances[0]?.emitMessage(
      JSON.stringify({
        header: { event_id: "evt_1" },
        event: { message: { message_id: "om_1" } }
      })
    );
    await Promise.resolve();

    expect(handler).toHaveBeenCalledTimes(1);
    const envelope = capturedEnvelope as { ack: () => Promise<void> | void };
    await Promise.resolve(envelope.ack());
    expect(capturedEnvelope).toMatchObject({
      ingressId: "evt_1",
      signature: "feishu-long-connection",
      payload: {
        header: { event_id: "evt_1" },
        event: { message: { message_id: "om_1" } }
      }
    });
  });

  it("closes connection on stop and prevents reconnect scheduling", async () => {
    vi.useFakeTimers();
    const runtime = createFeishuLongConnectionRuntime(config);

    const startPromise = runtime.start();
    MockWebSocket.instances[0]?.emitOpen();
    await startPromise;
    const socket = MockWebSocket.instances[0]!;

    await runtime.stop();
    expect(socket.close).toHaveBeenCalledTimes(1);

    socket.emitClose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(MockWebSocket.instances).toHaveLength(1);
  });

  it("retries disconnected connection every 5s up to 5 attempts", async () => {
    vi.useFakeTimers();
    const runtime = createFeishuLongConnectionRuntime(config);

    const startPromise = runtime.start();
    MockWebSocket.instances[0]?.emitOpen();
    await startPromise;
    expect(MockWebSocket.instances).toHaveLength(1);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      MockWebSocket.instances.at(-1)?.emitClose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(MockWebSocket.instances).toHaveLength(attempt + 1);
    }

    MockWebSocket.instances.at(-1)?.emitClose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(MockWebSocket.instances).toHaveLength(6);

    await runtime.stop();
  });

  it("start() resolves only after onopen fires, not immediately on connect", async () => {
    const runtime = createFeishuLongConnectionRuntime(config);

    let resolved = false;
    const startPromise = runtime.start().then(() => {
      resolved = true;
    });

    // Socket created but onopen not yet fired — start() must still be pending
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(resolved).toBe(false);

    // Emit onopen — start() should now resolve
    MockWebSocket.instances[0]?.emitOpen();
    await startPromise;
    expect(resolved).toBe(true);

    await runtime.stop();
  });
});
