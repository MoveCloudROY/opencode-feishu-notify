import { describe, expect, it, vi } from "vitest";

import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../../packages/opencode-feishu-plugin/src/tools/await-human-reply.js";
import { plugin } from "../../packages/opencode-feishu-plugin/src/runtime/plugin.js";
import { createBridgeApp } from "../../packages/feishu-bridge/src/app/index.js";
import { createNodeStorageDriver } from "../../packages/feishu-bridge/src/db/adapters/node-adapter.js";
import type { StorageDriver } from "../../packages/feishu-bridge/src/db/driver-port.js";
import { createSqliteBridgeRepositories } from "../../packages/feishu-bridge/src/db/repositories.js";
import { InMemoryLongConnectionRuntime } from "../../packages/feishu-bridge/src/runtime/long-connection/in-memory-runtime.js";
import { createNodeHttpHost } from "../../packages/feishu-bridge/src/server/http-host.js";
import { createPluginIngressHandler } from "../../packages/feishu-bridge/src/server/plugin-ingress/handler.js";
import { createBridgeReplyResolutionRuntime } from "../../packages/feishu-bridge/src/services/reply-resolution/runtime-seams.js";

const bridgeConfig = {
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
    config: bridgeConfig,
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

describe("runtime plugin e2e harness", () => {
  it("initializes hooks with tool, event, and tool.execute.after hooks", async () => {
    const hooks = await plugin({
      config: {
        bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
        bridgeSharedSecret: bridgeConfig.BRIDGE_PLUGIN_SHARED_SECRET
      }
    });

    const hookRecord = hooks as Record<string, unknown>;
    expect(Object.keys(hookRecord)).toEqual(["tool", "event", "tool.execute.after"]);
    expect(hookRecord.event).toBeDefined();
    expect(Object.keys((hookRecord.tool as Record<string, unknown>) ?? {})).toEqual([
      FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
    ]);
  });

  it("executes feishu.awaitHumanReply against real in-memory bridge harness", async () => {
    const { app, repositories, httpHost } = createBridgeHarness();
    await app.start();

    try {
      const address = httpHost.address();
      const hooks = await plugin({
        config: {
          bridgeIngressUrl: `http://${address.host}:${address.port}${address.path}`,
          bridgeSharedSecret: bridgeConfig.BRIDGE_PLUGIN_SHARED_SECRET
        }
      });

      const runtimeTool = (hooks.tool as Record<string, { execute: (...args: unknown[]) => Promise<string> }>)[
        FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
      ];

      const correlationId = "corr-plugin-runtime-e2e-1";
      const openId = "ou_plugin_runtime_e2e_1";
      const taskId = "session-runtime-e2e-1";
      const nowIso = "2026-03-26T09:00:00.000Z";
      const expiresAt = "2026-03-26T10:00:00.000Z";

      repositories.upsertBinding({
        correlationId,
        taskId,
        openId,
        state: "awaiting_human_reply",
        createdAt: nowIso,
        expiresAt
      });

      repositories.upsertResolvedReply({
        correlationId,
        state: "accepted",
        dedupeKey: "message:plugin-runtime-e2e:1",
        openId,
        reply: {
          sourceEventType: "im.message.receive_v1",
          dedupeKey: "message:plugin-runtime-e2e:1",
          openId,
          taskId,
          correlationId,
          receivedAt: nowIso,
          messageId: "msg-plugin-runtime-e2e-1",
          body: { status: "success", text: "approved" }
        }
      });

      const metadata = vi.fn();
      const result = await runtimeTool.execute(
        {
          openId,
          prompt: "Please approve this task",
          timeoutMs: 1_000,
          pollIntervalMs: 10,
          correlationId
        },
        {
          sessionID: taskId,
          metadata
        }
      );

      expect(typeof result).toBe("string");
      const parsed = JSON.parse(result) as {
        correlationId: string;
        body: { status: string; text: string };
      };
      expect(parsed.correlationId).toBe(correlationId);
      expect(parsed.body.status).toBe("success");
      expect(metadata).toHaveBeenCalledWith(expect.objectContaining({ correlationId, body: { status: "success", text: "approved" } }));
    } finally {
      await app.stop();
    }
  });
});
