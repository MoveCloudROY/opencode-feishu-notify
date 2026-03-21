import { afterEach, describe, expect, it, vi } from "vitest";

import type { V1DomainEvent } from "@feishu-opencode/shared";

import { createBridgeApp } from "../../packages/feishu-bridge/src/app/index.js";
import { createNodeStorageDriver } from "../../packages/feishu-bridge/src/db/adapters/node-adapter.js";
import type { StorageDriver } from "../../packages/feishu-bridge/src/db/driver-port.js";
import { createSqliteBridgeRepositories } from "../../packages/feishu-bridge/src/db/repositories.js";
import { InMemoryLongConnectionRuntime } from "../../packages/feishu-bridge/src/runtime/long-connection/in-memory-runtime.js";
import { createNodeHttpHost } from "../../packages/feishu-bridge/src/server/http-host.js";
import { createPluginIngressHandler } from "../../packages/feishu-bridge/src/server/plugin-ingress/handler.js";
import { createBridgeReplyResolutionRuntime } from "../../packages/feishu-bridge/src/services/reply-resolution/runtime-seams.js";
import {
  computeBridgeIngressSignature,
  createBridgePublisher,
  DEFAULT_BRIDGE_INGRESS_URL
} from "../../packages/opencode-plugin/src/bridge-publisher.js";

const config = {
  BRIDGE_PLUGIN_SHARED_SECRET: "test-secret-for-e2e",
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
  BRIDGE_SQLITE_PATH: ":memory:",
  BRIDGE_BINDING_TTL_SECONDS: 86400,
  BRIDGE_LEDGER_TTL_SECONDS: 604800
} as const;

const createBridgeHarness = (storage: StorageDriver = createNodeStorageDriver(":memory:")) => {
  const repositories = createSqliteBridgeRepositories(storage);
  const replyResolution = createBridgeReplyResolutionRuntime({ repositories });
  const ingressHandler = createPluginIngressHandler({
    config,
    repositories,
    replyResolution
  });
  const httpHost = createNodeHttpHost({ handler: ingressHandler, config: { host: "127.0.0.1", port: 0 } });
  const app = createBridgeApp({
    storage,
    ingressHandler,
    longConnectionRuntime: new InMemoryLongConnectionRuntime(),
    httpHost,
    repositories: {
      listBindings: repositories.listBindings.bind(repositories),
      upsertBinding: repositories.upsertBinding.bind(repositories),
      listAwaitingPromptAnchors: repositories.listAwaitingPromptAnchors.bind(repositories),
      hasSeenDedupeKey: repositories.hasSeenDedupeKey.bind(repositories),
      markDedupeKeySeen: repositories.markDedupeKeySeen.bind(repositories),
      upsertResolvedReply: repositories.upsertResolvedReply.bind(repositories),
      getResolvedReplyByCorrelation: repositories.getResolvedReplyByCorrelation.bind(repositories),
      upsertRejection: repositories.upsertRejection.bind(repositories),
      getRejectionByCorrelation: repositories.getRejectionByCorrelation.bind(repositories),
      upsertInboundEvent: repositories.upsertInboundEvent.bind(repositories)
    }
  });

  return { app, repositories, httpHost };
};

const createPersistentInMemoryStorage = () => {
  const backingStorage = createNodeStorageDriver(":memory:");
  let closed = false;
  const storage: StorageDriver = {
    exec: (sql) => backingStorage.exec(sql),
    query: backingStorage.query.bind(backingStorage),
    transaction: backingStorage.transaction.bind(backingStorage),
    close: () => {}
  };

  return {
    storage,
    closeBackingStorage: () => {
      if (closed) {
        return;
      }
      closed = true;
      backingStorage.close();
    }
  };
};

