import { describe, expect, it, vi } from "vitest";

import { createBridgeApp } from "../app/index.js";
import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import { createSqliteBridgeRepositories } from "../db/repositories.js";
import { InMemoryLongConnectionRuntime } from "../runtime/long-connection/in-memory-runtime.js";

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
