import { assertSingleActiveAwaitingHumanTask } from "@feishu-opencode/shared";

import {
  BRIDGE_WRITE_ACTOR,
  BindingRecordSchema,
  InboundEventLedgerEntrySchema,
  OutboundDeliveryLedgerEntrySchema,
  type BindingRecord,
  type InboundEventLedgerEntry,
  type OutboundDeliveryLedgerEntry
} from "./contracts.js";
import type { StorageDriver } from "./driver-port.js";
import type { AwaitingPromptAnchor } from "../services/reply-resolution/reply-resolution-service.js";

const jsonStringify = (value: Record<string, unknown>): string => JSON.stringify(value);

const parseJsonRecord = (raw: string): Record<string, unknown> => {
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }

  return parsed as Record<string, unknown>;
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

export class SqliteBridgeRepositories {
  public constructor(private readonly db: StorageDriver) {}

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