const postSignedIngress = async (bridgeUrl: string, body: object) => {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify(body);
  const signature = computeBridgeIngressSignature(config.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, rawBody);

  return fetch(bridgeUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-feishu-plugin-timestamp": timestamp,
      "x-feishu-plugin-signature": signature
    },
    body: rawBody
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("bridge cli e2e flow", () => {
  it("routes signed plugin ingress request through BridgeApp", async () => {
    const { app, repositories, httpHost } = createBridgeHarness();
    await app.start();

    try {
      const address = httpHost.address();
      const bridgeUrl = `http://${address.host}:${address.port}${address.path}`;
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const correlationId = "corr-e2e-1";

      const upsertResponse = await postSignedIngress(bridgeUrl, {
        requestId: "req-e2e-upsert-1",
        sentAt: nowIso,
        operation: {
          operation: "upsert_binding",
          binding: {
            correlationId,
            taskId: "task-e2e-1",
            openId: "ou-e2e-1",
            state: "awaiting_human_reply",
            createdAt: nowIso,
            expiresAt
          }
        }
      });

      expect(upsertResponse.status).toBe(202);
      expect(repositories.listBindings("ou-e2e-1")).toHaveLength(1);

      repositories.upsertResolvedReply({
        correlationId,
        state: "accepted",
        dedupeKey: "message:e2e:1",
        openId: "ou-e2e-1",
        reply: {
          sourceEventType: "im.message.receive_v1",
          dedupeKey: "message:e2e:1",
          openId: "ou-e2e-1",
          taskId: "task-e2e-1",
          correlationId,
          receivedAt: new Date().toISOString(),
          messageId: "msg-e2e-1",
          body: { text: "approved" }
        }
      });

      const pollResponse = await postSignedIngress(bridgeUrl, {
        requestId: "req-e2e-poll-1",
        sentAt: new Date().toISOString(),
        operation: {
          operation: "poll_resolved_reply",
          openId: "ou-e2e-1",
          correlationId,
          nowIso: new Date().toISOString()
        }
      });

      expect(pollResponse.status).toBe(200);
      const pollPayload = (await pollResponse.json()) as {
        result: {
          status: string;
          reply?: { correlationId: string };
        };
      };
      expect(pollPayload.result.status).toBe("success");
      expect(pollPayload.result.reply?.correlationId).toBe(correlationId);
    } finally {
      await app.stop();
    }
  });

  it("persists reply resolution state across BridgeApp restart", async () => {
    const { storage, closeBackingStorage } = createPersistentInMemoryStorage();
    const app1Harness = createBridgeHarness(storage);
    await app1Harness.app.start();

    const correlationId = "corr-restart-e2e-1";
    const openId = "ou-restart-e2e-1";
    const taskId = "task-restart-e2e-1";
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    try {
      const address1 = app1Harness.httpHost.address();
      const bridgeUrl1 = `http://${address1.host}:${address1.port}${address1.path}`;

      const upsertResponse = await postSignedIngress(bridgeUrl1, {
        requestId: "req-restart-upsert-1",
        sentAt: nowIso,
        operation: {
          operation: "upsert_binding",
          binding: {
            correlationId,
            taskId,
            openId,
            state: "awaiting_human_reply",
            createdAt: nowIso,
            expiresAt
          }
        }
      });
      expect(upsertResponse.status).toBe(202);

      const publisher = createBridgePublisher({
        bridgeIngressUrl: bridgeUrl1,
        bridgeSharedSecret: config.BRIDGE_PLUGIN_SHARED_SECRET
      });
      const published = await publisher.publish({
        type: "task.awaiting_human_reply",
        taskId,
        openId,
        occurredAt: nowIso,
        correlationId,
        payload: { preview: "awaiting human" }
      } satisfies V1DomainEvent);
      expect(published).toMatchObject({ published: true });

      app1Harness.repositories.upsertResolvedReply({
        correlationId,
        state: "accepted",
        dedupeKey: "message:restart:e2e:1",
        openId,
        reply: {
          sourceEventType: "im.message.receive_v1",
          dedupeKey: "message:restart:e2e:1",
          openId,
          taskId,
          correlationId,
          receivedAt: new Date().toISOString(),
          messageId: "msg-restart-e2e-1",
          body: { text: "restart-safe" }
        }
      });

      await app1Harness.app.stop();

      const app2Harness = createBridgeHarness(storage);
      await app2Harness.app.start();
      try {
        const address2 = app2Harness.httpHost.address();
        const bridgeUrl2 = `http://${address2.host}:${address2.port}${address2.path}`;

        const pollResponse = await postSignedIngress(bridgeUrl2, {
          requestId: "req-restart-poll-1",
          sentAt: new Date().toISOString(),
          operation: {
            operation: "poll_resolved_reply",
            openId,
            correlationId,
            nowIso: new Date().toISOString()
          }
        });

        expect(pollResponse.status).toBe(200);
        const payload = (await pollResponse.json()) as {
          result: {
            status: string;
            reply?: { correlationId: string };
          };
        };
        expect(payload.result.status).toBe("success");
        expect(payload.result.reply?.correlationId).toBe(correlationId);
      } finally {
        await app2Harness.app.stop();
      }
    } finally {
      closeBackingStorage();
    }
  });

  it("plugin uses DEFAULT_BRIDGE_INGRESS_URL as default endpoint", async () => {
    expect(DEFAULT_BRIDGE_INGRESS_URL).toBe("http://127.0.0.1:4319/plugin-ingress");

    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );

    const event: V1DomainEvent = {
      type: "task.completed",
      taskId: "task-default-url-1",
      openId: "ou-default-url-1",
      occurredAt: "2026-03-21T08:00:00.000Z",
      payload: { status: "done" }
    };

    const defaultPublisher = createBridgePublisher({
      bridgeSharedSecret: config.BRIDGE_PLUGIN_SHARED_SECRET,
      fetchImpl
    });
    await defaultPublisher.publish(event);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(DEFAULT_BRIDGE_INGRESS_URL);

    const customUrl = "https://bridge.remote.example.com/plugin-ingress";
    const overridePublisher = createBridgePublisher({
      bridgeIngressUrl: customUrl,
      bridgeSharedSecret: config.BRIDGE_PLUGIN_SHARED_SECRET,
      fetchImpl
    });
    await overridePublisher.publish(event);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(customUrl);
  });
});
