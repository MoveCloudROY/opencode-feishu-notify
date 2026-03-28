import { describe, expect, it } from "vitest";

import { createSqliteBridgeRepositories, initializeInMemorySqliteDatabase } from "../db/index.js";

describe("sqlite session lifecycle interactions", () => {
  it("initializes schema migrations metadata in in-memory sqlite", () => {
    const db = initializeInMemorySqliteDatabase();

    const migrations = db
      .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM bridge_schema_migrations")
      .get();

    expect(migrations?.count).toBeGreaterThan(0);
    db.close();
  });

  it("supports binding lifecycle updates from awaiting to terminal states", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    repos.upsertBinding({
      correlationId: "corr-session-1",
      taskId: "task-session-1",
      openId: "ou_session",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:30:00.000Z"
    });
    repos.upsertBinding({
      correlationId: "corr-session-1",
      taskId: "task-session-1",
      openId: "ou_session",
      state: "reply_received",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:30:00.000Z"
    });

    expect(repos.listBindings("ou_session")).toEqual([
      {
        correlationId: "corr-session-1",
        taskId: "task-session-1",
        openId: "ou_session",
        state: "reply_received",
        createdAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T08:30:00.000Z"
      }
    ]);

    db.close();
  });

  it("expires stale awaiting bindings while preserving non-awaiting records", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    repos.upsertBinding({
      correlationId: "corr-expire-1",
      taskId: "task-expire-1",
      openId: "ou_expire",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:05:00.000Z"
    });
    repos.upsertBinding({
      correlationId: "corr-expire-2",
      taskId: "task-expire-2",
      openId: "ou_expire",
      state: "reply_received",
      createdAt: "2026-03-21T08:01:00.000Z",
      expiresAt: "2026-03-21T08:06:00.000Z"
    });

    const expired = repos.expireBindings("2026-03-21T08:05:01.000Z");
    const states = repos.listBindings("ou_expire").map((record) => record.state);

    expect(expired).toBe(1);
    expect(states).toEqual(["expired", "reply_received"]);

    db.close();
  });

  it("keeps outbound delivery idempotency and supports expiry cleanup", () => {
    const db = initializeInMemorySqliteDatabase();
    const repos = createSqliteBridgeRepositories(db);

    const inserted = repos.insertOutboundDelivery({
      deliveryId: "delivery-session-1",
      dedupeKey: "dedupe-session-1",
      eventType: "task.awaiting_human_reply",
      taskId: "task-session-1",
      openId: "ou_session",
      state: "pending",
      attemptCount: 0,
      payload: { interaction: "await_reply" },
      createdAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:01:00.000Z"
    });
    const duplicate = repos.insertOutboundDelivery({
      deliveryId: "delivery-session-2",
      dedupeKey: "dedupe-session-1",
      eventType: "task.awaiting_human_reply",
      taskId: "task-session-1",
      openId: "ou_session",
      state: "pending",
      attemptCount: 0,
      payload: { interaction: "await_reply" },
      createdAt: "2026-03-21T08:00:10.000Z",
      expiresAt: "2026-03-21T08:01:00.000Z"
    });

    const cleanup = repos.cleanupExpiredLedger("2026-03-21T08:01:01.000Z");

    expect(inserted).toBe(true);
    expect(duplicate).toBe(false);
    expect(cleanup).toEqual({ outboundDeleted: 1, inboundDeleted: 0 });

    db.close();
  });
});
