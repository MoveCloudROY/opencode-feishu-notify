import { describe, expect, it, vi } from "vitest";

import { createPluginIngressHandler, computePluginIngressSignature } from "../server/plugin-ingress/index.js";

describe("plugin ingress authentication", () => {
  const baseConfig = {
    BRIDGE_PLUGIN_SHARED_SECRET: "shared-secret-shared-secret",
    BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
  } as const;

  const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
  const timestamp = String(Math.floor(nowMs / 1000));

  it("accepts signed and schema-valid requests", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({
      config: baseConfig,
      repositories,
      now: () => nowMs
    });

    const body = JSON.stringify({
      requestId: "req-1",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "upsert_binding",
        binding: {
          correlationId: "corr-1",
          taskId: "task-1",
          openId: "ou_1",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T09:00:00.000Z"
        }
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
    expect(repositories.upsertBinding).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid signatures", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };

    const handler = createPluginIngressHandler({
      config: baseConfig,
      repositories,
      now: () => nowMs
    });

    const body = JSON.stringify({
      requestId: "req-2",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "record_inbound_event",
        ingressId: "ingress-1",
        dedupeKey: "dedupe-1",
        expiresAt: "2026-03-21T09:00:00.000Z",
        inboundEvent: {
          eventType: "im.message.receive_v1",
          openId: "ou_1",
          receivedAt: "2026-03-21T08:00:00.000Z",
          messageId: "msg-1",
          body: { hello: "world" }
        }
      }
    });

    const response = await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": "sha256=bad"
        }
      })
    );

    expect(response.status).toBe(401);
    expect(repositories.upsertInboundEvent).not.toHaveBeenCalled();
  });

  it("rejects schema-invalid payloads even if signature is valid", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };
    const handler = createPluginIngressHandler({
      config: baseConfig,
      repositories,
      now: () => nowMs
    });

    const body = JSON.stringify({
      requestId: "req-3",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: {
        operation: "record_inbound_event",
        ingressId: "ingress-1",
        dedupeKey: "dedupe-1",
        expiresAt: "2026-03-21T09:00:00.000Z",
        inboundEvent: {
          eventType: "unsupported.event.type",
          openId: "ou_1",
          receivedAt: "2026-03-21T08:00:00.000Z"
        }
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

    expect(response.status).toBe(400);
    expect(repositories.upsertInboundEvent).not.toHaveBeenCalled();
  });
});
