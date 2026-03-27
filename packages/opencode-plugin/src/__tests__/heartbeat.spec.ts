import { afterEach, describe, expect, it, vi } from "vitest";

import { computeBridgeIngressSignature } from "../bridge-publisher.js";
import { createHeartbeat } from "../runtime/heartbeat.js";

describe("createHeartbeat", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("start() schedules heartbeat loop and marks running", () => {
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      () => 1 as unknown as ReturnType<typeof setInterval>
    );

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-1",
      setIntervalImpl
    });

    heartbeat.start();

    expect(setIntervalImpl).toHaveBeenCalledTimes(1);
    expect(setIntervalImpl).toHaveBeenCalledWith(expect.any(Function), 30_000);
    expect(heartbeat.isRunning()).toBe(true);
  });

  it("stop() clears interval and marks not running", () => {
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      () => 7 as unknown as ReturnType<typeof setInterval>
    );
    const clearIntervalImpl = vi.fn<(id: ReturnType<typeof setInterval>) => void>();
    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-1",
      setIntervalImpl,
      clearIntervalImpl
    });

    heartbeat.start();
    heartbeat.stop();

    expect(clearIntervalImpl).toHaveBeenCalledTimes(1);
    expect(clearIntervalImpl).toHaveBeenCalledWith(7);
    expect(heartbeat.isRunning()).toBe(false);
  });

  it("sends signed heartbeat POST with sessionId and uptimeSeconds", async () => {
    const nowDate = new Date("2026-03-27T12:00:05.000Z");
    const now = vi.fn<() => Date>()
      .mockReturnValueOnce(new Date("2026-03-27T12:00:00.000Z"))
      .mockReturnValue(nowDate);
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");

    let tick: (() => void) | undefined;
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      (fn) => {
        tick = fn;
        return 101 as unknown as ReturnType<typeof setInterval>;
      }
    );

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-abc123",
      now,
      fetchImpl,
      setIntervalImpl
    });

    heartbeat.start();
    tick?.();
    await Promise.resolve();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    const request = init as RequestInit;
    const rawBody = String(request.body);
    const timestamp = String(Math.floor(nowDate.getTime() / 1000));
    const expectedSignature = computeBridgeIngressSignature(
      "shared-secret-shared-secret",
      timestamp,
      rawBody
    );

    expect(url).toBe("http://bridge.local/plugin-ingress");
    expect(request.method).toBe("POST");
    expect(request.headers).toMatchObject({
      "content-type": "application/json",
      "x-feishu-plugin-timestamp": timestamp,
      "x-feishu-plugin-signature": expectedSignature
    });
    expect(JSON.parse(rawBody)).toEqual({
      requestId: "00000000-0000-4000-8000-000000000001",
      sentAt: "2026-03-27T12:00:05.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "ses-abc123",
        uptimeSeconds: 5
      }
    });
  });

  it("skips heartbeat send when session id is null", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    let tick: (() => void) | undefined;
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      (fn) => {
        tick = fn;
        return 2 as unknown as ReturnType<typeof setInterval>;
      }
    );
    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => null,
      fetchImpl,
      setIntervalImpl
    });

    heartbeat.start();
    tick?.();
    await Promise.resolve();

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("catches fetch errors, logs, and does not throw", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    };
    let tick: (() => void) | undefined;
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      (fn) => {
        tick = fn;
        return 3 as unknown as ReturnType<typeof setInterval>;
      }
    );
    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-1",
      fetchImpl,
      setIntervalImpl,
      logger
    });

    heartbeat.start();
    expect(() => tick?.()).not.toThrow();
    await Promise.resolve();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith("Failed to send plugin heartbeat", {
      error: expect.any(Error),
      sessionId: "ses-1"
    });
  });

  it("computes uptimeSeconds from startedAt using now()", async () => {
    const now = vi
      .fn<() => Date>()
      .mockReturnValueOnce(new Date("2026-03-27T12:00:00.000Z"))
      .mockReturnValueOnce(new Date("2026-03-27T12:00:42.900Z"));
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    let tick: (() => void) | undefined;
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      (fn) => {
        tick = fn;
        return 4 as unknown as ReturnType<typeof setInterval>;
      }
    );
    vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000002");

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-uptime",
      now,
      fetchImpl,
      setIntervalImpl
    });

    heartbeat.start();
    tick?.();
    await Promise.resolve();

    const [, init] = fetchImpl.mock.calls[0]!;
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.operation.uptimeSeconds).toBe(42);
  });

  it("stop() is idempotent and safe to call twice", () => {
    const setIntervalImpl = vi.fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>(
      () => 9 as unknown as ReturnType<typeof setInterval>
    );
    const clearIntervalImpl = vi.fn<(id: ReturnType<typeof setInterval>) => void>();
    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      getSessionId: () => "ses-1",
      setIntervalImpl,
      clearIntervalImpl
    });

    heartbeat.start();
    heartbeat.stop();
    heartbeat.stop();

    expect(clearIntervalImpl).toHaveBeenCalledTimes(1);
    expect(heartbeat.isRunning()).toBe(false);
  });
});
