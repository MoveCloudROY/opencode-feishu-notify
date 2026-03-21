import { describe, expect, it } from "vitest";

import { createNodeStorageDriver } from "../db/adapters/node-adapter.js";
import { createSqliteBridgeRepositories } from "../db/repositories.js";
import { prepareSqliteDatabase } from "../db/sqlite.js";
import { createBridgeReplyResolutionRuntime } from "../services/reply-resolution/runtime-seams.js";

describe("reply resolution restart safety", () => {
  it("returns persisted success after runtime restart", () => {
    const db = createNodeStorageDriver(":memory:");
    prepareSqliteDatabase(db);
    const repositories = createSqliteBridgeRepositories(db);

    repositories.upsertBinding({
      correlationId: "corr-restart-1",
      taskId: "task-restart-1",
      openId: "ou_restart_1",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:10:00.000Z"
    });

    const repoOps = {
      listBindings: (openId: string) => repositories.listBindings(openId),
      upsertBinding: (binding: Parameters<typeof repositories.upsertBinding>[0]) => repositories.upsertBinding(binding),
      listAwaitingPromptAnchors: (openId: string) => repositories.listAwaitingPromptAnchors(openId),
      hasSeenDedupeKey: (dedupeKey: string) => repositories.hasSeenDedupeKey(dedupeKey),
      markDedupeKeySeen: (dedupeKey: string) => repositories.markDedupeKeySeen(dedupeKey),
      upsertResolvedReply: (entry: Parameters<typeof repositories.upsertResolvedReply>[0]) =>
        repositories.upsertResolvedReply(entry),
      getResolvedReplyByCorrelation: (correlationId: string) =>
        repositories.getResolvedReplyByCorrelation(correlationId),
      upsertRejection: (correlationId: string, rejection: object) =>
        repositories.upsertRejection(correlationId, rejection),
      getRejectionByCorrelation: (correlationId: string) => repositories.getRejectionByCorrelation(correlationId)
    };

    const runtimeBeforeRestart = createBridgeReplyResolutionRuntime({
      repositories: repoOps
    });

    const consumed = runtimeBeforeRestart.consumeNormalizedReply({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:restart:1",
      openId: "ou_restart_1",
      receivedAt: "2026-03-21T08:01:00.000Z",
      messageId: "om_restart_1",
      replyText: "ack",
      body: { text: "ack" }
    });

    expect(consumed).toMatchObject({ status: "accepted" });

    const runtimeAfterRestart = createBridgeReplyResolutionRuntime({
      repositories: repoOps
    });

    const polled = runtimeAfterRestart.pollResolvedReply({
      openId: "ou_restart_1",
      correlationId: "corr-restart-1",
      nowIso: "2026-03-21T08:01:01.000Z"
    });

    expect(polled).toMatchObject({ status: "success" });

    db.close();
  });
});
