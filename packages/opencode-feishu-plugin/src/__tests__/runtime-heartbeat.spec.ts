import { describe, expect, it, vi } from "vitest";

import { computeBridgeIngressSignature } from "../sdk/bridge-publisher.js";
import { createHeartbeat } from "../runtime/heartbeat.js";

describe("runtime heartbeat", () => {
  it("isRunning toggles across start and stop", () => {
    const setIntervalImpl = vi.fn<
      (fn: () => void, ms: number) => ReturnType<typeof setInterval>
    >(() => 1 as unknown as ReturnType<typeof setInterval>);
    const clearIntervalImpl = vi.fn();

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "shared-secret",
      getSessionId: () => "session-1",
      setIntervalImpl,
      clearIntervalImpl,
      fetchImpl: vi.fn()
    });

    expect(heartbeat.isRunning()).toBe(false);
    heartbeat.start();
    expect(heartbeat.isRunning()).toBe(true);
    heartbeat.stop();
    expect(heartbeat.isRunning()).toBe(false);
  });

  it("does not send heartbeat immediately when sessionId is unavailable", async () => {
    let intervalCallback: (() => void) | undefined;
    const fetchImpl = vi.fn();

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "shared-secret",
      getSessionId: () => null,
      setIntervalImpl: vi.fn((fn) => {
        intervalCallback = fn;
        return 1 as unknown as ReturnType<typeof setInterval>;
      }),
      clearIntervalImpl: vi.fn(),
      fetchImpl
    });

    heartbeat.start();
    expect(fetchImpl).not.toHaveBeenCalled();

    intervalCallback?.();
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends signed heartbeat payload when interval fires and sessionId exists", async () => {
    let intervalCallback: (() => void) | undefined;
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    const now = vi
      .fn<() => Date>()
      .mockReturnValueOnce(new Date("2026-03-21T08:00:00.000Z"))
      .mockReturnValueOnce(new Date("2026-03-21T08:00:05.000Z"));

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "shared-secret",
      getSessionId: () => "session-xyz",
      now,
      setIntervalImpl: vi.fn((fn) => {
        intervalCallback = fn;
        return 77 as unknown as ReturnType<typeof setInterval>;
      }),
      clearIntervalImpl: vi.fn(),
      fetchImpl
    });

    heartbeat.start();
    intervalCallback?.();
    await Promise.resolve();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:4319/plugin-ingress");

    const body = String(init.body);
    const parsedBody = JSON.parse(body) as {
      operation: { operation: string; sessionId: string; uptimeSeconds: number };
    };
    expect(parsedBody.operation.operation).toBe("heartbeat");
    expect(parsedBody.operation.sessionId).toBe("session-xyz");
    expect(parsedBody.operation.uptimeSeconds).toBeGreaterThanOrEqual(0);

    const headers = (init.headers ?? {}) as Record<string, string>;
    const timestamp = headers["x-feishu-plugin-timestamp"];
    const signature = headers["x-feishu-plugin-signature"];
    expect(signature).toMatch(/^sha256=.+/);
    expect(signature).toBe(
      computeBridgeIngressSignature("shared-secret", String(timestamp), body)
    );
  });

  it("stop clears interval and swallow fetch failures by logging", async () => {
    let intervalCallback: (() => void) | undefined;
    const clearIntervalImpl = vi.fn();
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    };

    const heartbeat = createHeartbeat({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "shared-secret",
      getSessionId: () => "session-log",
      setIntervalImpl: vi.fn((fn) => {
        intervalCallback = fn;
        return 88 as unknown as ReturnType<typeof setInterval>;
      }),
      clearIntervalImpl,
      fetchImpl,
      logger
    });

    heartbeat.start();
    expect(() => intervalCallback?.()).not.toThrow();
    await Promise.resolve();
    expect(logger.error).toHaveBeenCalledTimes(1);

    heartbeat.stop();
    expect(clearIntervalImpl).toHaveBeenCalledTimes(1);
  });
});
