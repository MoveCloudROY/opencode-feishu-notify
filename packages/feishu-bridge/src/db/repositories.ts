import { assertSingleActiveAwaitingHumanTask } from "@feishu-opencode/shared";
import { z } from "zod";

import {
  AuthorizationResultSchema,
  TestSessionSchema,
  type AuthorizationResult,
  type TestSession
} from "./test-session-contracts.js";
import {
  BRIDGE_WRITE_ACTOR,
  BindingRecordSchema,
  InboundEventLedgerEntrySchema,
  OutboundDeliveryLedgerEntrySchema,
  ResolvedReplyLedgerEntrySchema,
  type BindingRecord,
  type InboundEventLedgerEntry,
  type OutboundDeliveryLedgerEntry,
  type ResolvedReplyLedgerEntry
} from "./contracts.js";
import type { StorageDriver } from "./driver-port.js";
import type { AwaitingPromptAnchor } from "../services/reply-resolution/reply-resolution-service.js";

const RejectionRecordSchema = z
  .object({
    dedupeKey: z.string().min(1),
    openId: z.string().min(1)
  })
  .catchall(z.unknown());

const jsonStringify = (value: Record<string, unknown>): string => JSON.stringify(value);

const parseJsonRecord = (raw: string): Record<string, unknown> => {
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }

  return parsed as Record<string, unknown>;
};

const toUnixMs = (isoTimestamp: string): number => {
  return Date.parse(isoTimestamp);
};

const toIsoTimestamp = (unixMs: number): string => {
  return new Date(unixMs).toISOString();
};

const toBindingRecord = (row: {
  correlation_id: string;
  task_id: string;
  open_id: string;
  state: "awaiting_human_reply" | "reply_received" | "expired";
  created_at: string;
  expires_at: string;
}): BindingRecord => {
  return BindingRecordSchema.parse({
    correlationId: row.correlation_id,
    taskId: row.task_id,
    openId: row.open_id,
    state: row.state,
    createdAt: row.created_at,
    expiresAt: row.expires_at
  });
};

const toResolvedReplyLedgerEntry = (row: {
  correlation_id: string;
  state: "accepted" | "rejected";
  dedupe_key: string;
  open_id: string;
  reply_json: string | null;
  rejection_json: string | null;
}): ResolvedReplyLedgerEntry => {
  if (row.state === "accepted") {
    return ResolvedReplyLedgerEntrySchema.parse({
      correlationId: row.correlation_id,
      state: "accepted",
      dedupeKey: row.dedupe_key,
      openId: row.open_id,
      reply: parseJsonRecord(row.reply_json ?? "{}")
    });
  }

  return ResolvedReplyLedgerEntrySchema.parse({
    correlationId: row.correlation_id,
    state: "rejected",
    dedupeKey: row.dedupe_key,
    openId: row.open_id,
    rejection: parseJsonRecord(row.rejection_json ?? "{}")
  });
};

const toTestSession = (row: {
  session_id: string;
  open_id: string;
  task_id: string | null;
  correlation_id: string | null;
  state: TestSession["state"];
  created_at: number;
  updated_at: number;
  expires_at: number | null;
  last_provider_message_id: string | null;
}): TestSession => {
  return TestSessionSchema.parse({
    sessionId: row.session_id,
    openId: row.open_id,
    taskId: row.task_id ?? undefined,
    correlationId: row.correlation_id ?? undefined,
    state: row.state,
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at),
    expiresAt: row.expires_at === null ? undefined : toIsoTimestamp(row.expires_at),
    lastProviderMessageId: row.last_provider_message_id ?? undefined
  });
};

const toAuthorizationResult = (row: {
  session_id: string;
  decision: AuthorizationResult["decision"];
  decided_at: number;
}): AuthorizationResult => {
  return AuthorizationResultSchema.parse({
    sessionId: row.session_id,
    decision: row.decision,
    decidedAt: toIsoTimestamp(row.decided_at)
  });
};

