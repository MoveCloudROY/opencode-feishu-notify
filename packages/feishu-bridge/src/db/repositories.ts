import { assertSingleActiveAwaitingHumanTask } from "@feishu-opencode/shared";
import type { Database } from "bun:sqlite";

import {
  BRIDGE_WRITE_ACTOR,
  BindingRecordSchema,
  InboundEventLedgerEntrySchema,
  OutboundDeliveryLedgerEntrySchema,
  type BindingRecord,
  type InboundEventLedgerEntry,
  type OutboundDeliveryLedgerEntry
} from "./contracts.js";

const jsonStringify = (value: Record<string, unknown>): string => JSON.stringify(value);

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

export class SqliteBridgeRepositories {
  public constructor(private readonly db: Database) {}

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
          next_retry_at,
          last_error,
          payload_json,
          created_at,
          expires_at,
          updated_at,
          write_actor
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)`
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
        ledger.nextRetryAt ?? null,
        ledger.lastError ?? null,
        jsonStringify(ledger.payload),
        ledger.createdAt,
        ledger.expiresAt,
        BRIDGE_WRITE_ACTOR
      );

    return result.changes > 0;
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

export const createSqliteBridgeRepositories = (db: Database): SqliteBridgeRepositories => {
  return new SqliteBridgeRepositories(db);
};
