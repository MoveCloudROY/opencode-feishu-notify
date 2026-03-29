import { describe, expect, it, vi } from "vitest";

import type { BridgeLogger } from "../logger.js";
import { createPluginIngressHandler, computePluginIngressSignature } from "../server/plugin-ingress/index.js";

const makeLogger = (): { logger: BridgeLogger; calls: Array<{ level: string; obj: Record<string, unknown> }> } => {
  const calls: Array<{ level: string; obj: Record<string, unknown> }> = [];
  const makeLoggerWithBindings = (bindings: Record<string, unknown>): BridgeLogger => {
    const makeLevel = (level: string) => (obj: Record<string, unknown> | string, msg?: string) => {
      const record = typeof obj === "string" ? { ...bindings, msg: obj } : { ...bindings, ...obj, msg };
      calls.push({ level, obj: record });
    };
    const logger: BridgeLogger = {
      level: "debug",
      info: makeLevel("info"),
      warn: makeLevel("warn"),
      debug: makeLevel("debug"),
      error: makeLevel("error"),
      child: (childBindings: Record<string, unknown>) => makeLoggerWithBindings({ ...bindings, ...childBindings })
    };
    return logger;
  };
  return { logger: makeLoggerWithBindings({}), calls };
};

describe("heartbeat operation", () => {
  const baseConfig = {
    BRIDGE_PLUGIN_SHARED_SECRET: "shared-secret-shared-secret",
    BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
  } as const;

  const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
  const timestamp = String(Math.floor(nowMs / 1000));

  it("accepts a valid heartbeat request and returns 202 with accepted: true", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs });

    const body = JSON.stringify({
      requestId: "hb-req-1",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "session-1",
        uptimeSeconds: 3600
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    const response = await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    expect(response.status).toBe(202);
    const jsonResponse = await response.json();
    expect(jsonResponse).toEqual({ requestId: "hb-req-1", accepted: true });
  });

  it("logs heartbeat at debug level with correct fields", async () => {
    const { logger, calls } = makeLogger();
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });

    const body = JSON.stringify({
      requestId: "hb-req-log",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "session-log-1",
        uptimeSeconds: 7200
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    const heartbeatDebugLog = calls.find((c) => c.level === "debug" && c.obj["event"] === "plugin_heartbeat");
    expect(heartbeatDebugLog).toBeDefined();
    expect(heartbeatDebugLog?.obj).toMatchObject({
      event: "plugin_heartbeat",
      sessionId: "session-log-1",
      uptimeSeconds: 7200
    });
  });
});

describe("session_event operation", () => {
  const baseConfig = {
    BRIDGE_PLUGIN_SHARED_SECRET: "shared-secret-shared-secret",
    BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
  } as const;

  const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
  const timestamp = String(Math.floor(nowMs / 1000));

  it("accepts a valid session_event request and returns 202 with accepted: true", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs });

    const body = JSON.stringify({
      requestId: "se-req-1",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-1",
        eventType: "session.idle",
        mappedType: "task.completed",
        payload: { detail: "task finished" }
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    const response = await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    expect(response.status).toBe(202);
    const jsonResponse = await response.json();
    expect(jsonResponse).toEqual({ requestId: "se-req-1", accepted: true });
  });

  it("logs session_event at info level with correct fields", async () => {
    const { logger, calls } = makeLogger();
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });

    const body = JSON.stringify({
      requestId: "se-req-log",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-log",
        eventType: "session.error",
        mappedType: "task.interrupted",
        payload: { error: "timeout" }
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    const sessionEventInfoLog = calls.find((c) => c.level === "info" && c.obj["event"] === "plugin_session_event");
    expect(sessionEventInfoLog).toBeDefined();
    expect(sessionEventInfoLog?.obj).toMatchObject({
      event: "plugin_session_event",
      sessionId: "session-se-log",
      eventType: "session.error",
      mappedType: "task.interrupted"
    });
  });

  it("accepts session_event without mappedType", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs });

    const body = JSON.stringify({
      requestId: "se-req-no-mapped",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-2",
        eventType: "session.created"
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    const response = await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    expect(response.status).toBe(202);
    const jsonResponse = await response.json();
    expect(jsonResponse).toEqual({ requestId: "se-req-no-mapped", accepted: true });
  });

});

describe("session_event log level behavior", () => {
  const baseConfig = {
    BRIDGE_PLUGIN_SHARED_SECRET: "shared-secret-shared-secret",
    BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
  } as const;

  const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
  const timestamp = String(Math.floor(nowMs / 1000));

  it("logs session.created (no mappedType) at debug level, not info", async () => {
    const { logger, calls } = makeLogger();
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });

    const body = JSON.stringify({
      requestId: "se-req-created",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-created",
        eventType: "session.created"
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    const infoLog = calls.find((c) => c.level === "info" && c.obj["event"] === "plugin_session_event");
    expect(infoLog).toBeUndefined();

    const debugLog = calls.find((c) => c.level === "debug" && c.obj["event"] === "plugin_session_event");
    expect(debugLog).toBeDefined();
    expect(debugLog?.obj).toMatchObject({
      event: "plugin_session_event",
      sessionId: "session-se-created",
      eventType: "session.created"
    });
  });

  it("logs question.asked at info level", async () => {
    const { logger, calls } = makeLogger();
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });

    const body = JSON.stringify({
      requestId: "se-req-question",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-question",
        eventType: "question.asked"
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    const infoLog = calls.find((c) => c.level === "info" && c.obj["event"] === "plugin_session_event");
    expect(infoLog).toBeDefined();
    expect(infoLog?.obj).toMatchObject({
      event: "plugin_session_event",
      sessionId: "session-se-question",
      eventType: "question.asked"
    });
  });

  it("logs permission.asked at info level", async () => {
    const { logger, calls } = makeLogger();
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });

    const body = JSON.stringify({
      requestId: "se-req-permission",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-se-permission",
        eventType: "permission.asked"
      }
    });

    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );

    const infoLog = calls.find((c) => c.level === "info" && c.obj["event"] === "plugin_session_event");
    expect(infoLog).toBeDefined();
    expect(infoLog?.obj).toMatchObject({
      event: "plugin_session_event",
      sessionId: "session-se-permission",
      eventType: "permission.asked"
    });
  });
});