export class SqliteBridgeRepositories {
  public constructor(private readonly db: StorageDriver) {}

  public upsertTestSession(input: TestSession): void {
    const session = TestSessionSchema.parse(input);

    this.db
      .query(
        `INSERT INTO test_sessions (
          session_id,
          open_id,
          task_id,
          correlation_id,
          state,
          created_at,
          updated_at,
          expires_at,
          last_provider_message_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          open_id = excluded.open_id,
          task_id = excluded.task_id,
          correlation_id = excluded.correlation_id,
          state = excluded.state,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          expires_at = excluded.expires_at,
          last_provider_message_id = excluded.last_provider_message_id`
      )
      .run(
        session.sessionId,
        session.openId,
        session.taskId ?? null,
        session.correlationId ?? null,
        session.state,
        toUnixMs(session.createdAt),
        toUnixMs(session.updatedAt),
        session.expiresAt ? toUnixMs(session.expiresAt) : null,
        session.lastProviderMessageId ?? null
      );
  }

  public getTestSession(sessionId: string): TestSession | null {
    const row = this.db
      .query<
        {
          session_id: string;
          open_id: string;
          task_id: string | null;
          correlation_id: string | null;
          state: TestSession["state"];
          created_at: number;
          updated_at: number;
          expires_at: number | null;
          last_provider_message_id: string | null;
        },
        [string]
      >(
        `SELECT session_id, open_id, task_id, correlation_id, state, created_at, updated_at, expires_at, last_provider_message_id
         FROM test_sessions
         WHERE session_id = ?`
      )
      .get(sessionId);

    if (!row) {
      return null;
    }

    return toTestSession(row);
  }

  public upsertAuthorizationResult(input: AuthorizationResult): void {
    const result = AuthorizationResultSchema.parse(input);

    this.db
      .query(
        `INSERT INTO authorization_results (
          session_id,
          decision,
          decided_at
        )
        VALUES (?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          decision = excluded.decision,
          decided_at = excluded.decided_at`
      )
      .run(result.sessionId, result.decision, toUnixMs(result.decidedAt));
  }

  public getAuthorizationResult(sessionId: string): AuthorizationResult | null {
    const row = this.db
      .query<
        {
          session_id: string;
          decision: AuthorizationResult["decision"];
          decided_at: number;
        },
        [string]
      >(
        `SELECT session_id, decision, decided_at
         FROM authorization_results
         WHERE session_id = ?`
      )
      .get(sessionId);

    if (!row) {
      return null;
    }

    return toAuthorizationResult(row);
  }

  public upsertBinding(input: BindingRecord): void {
    const binding = BindingRecordSchema.parse(input);

    const existingActiveForOpenId = this.db
      .query<
        {
          correlation_id: string;
          task_id: string;
          open_id: string;
          state: "awaiting_human_reply" | "reply_received" | "expired";
          created_at: string;
          expires_at: string;
        },
        [string]
      >(
        `SELECT correlation_id, task_id, open_id, state, created_at, expires_at
         FROM correlation_bindings
         WHERE open_id = ? AND state = 'awaiting_human_reply'`
      )
      .all(binding.openId)
      .map((row) => toBindingRecord(row));

    const activeRecords = existingActiveForOpenId.filter(
      (record) => record.correlationId !== binding.correlationId
    );

    if (binding.state === "awaiting_human_reply") {
      activeRecords.push(binding);
    }

    assertSingleActiveAwaitingHumanTask(activeRecords);

    this.db
      .query(
        `INSERT INTO correlation_bindings (
          correlation_id,
          task_id,
          open_id,
          state,
          created_at,
          expires_at,
          updated_at,
          write_actor
        )
        VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
        ON CONFLICT(correlation_id) DO UPDATE SET
          task_id = excluded.task_id,
          open_id = excluded.open_id,
          state = excluded.state,
          created_at = excluded.created_at,
          expires_at = excluded.expires_at,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          write_actor = excluded.write_actor`
      )
      .run(
        binding.correlationId,
        binding.taskId,
        binding.openId,
        binding.state,
        binding.createdAt,
        binding.expiresAt,
        BRIDGE_WRITE_ACTOR
      );
  }

