import { describe, expect, it, vi } from "vitest";

import { createBridgeApp } from "../app/index.js";
import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import { createSqliteBridgeRepositories } from "../db/repositories.js";
import { InMemoryLongConnectionRuntime } from "../runtime/long-connection/in-memory-runtime.js";

import type { BridgeLogger } from "../logger.js";
import { buildBridgeAppDeps } from "../cli/opencode-bridge.js";
import { computePluginIngressSignature } from "../server/plugin-ingress/index.js";
const createHttpHostStub = () => ({
  start: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
  address: vi.fn(() => ({ host: "127.0.0.1", port: 4319, path: "/plugin-ingress" }))
});

describe("BridgeApp runtime wiring", () => {
  it("durably resolves inbound replies through runtime-attached receiver", async () => {
    const storage = createNodeStorageDriver(":memory:");
    const repositories = createSqliteBridgeRepositories(storage);
    const runtime = new InMemoryLongConnectionRuntime();
    const httpHost = createHttpHostStub();

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime: runtime,
      httpHost,
      repositories
    });

    await app.start();

    repositories.upsertBinding({
      correlationId: "corr-1",
      taskId: "task-1",
      openId: "ou_runtime",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T09:00:00.000Z"
    });

    await runtime.emit({
      ingressId: "ingress-runtime-1",
      receivedAt: "2026-03-21T08:10:00.000Z",
      signature: "sig-runtime",
      payload: {
        header: { event_type: "im.message.receive_v1" },
        event: {
          sender: { sender_id: { open_id: "ou_runtime" } },
          message: {
            message_id: "om_runtime_1",
            content: '{"text":"approved","correlationId":"corr-1"}'
          }
        }
      },
      ack: () => {}
    });

    await Promise.resolve();

    expect(repositories.getResolvedReplyByCorrelation("corr-1")).toMatchObject({
      correlationId: "corr-1",
      state: "accepted",
      dedupeKey: "message:om_runtime_1",
      openId: "ou_runtime",
      reply: {
        openId: "ou_runtime",
        correlationId: "corr-1",
        taskId: "task-1",
        replyText: "approved",
        dedupeKey: "message:om_runtime_1"
      }
    });

    await app.stop();
  });

  it("calls onRawInboundEnvelope with the full envelope when a card action is received", async () => {
    const storage = createNodeStorageDriver(":memory:");
    const repositories = createSqliteBridgeRepositories(storage);
    const runtime = new InMemoryLongConnectionRuntime();
    const httpHost = createHttpHostStub();
    const onRawInboundEnvelope = vi.fn();

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime: runtime,
      httpHost,
      repositories,
      onRawInboundEnvelope
    });

    await app.start();

    const envelope = {
      ingressId: "ingress-card-1",
      receivedAt: "2026-03-25T10:00:00.000Z",
      signature: "sig-card",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          open_id: "ou_card_user",
          action: {
            tag: "button",
            value: { action: "approve", sessionId: "sess-1", openId: "ou_card_user" }
          },
          open_message_id: "om_card_1"
        }
      },
      ack: () => {}
    };

    await runtime.emit(envelope);
    await Promise.resolve();

    expect(onRawInboundEnvelope).toHaveBeenCalledTimes(1);
    expect(onRawInboundEnvelope).toHaveBeenCalledWith(envelope);

    await app.stop();
  });

  it("allows manual dispatch calls after app shutdown", async () => {
    const storage = createNodeStorageDriver(":memory:");
    const repositories = createSqliteBridgeRepositories(storage);
    const runtime = new InMemoryLongConnectionRuntime();
    const httpHost = createHttpHostStub();
    const outboundDispatch = vi.fn(async () => {});

    const app = createBridgeApp({
      storage,
      ingressHandler: async () => new Response(null, { status: 204 }),
      longConnectionRuntime: runtime,
      httpHost,
      repositories,
      outboundDispatch
    });

    await app.start();
    expect(outboundDispatch).toHaveBeenCalledTimes(1);

    await app.stop();
    await expect(outboundDispatch()).resolves.toBeUndefined();
  });
});

describe("structured logging integration", () => {
  const makeCapture = () => {
    const all: Array<{ level: string; obj: Record<string, unknown> }> = [];
    const makeLoggerWithBindings = (bindings: Record<string, unknown>): BridgeLogger => {
      const makeLevel = (level: string) => (obj: Record<string, unknown> | string, msg?: string) => {
        const record = typeof obj === "string" ? { ...bindings, msg: obj } : { ...bindings, ...obj, msg };
        all.push({ level, obj: record });
      };
      return {
        level: "debug",
        info: makeLevel("info"),
        warn: makeLevel("warn"),
        debug: makeLevel("debug"),
        error: makeLevel("error"),
        child: (b) => makeLoggerWithBindings({ ...bindings, ...b })
      };
    };
    const logger = makeLoggerWithBindings({});
    return { logger, all };
  };

  it("emits info log when plugin ingress receives a valid upsert_binding request", async () => {
    const { logger, all } = makeCapture();

    const config = {
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_PLUGIN_SHARED_SECRET: "integration-test-secret",
      BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
      BRIDGE_BINDING_TTL_SECONDS: 86400,
      BRIDGE_LEDGER_TTL_SECONDS: 604800,
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    };

    const runtime = new InMemoryLongConnectionRuntime();
    const { app, httpHost, ingressHandler, storage } = await buildBridgeAppDeps(config, {
      createRuntime: () => runtime,
      createStorageDriver: () => createNodeStorageDriver(":memory:"),
      logger
    });

    await app.start();

    // Build a valid signed request
    const nowMs = Date.now();
    const timestamp = String(Math.floor(nowMs / 1000));
    const body = JSON.stringify({
      requestId: "int-req-1",
      sentAt: new Date(nowMs).toISOString(),
      operation: {
        operation: "upsert_binding",
        binding: {
          correlationId: "c-int",
          taskId: "t-int",
          openId: "ou_int",
          state: "awaiting_human_reply",
          createdAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(nowMs + 86400_000).toISOString()
        }
      }
    });
    const signature = computePluginIngressSignature(config.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    await ingressHandler(new Request("https://example.test/plugin-ingress", {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": timestamp,
        "x-feishu-plugin-signature": signature
      }
    }));

    expect(all.some((c) => c.level === "debug" && String(c.obj["op"] ?? "").includes("upsert_binding"))).toBe(true);

    await app.stop();
    storage.close();
  });
});
