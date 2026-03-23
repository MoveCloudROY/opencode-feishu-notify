import { BRIDGE_WRITE_ACTOR } from "./contracts.js";

export type SqliteMigration = {
  version: number;
  description: string;
  sql: string;
};

export const SQLITE_MIGRATIONS: readonly SqliteMigration[] = [
  {
    version: 1,
    description: "initialize bridge persistence tables",
    sql: `
      CREATE TABLE IF NOT EXISTS bridge_schema_migrations (
        version INTEGER PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS correlation_bindings (
        correlation_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        open_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('awaiting_human_reply', 'reply_received', 'expired')),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        write_actor TEXT NOT NULL CHECK (write_actor = '${BRIDGE_WRITE_ACTOR}')
      );

      CREATE INDEX IF NOT EXISTS idx_correlation_bindings_open_id
        ON correlation_bindings(open_id);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_awaiting_binding_per_open_id
        ON correlation_bindings(open_id)
        WHERE state = 'awaiting_human_reply';

      CREATE TABLE IF NOT EXISTS outbound_delivery_ledger (
        delivery_id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        event_type TEXT NOT NULL,
        task_id TEXT NOT NULL,
        open_id TEXT NOT NULL,
        correlation_id TEXT,
        state TEXT NOT NULL CHECK (state IN ('pending', 'processing', 'delivered', 'failed')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        provider_message_id TEXT,
        next_retry_at TEXT,
        last_error TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        write_actor TEXT NOT NULL CHECK (write_actor = '${BRIDGE_WRITE_ACTOR}')
      );

      CREATE INDEX IF NOT EXISTS idx_outbound_delivery_open_id_state
        ON outbound_delivery_ledger(open_id, state);

      CREATE INDEX IF NOT EXISTS idx_outbound_delivery_expiry
        ON outbound_delivery_ledger(expires_at);

      CREATE TABLE IF NOT EXISTS inbound_event_ledger (
        ingress_id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        event_type TEXT NOT NULL CHECK (event_type IN ('im.message.receive_v1', 'card.action.trigger')),
        open_id TEXT NOT NULL,
        received_at TEXT NOT NULL,
        message_id TEXT,
        action_tag TEXT,
        signature TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        processed_at TEXT,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        write_actor TEXT NOT NULL CHECK (write_actor = '${BRIDGE_WRITE_ACTOR}')
      );

      CREATE INDEX IF NOT EXISTS idx_inbound_event_open_id
        ON inbound_event_ledger(open_id);

      CREATE INDEX IF NOT EXISTS idx_inbound_event_expiry
        ON inbound_event_ledger(expires_at);
    `
  },
  {
    version: 2,
    description: "persist resolved reply ledger and dedupe keys",
    sql: `
      CREATE TABLE IF NOT EXISTS resolved_reply_ledger (
        correlation_id TEXT PRIMARY KEY,
        state TEXT NOT NULL CHECK (state IN ('accepted', 'rejected')),
        dedupe_key TEXT NOT NULL,
        open_id TEXT NOT NULL,
        reply_json TEXT,
        rejection_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        write_actor TEXT NOT NULL CHECK (write_actor = '${BRIDGE_WRITE_ACTOR}')
      );

      CREATE INDEX IF NOT EXISTS idx_resolved_reply_ledger_dedupe
        ON resolved_reply_ledger(dedupe_key);

      CREATE TABLE IF NOT EXISTS seen_dedupe_keys (
        dedupe_key TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );
    `
  },
  {
    version: 3,
    description: "persist test sessions and authorization results",
    sql: `
      CREATE TABLE IF NOT EXISTS test_sessions (
        session_id TEXT PRIMARY KEY,
        open_id TEXT NOT NULL,
        task_id TEXT,
        correlation_id TEXT,
        state TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER,
        last_provider_message_id TEXT
      );

      CREATE TABLE IF NOT EXISTS authorization_results (
        session_id TEXT PRIMARY KEY,
        decision TEXT NOT NULL CHECK (decision IN ('approve', 'reject')),
        decided_at INTEGER NOT NULL
      );
    `
  }
];