  public listBindings(openId: string): BindingRecord[] {
    return this.db
      .query<
        {
          correlation_id: string;
          task_id: string;
          open_id: string;
          state: "awaiting_human_reply" | "reply_received" | "expired";
          created_at: string;
          expires_at: string;
        },
        [string]
      >(
        `SELECT correlation_id, task_id, open_id, state, created_at, expires_at
         FROM correlation_bindings
         WHERE open_id = ?
         ORDER BY created_at ASC`
      )
      .all(openId)
      .map((row) => toBindingRecord(row));
  }

  public listAwaitingPromptAnchors(openId: string): AwaitingPromptAnchor[] {
    return this.db
      .query<
        {
          open_id: string;
          provider_message_id: string;
          correlation_id: string;
        },
        [string]
      >(
        `SELECT open_id, provider_message_id, correlation_id
         FROM outbound_delivery_ledger
         WHERE open_id = ?
           AND event_type = 'task.awaiting_human_reply'
           AND provider_message_id IS NOT NULL
           AND correlation_id IS NOT NULL
         ORDER BY created_at DESC`
      )
      .all(openId)
      .map((row) => ({
        openId: row.open_id,
        providerMessageId: row.provider_message_id,
        correlationId: row.correlation_id
      }));
  }

  public upsertResolvedReply(entry: ResolvedReplyLedgerEntry): void {
    const ledger = ResolvedReplyLedgerEntrySchema.parse(entry);

    this.markDedupeKeySeen(ledger.dedupeKey);

    this.db
      .query(
        `INSERT INTO resolved_reply_ledger (
          correlation_id,
          state,
          dedupe_key,
          open_id,
          reply_json,
          rejection_json,
          created_at,
          updated_at,
          write_actor
        )
        VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
        ON CONFLICT(correlation_id) DO UPDATE SET
          state = excluded.state,
          dedupe_key = excluded.dedupe_key,
          open_id = excluded.open_id,
          reply_json = excluded.reply_json,
          rejection_json = excluded.rejection_json,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          write_actor = excluded.write_actor`
      )
      .run(
        ledger.correlationId,
        ledger.state,
        ledger.dedupeKey,
        ledger.openId,
        ledger.state === "accepted" ? jsonStringify(ledger.reply) : null,
        ledger.state === "rejected" ? jsonStringify(ledger.rejection) : null,
        BRIDGE_WRITE_ACTOR
      );
  }

  public getResolvedReplyByCorrelation(correlationId: string): ResolvedReplyLedgerEntry | null {
    const row = this.db
      .query<
        {
          correlation_id: string;
          state: "accepted" | "rejected";
          dedupe_key: string;
          open_id: string;
          reply_json: string | null;
          rejection_json: string | null;
        },
        [string]
      >(
        `SELECT correlation_id, state, dedupe_key, open_id, reply_json, rejection_json
         FROM resolved_reply_ledger
         WHERE correlation_id = ?`
      )
      .get(correlationId);

    if (!row) {
      return null;
    }

    return toResolvedReplyLedgerEntry(row);
  }

  public hasSeenDedupeKey(dedupeKey: string): boolean {
    const row = this.db
      .query<{ dedupe_key: string }, [string]>(
        `SELECT dedupe_key
         FROM seen_dedupe_keys
         WHERE dedupe_key = ?`
      )
      .get(dedupeKey);

    return row !== null;
  }

