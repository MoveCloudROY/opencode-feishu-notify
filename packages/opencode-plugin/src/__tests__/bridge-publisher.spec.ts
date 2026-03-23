import { describe, expect, it, vi } from "vitest";

import { EXPECTED_V1_DOMAIN_EVENT_FIXTURES } from "@feishu-opencode/shared";

import {
  computeBridgeIngressSignature,
  createBridgePublisher,
  DEFAULT_BRIDGE_INGRESS_URL
} from "../bridge-publisher.js";

describe("bridge publisher", () => {
  const ingressUrl = "https://bridge.local/plugin-ingress";
  const sharedSecret = "bridge-secret";
  const now = new Date("2026-03-21T08:00:00.000Z");

  it("publishes supported outbound events as signed ingress requests", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );

    const publisher = createBridgePublisher({
      bridgeIngressUrl: ingressUrl,
      bridgeSharedSecret: sharedSecret,
      fetchImpl,
      now: () => now,
      requestIdFactory: () => "req-1",
      deliveryIdFactory: () => "delivery-1"
    });

    const completedEvent = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find(
      (event) => event.type === "task.completed"
    );
    expect(completedEvent).toBeDefined();

    const result = await publisher.publish(completedEvent!);

    expect(result).toEqual({
      published: true,
      requestId: "req-1",
      deliveryId: "delivery-1"
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(init).toBeDefined();
    const requestInit = init as RequestInit;
    expect(url).toBe(ingressUrl);
    expect(requestInit.method).toBe("POST");
    expect(requestInit.body).toBeTypeOf("string");

    const rawBody = requestInit.body as string;
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const signature = computeBridgeIngressSignature(sharedSecret, timestamp, rawBody);

    expect(requestInit.headers).toMatchObject({
      "content-type": "application/json",
      "x-feishu-plugin-timestamp": timestamp,
      "x-feishu-plugin-signature": signature
    });

    const parsedBody = JSON.parse(rawBody);
    expect(parsedBody.operation.operation).toBe("record_outbound_delivery");
    expect(parsedBody.operation.outboundDelivery).toMatchObject({
      eventType: "task.completed",
      taskId: completedEvent!.taskId,
      openId: completedEvent!.openId,
      state: "pending",
      attemptCount: 0
    });
  });

  it("uses default bridge ingress URL when bridgeIngressUrl is not provided", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const publisher = createBridgePublisher({
      bridgeSharedSecret: sharedSecret,
      fetchImpl,
      now: () => now,
      requestIdFactory: () => "req-default",
      deliveryIdFactory: () => "delivery-default"
    });
    const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((candidate) => candidate.type === "task.completed")!;

    await publisher.publish(event);

    const [url] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(DEFAULT_BRIDGE_INGRESS_URL);
  });

  it("uses explicit bridgeIngressUrl override over default", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const customUrl = "https://bridge.remote.example.com/plugin-ingress";
    const publisher = createBridgePublisher({
      bridgeIngressUrl: customUrl,
      bridgeSharedSecret: sharedSecret,
      fetchImpl,
      now: () => now,
      requestIdFactory: () => "req-override",
      deliveryIdFactory: () => "delivery-override"
    });
    const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((candidate) => candidate.type === "task.completed")!;

    await publisher.publish(event);

    const [url] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(customUrl);
  });

  it("skips unsupported outbound domain event types safely", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const publisher = createBridgePublisher({
      bridgeIngressUrl: ingressUrl,
      bridgeSharedSecret: sharedSecret,
      fetchImpl,
      now: () => now
    });

    const unsupportedEvent = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((event) => event.type === "task.reply_received");
    expect(unsupportedEvent).toBeDefined();

    const result = await publisher.publish(unsupportedEvent!);
    expect(result).toEqual({ published: false, reason: "unsupported_event_type" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back to BRIDGE_PLUGIN_SHARED_SECRET when bridgeSharedSecret is omitted", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const previousSecret = process.env.BRIDGE_PLUGIN_SHARED_SECRET;
    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-secret";

    try {
      const publisher = createBridgePublisher({
        bridgeIngressUrl: ingressUrl,
        fetchImpl,
        now: () => now,
        requestIdFactory: () => "req-env",
        deliveryIdFactory: () => "delivery-env"
      });
      const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((candidate) => candidate.type === "task.completed")!;

      await publisher.publish(event);

      const [, init] = fetchImpl.mock.calls[0]!;
      const requestInit = init as RequestInit;
      const rawBody = requestInit.body as string;
      const timestamp = String(Math.floor(now.getTime() / 1000));
      const signature = computeBridgeIngressSignature("env-secret", timestamp, rawBody);

      expect(requestInit.headers).toMatchObject({
        "x-feishu-plugin-signature": signature
      });
    } finally {
      if (previousSecret === undefined) {
        delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;
      } else {
        process.env.BRIDGE_PLUGIN_SHARED_SECRET = previousSecret;
      }
    }
  });

  it("prefers explicit bridgeSharedSecret over BRIDGE_PLUGIN_SHARED_SECRET env", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })
    );
    const previousSecret = process.env.BRIDGE_PLUGIN_SHARED_SECRET;
    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-secret";

    try {
      const publisher = createBridgePublisher({
        bridgeIngressUrl: ingressUrl,
        bridgeSharedSecret: "explicit-secret",
        fetchImpl,
        now: () => now,
        requestIdFactory: () => "req-explicit",
        deliveryIdFactory: () => "delivery-explicit"
      });
      const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((candidate) => candidate.type === "task.completed")!;

      await publisher.publish(event);

      const [, init] = fetchImpl.mock.calls[0]!;
      const requestInit = init as RequestInit;
      const rawBody = requestInit.body as string;
      const timestamp = String(Math.floor(now.getTime() / 1000));
      const signature = computeBridgeIngressSignature("explicit-secret", timestamp, rawBody);

      expect(requestInit.headers).toMatchObject({
        "x-feishu-plugin-signature": signature
      });
    } finally {
      if (previousSecret === undefined) {
        delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;
      } else {
        process.env.BRIDGE_PLUGIN_SHARED_SECRET = previousSecret;
      }
    }
  });
});
