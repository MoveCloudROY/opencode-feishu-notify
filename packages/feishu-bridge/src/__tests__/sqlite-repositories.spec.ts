import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

import {
  createSqliteBridgeRepositories,
  initializeInMemorySqliteDatabase,
  initializeSqliteDatabase
} from "../db/index.js";

describe("sqlite bridge repositories", () => {
  it("enables WAL mode and initializes migration metadata", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "feishu-bridge-"));
    const sqlitePath = join(tempDir, "bridge.sqlite");

    try {
      const db = await initializeSqliteDatabase(sqlitePath);
      const mode = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode;").get();
      const migrations = db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM bridge_schema_migrations").get();

      expect(mode?.journal_mode.toLowerCase()).toBe("wal");
      expect(migrations?.count).toBeGreaterThan(0);
      db.close();
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("deduplicates ledger inserts and cleans up expired rows", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    const inserted = repos.insertOutboundDelivery({
      deliveryId: "delivery-1",
      dedupeKey: "delivery-key-1",
      eventType: "task.awaiting_human_reply",
      taskId: "task-1",
      openId: "ou_1",
      state: "pending",
      attemptCount: 1,
      payload: { content: "hello" },
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:10:00.000Z"
    });
    const duplicate = repos.insertOutboundDelivery({
      deliveryId: "delivery-2",
      dedupeKey: "delivery-key-1",
      eventType: "task.awaiting_human_reply",
      taskId: "task-1",
      openId: "ou_1",
      state: "pending",
      attemptCount: 0,
      payload: { content: "hello" },
      createdAt: "2026-03-21T08:00:01.000Z",
      expiresAt: "2026-03-21T08:10:00.000Z"
    });

    expect(inserted).toBe(true);
    expect(duplicate).toBe(false);

    const inboundInserted = repos.upsertInboundEvent({
      ingressId: "ingress-1",
      dedupeKey: "inbound-key-1",
      eventType: "im.message.receive_v1",
      openId: "ou_1",
      receivedAt: "2026-03-21T08:01:00.000Z",
      messageId: "msg-1",
      signature: "sha256=abc",
      payload: { text: "hello" },
      createdAt: "2026-03-21T08:01:00.000Z",
      expiresAt: "2026-03-21T08:02:00.000Z"
    });
    const inboundDuplicate = repos.upsertInboundEvent({
      ingressId: "ingress-2",
      dedupeKey: "inbound-key-1",
      eventType: "im.message.receive_v1",
      openId: "ou_1",
      receivedAt: "2026-03-21T08:01:01.000Z",
      messageId: "msg-1",
      signature: "sha256=abc",
      payload: { text: "hello" },
      createdAt: "2026-03-21T08:01:01.000Z",
      expiresAt: "2026-03-21T08:02:00.000Z"
    });

    expect(inboundInserted).toBe(true);
    expect(inboundDuplicate).toBe(false);

    const cleanup = repos.cleanupExpiredLedger("2026-03-21T08:03:00.000Z");
    expect(cleanup).toEqual({ outboundDeleted: 0, inboundDeleted: 1 });

    db.close();
  });

  it("enforces one active awaiting-human binding per open_id and expires stale bindings", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    repos.upsertBinding({
      correlationId: "corr-1",
      taskId: "task-1",
      openId: "ou_123",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:05:00.000Z"
    });

    expect(() =>
      repos.upsertBinding({
        correlationId: "corr-2",
        taskId: "task-2",
        openId: "ou_123",
        state: "awaiting_human_reply",
        createdAt: "2026-03-21T08:00:01.000Z",
        expiresAt: "2026-03-21T08:06:00.000Z"
      })
    ).toThrowErrorMatchingInlineSnapshot(
      `[Error: Only one active awaiting-human task is allowed per user in v1. open_id=ou_123]`
    );

    expect(repos.expireBindings("2026-03-21T08:05:01.000Z")).toBe(1);
    expect(repos.listBindings("ou_123")[0]?.state).toBe("expired");

    db.close();
  });

  it("persists test sessions and authorization decisions", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    repos.upsertTestSession({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      correlationId: "corr-1",
      state: "awaiting_authorization",
      createdAt: "2026-03-21T08:00:00.000Z",
      updatedAt: "2026-03-21T08:01:00.000Z",
      expiresAt: "2026-03-21T08:30:00.000Z",
      lastProviderMessageId: "om_msg_1"
    });

    expect(repos.getTestSession("session-1")).toEqual({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      correlationId: "corr-1",
      state: "awaiting_authorization",
      createdAt: "2026-03-21T08:00:00.000Z",
      updatedAt: "2026-03-21T08:01:00.000Z",
      expiresAt: "2026-03-21T08:30:00.000Z",
      lastProviderMessageId: "om_msg_1"
    });

    repos.upsertTestSession({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1b",
      correlationId: "corr-1b",
      state: "success",
      createdAt: "2026-03-21T08:00:00.000Z",
      updatedAt: "2026-03-21T08:02:00.000Z",
      expiresAt: "2026-03-21T08:45:00.000Z",
      lastProviderMessageId: "om_msg_2"
    });

    expect(repos.getTestSession("session-1")).toEqual({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1b",
      correlationId: "corr-1b",
      state: "success",
      createdAt: "2026-03-21T08:00:00.000Z",
      updatedAt: "2026-03-21T08:02:00.000Z",
      expiresAt: "2026-03-21T08:45:00.000Z",
      lastProviderMessageId: "om_msg_2"
    });
    expect(repos.getTestSession("missing-session")).toBeNull();

    repos.upsertAuthorizationResult({
      sessionId: "session-1",
      decision: "approve",
      decidedAt: "2026-03-21T08:03:00.000Z"
    });

    expect(repos.getAuthorizationResult("session-1")).toEqual({
      sessionId: "session-1",
      decision: "approve",
      decidedAt: "2026-03-21T08:03:00.000Z"
    });

    repos.upsertAuthorizationResult({
      sessionId: "session-1",
      decision: "reject",
      decidedAt: "2026-03-21T08:04:00.000Z"
    });

    expect(repos.getAuthorizationResult("session-1")).toEqual({
      sessionId: "session-1",
      decision: "reject",
      decidedAt: "2026-03-21T08:04:00.000Z"
    });
    expect(repos.getAuthorizationResult("missing-session")).toBeNull();

    db.close();
  });

  it("listPendingOutboundDeliveries returns only pending/failed rows due for retry", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    // pending, no retry constraint: should be returned immediately
    repos.insertOutboundDelivery({
      deliveryId: "d-pending", dedupeKey: "dk-pending", eventType: "task.completed",
      taskId: "task-1", openId: "ou_1", state: "pending", attemptCount: 0,
      payload: { occurredAt: "2026-03-21T08:00:00.000Z" },
      createdAt: "2026-03-21T08:00:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    // failed, retry due in past: should be returned
    repos.insertOutboundDelivery({
      deliveryId: "d-failed-due", dedupeKey: "dk-failed-due", eventType: "task.interrupted",
      taskId: "task-2", openId: "ou_2", state: "failed", attemptCount: 1,
      nextRetryAt: "2026-03-21T07:59:00.000Z",
      payload: { occurredAt: "2026-03-21T07:58:00.000Z" },
      createdAt: "2026-03-21T07:58:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    // failed, retry not yet due: should NOT be returned
    repos.insertOutboundDelivery({
      deliveryId: "d-failed-future", dedupeKey: "dk-failed-future", eventType: "task.completed",
      taskId: "task-3", openId: "ou_3", state: "failed", attemptCount: 1,
      nextRetryAt: "2026-03-21T08:30:00.000Z",
      payload: { occurredAt: "2026-03-21T07:58:00.000Z" },
      createdAt: "2026-03-21T07:58:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    // delivered: should NOT be returned
    repos.insertOutboundDelivery({
      deliveryId: "d-delivered", dedupeKey: "dk-delivered", eventType: "task.completed",
      taskId: "task-4", openId: "ou_4", state: "delivered", attemptCount: 1,
      payload: { occurredAt: "2026-03-21T08:00:00.000Z" },
      createdAt: "2026-03-21T08:00:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    // processing: should NOT be returned
    repos.insertOutboundDelivery({
      deliveryId: "d-processing", dedupeKey: "dk-processing", eventType: "task.completed",
      taskId: "task-5", openId: "ou_5", state: "processing", attemptCount: 1,
      payload: { occurredAt: "2026-03-21T08:00:00.000Z" },
      createdAt: "2026-03-21T08:00:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    const pending = repos.listPendingOutboundDeliveries("2026-03-21T08:00:00.000Z");
    const ids = pending.map((r) => r.deliveryId);

    expect(ids).toContain("d-pending");
    expect(ids).toContain("d-failed-due");
    expect(ids).not.toContain("d-failed-future");
    expect(ids).not.toContain("d-delivered");
    expect(ids).not.toContain("d-processing");

    db.close();
  });

  it("markOutboundDeliveryProcessing transitions pending to processing", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    repos.insertOutboundDelivery({
      deliveryId: "d-mark", dedupeKey: "dk-mark", eventType: "task.completed",
      taskId: "task-mark", openId: "ou_mark", state: "pending", attemptCount: 0,
      payload: {}, createdAt: "2026-03-21T08:00:00.000Z", expiresAt: "2026-03-21T09:00:00.000Z"
    });

    repos.markOutboundDeliveryProcessing("d-mark");
    expect(repos.getOutboundDeliveryById("d-mark")?.state).toBe("processing");

    // After marking as processing, it should not appear in pending list
    expect(repos.listPendingOutboundDeliveries("2026-03-21T08:00:00.000Z").map((r) => r.deliveryId))
      .not.toContain("d-mark");

    db.close();
  });
});