  public markDedupeKeySeen(dedupeKey: string): void {
    this.db
      .query(
        `INSERT OR IGNORE INTO seen_dedupe_keys (
          dedupe_key,
          created_at
        )
        VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
      )
      .run(dedupeKey);
  }

  public upsertRejection(correlationId: string, rejection: object): void {
    const parsed = RejectionRecordSchema.parse(rejection);

    this.upsertResolvedReply({
      correlationId,
      state: "rejected",
      dedupeKey: parsed.dedupeKey,
      openId: parsed.openId,
      rejection: parsed
    });
  }

  public getRejectionByCorrelation(correlationId: string): object | null {
    const ledger = this.getResolvedReplyByCorrelation(correlationId);
    if (!ledger || ledger.state !== "rejected") {
      return null;
    }

    return ledger.rejection;
  }

  public expireBindings(nowIsoTimestamp: string): number {
    const result = this.db
      .query(
        `UPDATE correlation_bindings
         SET state = 'expired',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE state = 'awaiting_human_reply' AND expires_at <= ?`
      )
      .run(nowIsoTimestamp);

    return result.changes;
  }

  public insertOutboundDelivery(input: OutboundDeliveryLedgerEntry): boolean {
    const ledger = OutboundDeliveryLedgerEntrySchema.parse(input);
    const result = this.db
      .query(
        `INSERT OR IGNORE INTO outbound_delivery_ledger (
          delivery_id,
          dedupe_key,
          event_type,
          task_id,
          open_id,
          correlation_id,
          state,
          attempt_count,
          provider_message_id,
          next_retry_at,
          last_error,
          payload_json,
          created_at,
          expires_at,
          updated_at,
          write_actor
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)`
      )
      .run(
        ledger.deliveryId,
        ledger.dedupeKey,
        ledger.eventType,
        ledger.taskId,
        ledger.openId,
        ledger.correlationId ?? null,
        ledger.state,
        ledger.attemptCount,
        ledger.providerMessageId ?? null,
        ledger.nextRetryAt ?? null,
        ledger.lastError ?? null,
        jsonStringify(ledger.payload),
        ledger.createdAt,
        ledger.expiresAt,
        BRIDGE_WRITE_ACTOR
      );

    return result.changes > 0;
  }

  public recordOutboundDeliveryAttempt(input: OutboundDeliveryLedgerEntry): void {
    const ledger = OutboundDeliveryLedgerEntrySchema.parse(input);
    const inserted = this.insertOutboundDelivery(ledger);
    if (inserted) {
      return;
    }

    this.db
      .query(
        `UPDATE outbound_delivery_ledger
         SET state = ?,
             attempt_count = ?,
             provider_message_id = ?,
             next_retry_at = ?,
             last_error = ?,
             payload_json = ?,
             expires_at = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             write_actor = ?
         WHERE delivery_id = ?`
      )
      .run(
        ledger.state,
        ledger.attemptCount,
        ledger.providerMessageId ?? null,
        ledger.nextRetryAt ?? null,
        ledger.lastError ?? null,
        jsonStringify(ledger.payload),
        ledger.expiresAt,
        BRIDGE_WRITE_ACTOR,
        ledger.deliveryId
      );
  }

  public getOutboundDeliveryById(deliveryId: string): OutboundDeliveryLedgerEntry | null {
    const row = this.db
      .query<
        {
          delivery_id: string;
          dedupe_key: string;
          event_type: string;
          task_id: string;
          open_id: string;
          correlation_id: string | null;
          state: "pending" | "processing" | "delivered" | "failed";
          attempt_count: number;
          provider_message_id: string | null;
          next_retry_at: string | null;
          last_error: string | null;
          payload_json: string;
          created_at: string;
          expires_at: string;
        },
        [string]
      >(
        `SELECT delivery_id, dedupe_key, event_type, task_id, open_id, correlation_id, state, attempt_count,
                provider_message_id, next_retry_at, last_error, payload_json, created_at, expires_at
         FROM outbound_delivery_ledger
         WHERE delivery_id = ?`
      )
      .get(deliveryId);

    if (!row) {
      return null;
    }

    return OutboundDeliveryLedgerEntrySchema.parse({
      deliveryId: row.delivery_id,
      dedupeKey: row.dedupe_key,
      eventType: row.event_type,
      taskId: row.task_id,
      openId: row.open_id,
      correlationId: row.correlation_id ?? undefined,
      state: row.state,
      attemptCount: row.attempt_count,
      providerMessageId: row.provider_message_id ?? undefined,
      nextRetryAt: row.next_retry_at ?? undefined,
      lastError: row.last_error ?? undefined,
      payload: parseJsonRecord(row.payload_json),
      createdAt: row.created_at,
      expiresAt: row.expires_at
    });
  }

  public listPendingOutboundDeliveries(nowIso: string): OutboundDeliveryLedgerEntry[] {
    return this.db
      .query<
        {
          delivery_id: string;
          dedupe_key: string;
          event_type: string;
          task_id: string;
          open_id: string;
          correlation_id: string | null;
          state: "pending" | "processing" | "delivered" | "failed";
          attempt_count: number;
          provider_message_id: string | null;
          next_retry_at: string | null;
          last_error: string | null;
          payload_json: string;
          created_at: string;
          expires_at: string;
        },
        [string]
      >(
        `SELECT delivery_id, dedupe_key, event_type, task_id, open_id, correlation_id, state, attempt_count,
                provider_message_id, next_retry_at, last_error, payload_json, created_at, expires_at
         FROM outbound_delivery_ledger
         WHERE state IN ('pending', 'failed')
           AND (next_retry_at IS NULL OR next_retry_at <= ?)`,
      )
      .all(nowIso)
      .map((row) =>
        OutboundDeliveryLedgerEntrySchema.parse({
          deliveryId: row.delivery_id,
          dedupeKey: row.dedupe_key,
          eventType: row.event_type,
          taskId: row.task_id,
          openId: row.open_id,
          correlationId: row.correlation_id ?? undefined,
          state: row.state,
          attemptCount: row.attempt_count,
          providerMessageId: row.provider_message_id ?? undefined,
          nextRetryAt: row.next_retry_at ?? undefined,
          lastError: row.last_error ?? undefined,
          payload: parseJsonRecord(row.payload_json),
          createdAt: row.created_at,
          expiresAt: row.expires_at
        })
      );
  }

  public markOutboundDeliveryProcessing(deliveryId: string): void {
    this.db
      .query(
        `UPDATE outbound_delivery_ledger
         SET state = 'processing',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             write_actor = ?
         WHERE delivery_id = ? AND state IN ('pending', 'failed')`
      )
      .run(BRIDGE_WRITE_ACTOR, deliveryId);
  }

  public upsertInboundEvent(input: InboundEventLedgerEntry): boolean {
    const event = InboundEventLedgerEntrySchema.parse(input);

    const result = this.db
      .query(
        `INSERT OR IGNORE INTO inbound_event_ledger (
          ingress_id,
          dedupe_key,
          event_type,
          open_id,
          received_at,
          message_id,
          action_tag,
          signature,
          payload_json,
          processed_at,
          expires_at,
          created_at,
          write_actor
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        event.ingressId,
        event.dedupeKey,
        event.eventType,
        event.openId,
        event.receivedAt,
        event.messageId ?? null,
        event.actionTag ?? null,
        event.signature,
        jsonStringify(event.payload),
        event.processedAt ?? null,
        event.expiresAt,
        event.createdAt,
        BRIDGE_WRITE_ACTOR
      );

    return result.changes > 0;
  }

  public cleanupExpiredLedger(nowIsoTimestamp: string): { outboundDeleted: number; inboundDeleted: number } {
    const outboundDeleted = this.db
      .query("DELETE FROM outbound_delivery_ledger WHERE expires_at <= ?")
      .run(nowIsoTimestamp).changes;
    const inboundDeleted = this.db
      .query("DELETE FROM inbound_event_ledger WHERE expires_at <= ?")
      .run(nowIsoTimestamp).changes;

    return { outboundDeleted, inboundDeleted };
  }
}

export const createSqliteBridgeRepositories = (db: StorageDriver): SqliteBridgeRepositories => {
  return new SqliteBridgeRepositories(db);
};
