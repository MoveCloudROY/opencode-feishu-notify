import { afterEach, describe, expect, it, vi } from "vitest";

import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import { createSqliteBridgeRepositories } from "../db/repositories.js";
import { prepareSqliteDatabase } from "../db/sqlite.js";
import { type BridgeReplyResolutionRuntime } from "../services/reply-resolution/index.js";
import { computePluginIngressSignature, createPluginIngressHandler } from "../server/plugin-ingress/index.js";
import { createNodeHttpHost } from "../server/http-host.js";

const baseConfig = {
  BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret",
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
} as const;

const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
const sentAtIso = "2026-03-21T08:00:00.000Z";
const timestamp = String(Math.floor(nowMs / 1000));

const makeRequestBody = (requestId: string) =>
  JSON.stringify({
    requestId,
    sentAt: sentAtIso,
    operation: {
      operation: "upsert_binding",
      binding: {
        correlationId: "corr-1",
        taskId: "task-1",
        openId: "ou_1",
        state: "awaiting_human_reply",
        createdAt: sentAtIso,
        expiresAt: "2026-03-21T09:00:00.000Z"
      }
    }
  });

describe("createNodeHttpHost", () => {
  let stopHost: (() => Promise<void>) | null = null;
  let closeStorage: (() => void) | null = null;

  afterEach(async () => {
    if (stopHost) {
      await stopHost();
      stopHost = null;
    }

    if (closeStorage) {
      closeStorage();
      closeStorage = null;
    }
  });

  const setupHost = async () => {
    const storage = createNodeStorageDriver(":memory:");
    closeStorage = () => storage.close();
    const db = prepareSqliteDatabase(storage);
    const repositories = createSqliteBridgeRepositories(db);
    const replyResolution: Pick<BridgeReplyResolutionRuntime, "pollResolvedReply"> = {
      pollResolvedReply: vi.fn(() => ({ status: "pending" as const }))
    };

    const handler = createPluginIngressHandler({
      config: baseConfig,
      repositories,
      replyResolution,
      now: () => nowMs
    });

    const host = createNodeHttpHost({
      handler,
      config: {
        host: "127.0.0.1",
        port: 0,
        path: "/plugin-ingress"
      }
    });

    await host.start();
    stopHost = () => host.stop();

    const address = host.address();
    const baseUrl = `http://${address.host}:${address.port}`;

    return { baseUrl, address };
  };

  it("accepts signed plugin ingress requests over node http", async () => {
    const { baseUrl, address } = await setupHost();
    const body = makeRequestBody("req-1");
    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    const response = await fetch(`${baseUrl}${address.path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": timestamp,
        "x-feishu-plugin-signature": signature
      },
      body
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ requestId: "req-1", accepted: true });
  });

  it("rejects requests with invalid signature", async () => {
    const { baseUrl, address } = await setupHost();
    const body = makeRequestBody("req-2");

    const response = await fetch(`${baseUrl}${address.path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": timestamp,
        "x-feishu-plugin-signature": "sha256=invalid"
      },
      body
    });

    expect(response.status).toBe(401);
  });

  it("returns 404 for non-configured paths", async () => {
    const { baseUrl } = await setupHost();
    const body = makeRequestBody("req-3");
    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);

    const response = await fetch(`${baseUrl}/other-path`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": timestamp,
        "x-feishu-plugin-signature": signature
      },
      body
    });

    expect(response.status).toBe(404);
  });
});
