#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/db/adapters/node-adapter.ts
import BetterSqlite3 from "better-sqlite3";
var init_node_adapter = __esm({
  "src/db/adapters/node-adapter.ts"() {
    "use strict";
  }
});

// src/db/contracts.ts
import { z as z2 } from "zod";
var BRIDGE_WRITE_ACTOR, BindingStateSchema, DeliveryStateSchema, JsonObjectSchema, OutboundDeliveryLedgerEntrySchema, InboundEventLedgerEntrySchema, BindingRecordSchema, ResolvedReplyAcceptedLedgerEntrySchema, ResolvedReplyRejectedLedgerEntrySchema, ResolvedReplyLedgerEntrySchema;
var init_contracts = __esm({
  "src/db/contracts.ts"() {
    "use strict";
    BRIDGE_WRITE_ACTOR = "feishu-bridge";
    BindingStateSchema = z2.enum(["awaiting_human_reply", "reply_received", "expired"]);
    DeliveryStateSchema = z2.enum(["pending", "processing", "delivered", "failed"]);
    JsonObjectSchema = z2.record(z2.string(), z2.unknown());
    OutboundDeliveryLedgerEntrySchema = z2.object({
      deliveryId: z2.string().min(1),
      dedupeKey: z2.string().min(1),
      eventType: z2.string().min(1),
      taskId: z2.string().min(1),
      openId: z2.string().min(1),
      correlationId: z2.string().min(1).optional(),
      state: DeliveryStateSchema.default("pending"),
      attemptCount: z2.number().int().nonnegative().default(0),
      providerMessageId: z2.string().min(1).optional(),
      nextRetryAt: z2.string().datetime().optional(),
      lastError: z2.string().min(1).optional(),
      payload: z2.record(z2.string(), z2.unknown()).default({}),
      createdAt: z2.string().datetime(),
      expiresAt: z2.string().datetime()
    });
    InboundEventLedgerEntrySchema = z2.object({
      ingressId: z2.string().min(1),
      dedupeKey: z2.string().min(1),
      eventType: z2.string().min(1),
      openId: z2.string().min(1),
      receivedAt: z2.string().datetime(),
      messageId: z2.string().min(1).optional(),
      actionTag: z2.string().min(1).optional(),
      signature: z2.string().min(1),
      payload: z2.record(z2.string(), z2.unknown()).default({}),
      processedAt: z2.string().datetime().optional(),
      expiresAt: z2.string().datetime(),
      createdAt: z2.string().datetime()
    });
    BindingRecordSchema = z2.object({
      correlationId: z2.string().min(1),
      taskId: z2.string().min(1),
      openId: z2.string().min(1),
      state: BindingStateSchema,
      createdAt: z2.string().datetime(),
      expiresAt: z2.string().datetime()
    });
    ResolvedReplyAcceptedLedgerEntrySchema = z2.object({
      correlationId: z2.string().min(1),
      state: z2.literal("accepted"),
      dedupeKey: z2.string().min(1),
      openId: z2.string().min(1),
      reply: JsonObjectSchema
    });
    ResolvedReplyRejectedLedgerEntrySchema = z2.object({
      correlationId: z2.string().min(1),
      state: z2.literal("rejected"),
      dedupeKey: z2.string().min(1),
      openId: z2.string().min(1),
      rejection: JsonObjectSchema
    });
    ResolvedReplyLedgerEntrySchema = z2.discriminatedUnion("state", [
      ResolvedReplyAcceptedLedgerEntrySchema,
      ResolvedReplyRejectedLedgerEntrySchema
    ]);
  }
});

// src/db/migrations.ts
var SQLITE_MIGRATIONS;
var init_migrations = __esm({
  "src/db/migrations.ts"() {
    "use strict";
    init_contracts();
    SQLITE_MIGRATIONS = [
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
      }
    ];
  }
});

// src/db/sqlite.ts
import { mkdir } from "fs/promises";
import { dirname } from "path";
var SQLITE_TIMESTAMP, applyPragmas, ensureMigrationTable, getAppliedMigrationVersions, applyMigrations, prepareSqliteDatabase;
var init_sqlite = __esm({
  "src/db/sqlite.ts"() {
    "use strict";
    init_node_adapter();
    init_migrations();
    SQLITE_TIMESTAMP = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
    applyPragmas = (db) => {
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA synchronous = NORMAL;");
      db.exec("PRAGMA foreign_keys = ON;");
    };
    ensureMigrationTable = (db) => {
      db.exec(`
    CREATE TABLE IF NOT EXISTS bridge_schema_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
    };
    getAppliedMigrationVersions = (db) => {
      const rows = db.query("SELECT version FROM bridge_schema_migrations").all();
      return new Set(rows.map((row) => row.version));
    };
    applyMigrations = (db) => {
      ensureMigrationTable(db);
      const applied = getAppliedMigrationVersions(db);
      for (const migration of SQLITE_MIGRATIONS) {
        if (applied.has(migration.version)) {
          continue;
        }
        db.transaction(() => {
          db.exec(migration.sql);
          db.query("INSERT INTO bridge_schema_migrations (version, description, applied_at) VALUES (?, ?, " + SQLITE_TIMESTAMP + ")").run(migration.version, migration.description);
        })();
      }
    };
    prepareSqliteDatabase = (db) => {
      applyPragmas(db);
      applyMigrations(db);
      return db;
    };
  }
});

// src/services/reply-resolution/reply-resolution-service.ts
import { z as z3 } from "zod";
var AwaitingPromptAnchorSchema, NormalizedResolvedReplySchema, asIso, correlationIdFromBody, findSingleActiveBinding, getAnchorCorrelationCandidates, createReplyResolutionService;
var init_reply_resolution_service = __esm({
  "src/services/reply-resolution/reply-resolution-service.ts"() {
    "use strict";
    AwaitingPromptAnchorSchema = z3.object({
      openId: z3.string().min(1),
      providerMessageId: z3.string().min(1),
      correlationId: z3.string().min(1)
    });
    NormalizedResolvedReplySchema = z3.object({
      sourceEventType: z3.union([
        z3.literal("im.message.receive_v1"),
        z3.literal("card.action.trigger")
      ]),
      dedupeKey: z3.string().min(1),
      openId: z3.string().min(1),
      taskId: z3.string().min(1),
      correlationId: z3.string().min(1),
      receivedAt: z3.string().datetime(),
      messageId: z3.string().min(1).optional(),
      actionTag: z3.string().min(1).optional(),
      replyText: z3.string().min(1).optional(),
      body: z3.record(z3.string(), z3.unknown()).default({})
    });
    asIso = (date) => date.toISOString();
    correlationIdFromBody = (body) => {
      const value = body.correlationId;
      return typeof value === "string" && value.length > 0 ? value : null;
    };
    findSingleActiveBinding = (bindings, nowIso) => {
      const active = bindings.filter((binding2) => binding2.state === "awaiting_human_reply");
      if (active.length === 0) {
        return { status: "none" };
      }
      if (active.length > 1) {
        return { status: "multiple" };
      }
      const [binding] = active;
      if (!binding) {
        return { status: "none" };
      }
      if (binding.expiresAt <= nowIso) {
        return { status: "expired", binding };
      }
      return { status: "single", binding };
    };
    getAnchorCorrelationCandidates = (anchors, messageId) => {
      if (!messageId) {
        return [];
      }
      return anchors.filter((anchor) => anchor.providerMessageId === messageId).map((anchor) => anchor.correlationId);
    };
    createReplyResolutionService = (deps) => {
      const now = deps.now ?? (() => /* @__PURE__ */ new Date());
      const buildRejection = (base, correlationId) => {
        const rejection = {
          status: "rejected",
          ...base
        };
        if (correlationId) {
          deps.store.upsertRejection(correlationId, rejection);
        }
        return rejection;
      };
      return {
        consumeNormalizedReply(input) {
          const reply = input;
          if (deps.store.hasSeenDedupeKey(reply.dedupeKey)) {
            return buildRejection({
              reason: "duplicate_reply",
              openId: reply.openId,
              dedupeKey: reply.dedupeKey,
              receivedAt: reply.receivedAt,
              continueWaiting: true
            });
          }
          deps.store.markDedupeKeySeen(reply.dedupeKey);
          const bindings = deps.store.listBindings(reply.openId);
          const nowIso = reply.receivedAt;
          const activeBinding = findSingleActiveBinding(bindings, nowIso);
          if (activeBinding.status === "none") {
            return buildRejection({
              reason: "stale_no_active_binding",
              openId: reply.openId,
              dedupeKey: reply.dedupeKey,
              receivedAt: reply.receivedAt,
              continueWaiting: true
            });
          }
          if (activeBinding.status === "multiple") {
            return buildRejection({
              reason: "ambiguous_multiple_active_bindings",
              openId: reply.openId,
              dedupeKey: reply.dedupeKey,
              receivedAt: reply.receivedAt,
              continueWaiting: true
            });
          }
          if (activeBinding.status === "expired") {
            deps.store.upsertBinding({
              ...activeBinding.binding,
              state: "expired"
            });
            return buildRejection(
              {
                reason: "stale_binding_expired",
                openId: reply.openId,
                dedupeKey: reply.dedupeKey,
                receivedAt: reply.receivedAt,
                continueWaiting: true
              },
              activeBinding.binding.correlationId
            );
          }
          const active = activeBinding.binding;
          const anchors = deps.store.listAwaitingPromptAnchors(reply.openId);
          const correlationCandidates = /* @__PURE__ */ new Set();
          const bodyCorrelationId = correlationIdFromBody(reply.body);
          if (bodyCorrelationId) {
            correlationCandidates.add(bodyCorrelationId);
          }
          for (const candidate of getAnchorCorrelationCandidates(anchors, reply.messageId)) {
            correlationCandidates.add(candidate);
          }
          if (correlationCandidates.size > 1) {
            return buildRejection(
              {
                reason: "ambiguous_anchor_mapping",
                openId: reply.openId,
                dedupeKey: reply.dedupeKey,
                receivedAt: reply.receivedAt,
                continueWaiting: true
              },
              active.correlationId
            );
          }
          const anchoredCorrelationId = [...correlationCandidates][0];
          if (anchoredCorrelationId && anchoredCorrelationId !== active.correlationId) {
            return buildRejection(
              {
                reason: "stale_correlation_mismatch",
                openId: reply.openId,
                dedupeKey: reply.dedupeKey,
                receivedAt: reply.receivedAt,
                continueWaiting: true
              },
              active.correlationId
            );
          }
          const resolvedReply = NormalizedResolvedReplySchema.parse({
            ...reply,
            taskId: active.taskId,
            correlationId: active.correlationId
          });
          deps.store.upsertBinding({
            ...active,
            state: "reply_received"
          });
          deps.store.upsertResolvedReply(active.correlationId, resolvedReply);
          return {
            status: "accepted",
            resolvedReply
          };
        },
        pollResolvedReply(input) {
          const nowIso = input.nowIso ?? asIso(now());
          const resolved = deps.store.getResolvedReply(input.correlationId);
          if (resolved) {
            return {
              status: "success",
              reply: resolved
            };
          }
          const rejection = deps.store.getRejection(input.correlationId);
          if (rejection) {
            return {
              status: "rejected",
              rejection
            };
          }
          const bindings = deps.store.listBindings(input.openId);
          const targetBinding = bindings.find((binding) => binding.correlationId === input.correlationId);
          if (!targetBinding || targetBinding.state !== "awaiting_human_reply") {
            return {
              status: "expired",
              reason: "binding_not_active"
            };
          }
          if (targetBinding.expiresAt <= nowIso) {
            deps.store.upsertBinding({
              ...targetBinding,
              state: "expired"
            });
            return {
              status: "expired",
              reason: "binding_expired"
            };
          }
          return {
            status: "pending"
          };
        }
      };
    };
  }
});

// src/services/reply-resolution/runtime-seams.ts
var runtime_seams_exports = {};
__export(runtime_seams_exports, {
  createBridgeReplyResolutionRuntime: () => createBridgeReplyResolutionRuntime
});
var createBridgeReplyResolutionRuntime;
var init_runtime_seams = __esm({
  "src/services/reply-resolution/runtime-seams.ts"() {
    "use strict";
    init_reply_resolution_service();
    createBridgeReplyResolutionRuntime = (deps) => {
      const service = createReplyResolutionService({
        store: {
          listBindings: (openId) => deps.repositories.listBindings(openId),
          upsertBinding: (binding) => deps.repositories.upsertBinding(binding),
          listAwaitingPromptAnchors: (openId) => deps.repositories.listAwaitingPromptAnchors(openId),
          hasSeenDedupeKey: (dedupeKey) => deps.repositories.hasSeenDedupeKey(dedupeKey),
          markDedupeKeySeen: (dedupeKey) => deps.repositories.markDedupeKeySeen(dedupeKey),
          getResolvedReply: (correlationId) => {
            const entry = deps.repositories.getResolvedReplyByCorrelation(correlationId);
            if (!entry || entry.state !== "accepted") {
              return null;
            }
            return NormalizedResolvedReplySchema.parse(entry.reply);
          },
          upsertResolvedReply: (correlationId, reply) => {
            deps.repositories.upsertResolvedReply({
              correlationId,
              state: "accepted",
              dedupeKey: reply.dedupeKey,
              openId: reply.openId,
              reply
            });
          },
          getRejection: (correlationId) => {
            const rejection = deps.repositories.getRejectionByCorrelation(correlationId);
            if (!rejection) {
              return null;
            }
            return rejection;
          },
          upsertRejection: (correlationId, rejection) => deps.repositories.upsertRejection(correlationId, rejection)
        },
        now: deps.now
      });
      return {
        consumeNormalizedReply: service.consumeNormalizedReply,
        pollResolvedReply: service.pollResolvedReply
      };
    };
  }
});

// src/services/reply-resolution/index.ts
var init_reply_resolution = __esm({
  "src/services/reply-resolution/index.ts"() {
    "use strict";
    init_reply_resolution_service();
    init_runtime_seams();
  }
});

// ../shared/src/v1/contracts.ts
import { z as z4 } from "zod";
var V1_DOMAIN_EVENT_TYPES, V1DomainEventTypeSchema, V1_DELIVERY_STATES, V1DeliveryStateSchema, V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES, V1SupportedInboundFeishuEventTypeSchema, CorrelationRecordSchema, V1DomainEventSchema, InboundFeishuEventSchema, assertSingleActiveAwaitingHumanTask;
var init_contracts2 = __esm({
  "../shared/src/v1/contracts.ts"() {
    "use strict";
    V1_DOMAIN_EVENT_TYPES = [
      "task.completed",
      "task.interrupted",
      "task.awaiting_human_reply",
      "task.reply_received"
    ];
    V1DomainEventTypeSchema = z4.enum(V1_DOMAIN_EVENT_TYPES);
    V1_DELIVERY_STATES = [
      "pending",
      "processing",
      "delivered",
      "failed"
    ];
    V1DeliveryStateSchema = z4.enum(V1_DELIVERY_STATES);
    V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES = [
      "im.message.receive_v1",
      "card.action.trigger"
    ];
    V1SupportedInboundFeishuEventTypeSchema = z4.enum(
      V1_SUPPORTED_INBOUND_FEISHU_EVENT_TYPES
    );
    CorrelationRecordSchema = z4.object({
      correlationId: z4.string().min(1),
      taskId: z4.string().min(1),
      openId: z4.string().min(1),
      state: z4.enum(["awaiting_human_reply", "reply_received", "expired"]),
      createdAt: z4.string().datetime(),
      expiresAt: z4.string().datetime()
    });
    V1DomainEventSchema = z4.object({
      type: V1DomainEventTypeSchema,
      taskId: z4.string().min(1),
      openId: z4.string().min(1),
      occurredAt: z4.string().datetime(),
      correlationId: z4.string().min(1).optional(),
      payload: z4.record(z4.string(), z4.unknown()).default({})
    });
    InboundFeishuEventSchema = z4.object({
      eventType: V1SupportedInboundFeishuEventTypeSchema,
      openId: z4.string().min(1),
      receivedAt: z4.string().datetime(),
      messageId: z4.string().min(1).optional(),
      actionTag: z4.string().min(1).optional(),
      body: z4.record(z4.string(), z4.unknown()).default({})
    });
    assertSingleActiveAwaitingHumanTask = (records) => {
      const activeAwaitingCountByOpenId = /* @__PURE__ */ new Map();
      for (const record of records) {
        if (record.state !== "awaiting_human_reply") {
          continue;
        }
        activeAwaitingCountByOpenId.set(
          record.openId,
          (activeAwaitingCountByOpenId.get(record.openId) ?? 0) + 1
        );
      }
      for (const [openId, activeAwaitingCount] of activeAwaitingCountByOpenId) {
        if (activeAwaitingCount > 1) {
          throw new Error(
            `Only one active awaiting-human task is allowed per user in v1. open_id=${openId}`
          );
        }
      }
    };
  }
});

// ../shared/src/v1/fixtures.ts
var V1_FIXTURE_TIMESTAMPS, OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES, EXPECTED_V1_DOMAIN_EVENT_FIXTURES, CORRELATION_RECORD_FIXTURES, INBOUND_FEISHU_EVENT_FIXTURES;
var init_fixtures = __esm({
  "../shared/src/v1/fixtures.ts"() {
    "use strict";
    V1_FIXTURE_TIMESTAMPS = {
      observedAt: "2026-03-21T08:00:00.000Z",
      receivedAt: "2026-03-21T08:00:05.000Z",
      createdAt: "2026-03-21T08:00:10.000Z",
      expiresAt: "2026-03-21T08:30:10.000Z"
    };
    OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES = [
      {
        taskId: "task-completed",
        openId: "ou_123",
        status: "completed",
        observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { summary: "done" }
      },
      {
        taskId: "task-interrupted",
        openId: "ou_123",
        status: "interrupted",
        observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { reason: "cancelled" }
      },
      {
        taskId: "task-awaiting",
        openId: "ou_123",
        status: "awaiting_human_reply",
        correlationId: "corr-awaiting-1",
        observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { prompt: "Need confirmation" }
      },
      {
        taskId: "task-reply",
        openId: "ou_123",
        status: "reply_received",
        correlationId: "corr-awaiting-1",
        observedAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { replyText: "approved" }
      }
    ];
    EXPECTED_V1_DOMAIN_EVENT_FIXTURES = [
      {
        type: "task.completed",
        taskId: "task-completed",
        openId: "ou_123",
        occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { summary: "done" }
      },
      {
        type: "task.interrupted",
        taskId: "task-interrupted",
        openId: "ou_123",
        occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { reason: "cancelled" }
      },
      {
        type: "task.awaiting_human_reply",
        taskId: "task-awaiting",
        openId: "ou_123",
        correlationId: "corr-awaiting-1",
        occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { prompt: "Need confirmation" }
      },
      {
        type: "task.reply_received",
        taskId: "task-reply",
        openId: "ou_123",
        correlationId: "corr-awaiting-1",
        occurredAt: V1_FIXTURE_TIMESTAMPS.observedAt,
        payload: { replyText: "approved" }
      }
    ];
    CORRELATION_RECORD_FIXTURES = [
      {
        correlationId: "corr-awaiting-1",
        taskId: "task-awaiting",
        openId: "ou_123",
        state: "awaiting_human_reply",
        createdAt: V1_FIXTURE_TIMESTAMPS.createdAt,
        expiresAt: V1_FIXTURE_TIMESTAMPS.expiresAt
      },
      {
        correlationId: "corr-awaiting-1",
        taskId: "task-awaiting",
        openId: "ou_123",
        state: "reply_received",
        createdAt: V1_FIXTURE_TIMESTAMPS.createdAt,
        expiresAt: V1_FIXTURE_TIMESTAMPS.expiresAt
      }
    ];
    INBOUND_FEISHU_EVENT_FIXTURES = [
      {
        eventType: "im.message.receive_v1",
        openId: "ou_123",
        receivedAt: V1_FIXTURE_TIMESTAMPS.receivedAt,
        messageId: "om_message_1",
        body: { text: "hello" }
      },
      {
        eventType: "card.action.trigger",
        openId: "ou_123",
        receivedAt: V1_FIXTURE_TIMESTAMPS.receivedAt,
        actionTag: "approve",
        body: { value: "approved" }
      }
    ];
  }
});

// ../shared/src/v1/state-mapping.ts
import { z as z5 } from "zod";
var OPEN_CODE_LIFECYCLE_STATUSES, OpenCodeLifecycleStatusSchema, OpenCodeLifecycleObservationSchema;
var init_state_mapping = __esm({
  "../shared/src/v1/state-mapping.ts"() {
    "use strict";
    init_contracts2();
    OPEN_CODE_LIFECYCLE_STATUSES = [
      "completed",
      "interrupted",
      "awaiting_human_reply",
      "reply_received"
    ];
    OpenCodeLifecycleStatusSchema = z5.enum(OPEN_CODE_LIFECYCLE_STATUSES);
    OpenCodeLifecycleObservationSchema = z5.object({
      taskId: z5.string().min(1),
      openId: z5.string().min(1),
      status: OpenCodeLifecycleStatusSchema,
      observedAt: z5.string().datetime(),
      correlationId: z5.string().min(1).optional(),
      payload: z5.record(z5.string(), z5.unknown()).default({})
    });
  }
});

// ../shared/src/index.ts
import { z as z6 } from "zod";
var WorkspaceSurfaceSchema;
var init_src = __esm({
  "../shared/src/index.ts"() {
    "use strict";
    init_contracts2();
    init_fixtures();
    init_state_mapping();
    WorkspaceSurfaceSchema = z6.object({
      source: z6.enum(["opencode-plugin", "feishu-bridge"])
    });
  }
});

// src/services/inbound/normalize-inbound-event.ts
import { z as z7 } from "zod";
var recordOfUnknownSchema, stringOrUndefined, asRecord, lookup, NormalizedInboundReplySchema, parseMessageBody, computeInboundDedupeKey, normalizeTextReply, normalizeCardAction, normalizeInboundEventFromLongConnectionPayload;
var init_normalize_inbound_event = __esm({
  "src/services/inbound/normalize-inbound-event.ts"() {
    "use strict";
    init_src();
    recordOfUnknownSchema = z7.record(z7.string(), z7.unknown());
    stringOrUndefined = (value) => {
      return typeof value === "string" && value.length > 0 ? value : void 0;
    };
    asRecord = (value) => {
      const parsed = recordOfUnknownSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    };
    lookup = (root, path) => {
      let current = root;
      for (const key of path) {
        const currentRecord = asRecord(current);
        if (!currentRecord) {
          return void 0;
        }
        current = currentRecord[key];
      }
      return current;
    };
    NormalizedInboundReplySchema = z7.object({
      sourceEventType: z7.union([
        z7.literal("im.message.receive_v1"),
        z7.literal("card.action.trigger")
      ]),
      dedupeKey: z7.string().min(1),
      openId: z7.string().min(1),
      receivedAt: z7.string().datetime(),
      messageId: z7.string().min(1).optional(),
      actionTag: z7.string().min(1).optional(),
      replyText: z7.string().min(1).optional(),
      body: z7.record(z7.string(), z7.unknown()).default({})
    });
    parseMessageBody = (content) => {
      if (typeof content === "string") {
        try {
          const parsed = JSON.parse(content);
          const body2 = asRecord(parsed);
          if (body2) {
            return {
              body: body2,
              replyText: stringOrUndefined(body2.text)
            };
          }
        } catch {
          return {
            body: { text: content },
            replyText: content
          };
        }
      }
      const body = asRecord(content);
      if (body) {
        return {
          body,
          replyText: stringOrUndefined(body.text)
        };
      }
      return {
        body: {},
        replyText: void 0
      };
    };
    computeInboundDedupeKey = (event) => {
      if (event.messageId) {
        return `message:${event.messageId}`;
      }
      return `action:${event.openId}:${event.actionTag ?? "missing_action_tag"}`;
    };
    normalizeTextReply = (payload, receivedAt) => {
      const openId = stringOrUndefined(
        lookup(payload, ["event", "sender", "sender_id", "open_id"]) ?? lookup(payload, ["event", "sender", "open_id"]) ?? lookup(payload, ["event", "open_id"])
      );
      if (!openId) {
        return { ok: false, reason: "missing_open_id" };
      }
      const messageId = stringOrUndefined(
        lookup(payload, ["event", "message", "message_id"]) ?? lookup(payload, ["event", "message_id"])
      );
      if (!messageId) {
        return { ok: false, reason: "missing_message_id" };
      }
      const parsedBody = parseMessageBody(
        lookup(payload, ["event", "message", "content"]) ?? lookup(payload, ["event", "content"])
      );
      const parsedEvent = InboundFeishuEventSchema.safeParse({
        eventType: "im.message.receive_v1",
        openId,
        receivedAt,
        messageId,
        body: parsedBody.body
      });
      if (!parsedEvent.success) {
        return {
          ok: false,
          reason: "schema_validation_failed",
          details: parsedEvent.error.message
        };
      }
      return {
        ok: true,
        inboundEvent: parsedEvent.data,
        normalizedReply: {
          sourceEventType: "im.message.receive_v1",
          openId,
          receivedAt,
          messageId,
          replyText: parsedBody.replyText,
          body: parsedBody.body
        }
      };
    };
    normalizeCardAction = (payload, receivedAt) => {
      const openId = stringOrUndefined(
        lookup(payload, ["event", "open_id"]) ?? lookup(payload, ["event", "operator", "operator_id", "open_id"]) ?? lookup(payload, ["event", "operator", "open_id"])
      );
      if (!openId) {
        return { ok: false, reason: "missing_open_id" };
      }
      const actionTag = stringOrUndefined(lookup(payload, ["event", "action", "tag"]));
      if (!actionTag) {
        return { ok: false, reason: "missing_action_tag" };
      }
      const messageId = stringOrUndefined(
        lookup(payload, ["event", "open_message_id"]) ?? lookup(payload, ["event", "context", "open_message_id"])
      );
      const actionValue = asRecord(lookup(payload, ["event", "action", "value"])) ?? {};
      const replyText = stringOrUndefined(actionValue.replyText) ?? stringOrUndefined(actionValue.text);
      const parsedEvent = InboundFeishuEventSchema.safeParse({
        eventType: "card.action.trigger",
        openId,
        receivedAt,
        messageId,
        actionTag,
        body: actionValue
      });
      if (!parsedEvent.success) {
        return {
          ok: false,
          reason: "schema_validation_failed",
          details: parsedEvent.error.message
        };
      }
      return {
        ok: true,
        inboundEvent: parsedEvent.data,
        normalizedReply: {
          sourceEventType: "card.action.trigger",
          openId,
          receivedAt,
          messageId,
          actionTag,
          replyText,
          body: actionValue
        }
      };
    };
    normalizeInboundEventFromLongConnectionPayload = (payload, receivedAt) => {
      const receivedAtParsed = z7.string().datetime().safeParse(receivedAt);
      if (!receivedAtParsed.success) {
        return {
          ok: false,
          reason: "invalid_received_at",
          details: receivedAtParsed.error.message
        };
      }
      const root = asRecord(payload);
      if (!root) {
        return {
          ok: false,
          reason: "payload_not_object"
        };
      }
      const rawEventType = stringOrUndefined(lookup(root, ["header", "event_type"])) ?? stringOrUndefined(lookup(root, ["event_type"]));
      if (!rawEventType) {
        return { ok: false, reason: "missing_event_type" };
      }
      const eventType = V1SupportedInboundFeishuEventTypeSchema.safeParse(
        rawEventType
      );
      if (!eventType.success) {
        return { ok: false, reason: "unsupported_event_type" };
      }
      if (eventType.data === "im.message.receive_v1") {
        return normalizeTextReply(root, receivedAtParsed.data);
      }
      return normalizeCardAction(root, receivedAtParsed.data);
    };
  }
});

// src/services/inbound/index.ts
var init_inbound = __esm({
  "src/services/inbound/index.ts"() {
    "use strict";
    init_normalize_inbound_event();
  }
});

// src/runtime/long-connection/receiver.ts
var defaultScheduleAsync, thirtyMinutesInMs, defaultExpiresAt, ackAndMeasure, createLongConnectionReceiver;
var init_receiver = __esm({
  "src/runtime/long-connection/receiver.ts"() {
    "use strict";
    init_inbound();
    defaultScheduleAsync = (task) => {
      queueMicrotask(() => {
        void task();
      });
    };
    thirtyMinutesInMs = 30 * 60 * 1e3;
    defaultExpiresAt = (receivedAt) => {
      const receivedTimestamp = Date.parse(receivedAt);
      return new Date(receivedTimestamp + thirtyMinutesInMs).toISOString();
    };
    ackAndMeasure = async (ack, startedAtMs, now, maxAckDelayMs) => {
      await ack();
      const ackLatencyMs = Math.max(0, now() - startedAtMs);
      return {
        ackLatencyMs,
        ackWithinDeadline: ackLatencyMs <= maxAckDelayMs
      };
    };
    createLongConnectionReceiver = (deps) => {
      const now = deps.now ?? Date.now;
      const maxAckDelayMs = deps.maxAckDelayMs ?? 3e3;
      const expiresAt = deps.expiresAt ?? defaultExpiresAt;
      const scheduleAsync = deps.scheduleAsync ?? defaultScheduleAsync;
      return {
        handleEnvelope: async (envelope) => {
          const startedAtMs = now();
          const normalizedResult = normalizeInboundEventFromLongConnectionPayload(
            envelope.payload,
            envelope.receivedAt
          );
          if (!normalizedResult.ok) {
            const ackResult2 = await ackAndMeasure(envelope.ack, startedAtMs, now, maxAckDelayMs);
            return {
              status: "malformed",
              reason: normalizedResult.reason,
              ...ackResult2
            };
          }
          const dedupeKey = computeInboundDedupeKey(normalizedResult.inboundEvent);
          const inserted = await deps.persistInboundEvent({
            ingressId: envelope.ingressId,
            dedupeKey,
            eventType: normalizedResult.inboundEvent.eventType,
            openId: normalizedResult.inboundEvent.openId,
            receivedAt: normalizedResult.inboundEvent.receivedAt,
            messageId: normalizedResult.inboundEvent.messageId,
            actionTag: normalizedResult.inboundEvent.actionTag,
            signature: envelope.signature,
            payload: normalizedResult.inboundEvent.body,
            expiresAt: expiresAt(normalizedResult.inboundEvent.receivedAt),
            createdAt: normalizedResult.inboundEvent.receivedAt
          });
          const ackResult = await ackAndMeasure(envelope.ack, startedAtMs, now, maxAckDelayMs);
          if (!inserted) {
            return {
              status: "duplicate",
              dedupeKey,
              ...ackResult
            };
          }
          scheduleAsync(async () => {
            const normalizedReply = {
              ...normalizedResult.normalizedReply,
              dedupeKey
            };
            await deps.resolveHumanReply?.(normalizedReply);
            await deps.enqueueNormalizedReply(normalizedReply);
          });
          return {
            status: "accepted",
            dedupeKey,
            ...ackResult
          };
        }
      };
    };
  }
});

// src/runtime/long-connection/reply-aware-receiver.ts
var createReplyAwareLongConnectionReceiver;
var init_reply_aware_receiver = __esm({
  "src/runtime/long-connection/reply-aware-receiver.ts"() {
    "use strict";
    init_reply_resolution();
    init_receiver();
    createReplyAwareLongConnectionReceiver = (deps) => {
      const replyResolutionRuntime = createBridgeReplyResolutionRuntime({
        repositories: deps.repositories,
        now: deps.replyResolutionNow
      });
      return {
        receiver: createLongConnectionReceiver({
          persistInboundEvent: deps.persistInboundEvent,
          enqueueNormalizedReply: deps.enqueueNormalizedReply,
          resolveHumanReply: replyResolutionRuntime.consumeNormalizedReply,
          now: deps.now,
          maxAckDelayMs: deps.maxAckDelayMs,
          expiresAt: deps.expiresAt,
          scheduleAsync: deps.scheduleAsync
        }),
        replyResolutionRuntime
      };
    };
  }
});

// src/runtime/long-connection/runtime.ts
var attachLongConnectionReceiver;
var init_runtime = __esm({
  "src/runtime/long-connection/runtime.ts"() {
    "use strict";
    attachLongConnectionReceiver = (runtime, handler) => {
      runtime.setInboundHandler(handler);
      return runtime;
    };
  }
});

// src/app/bridge-app.ts
var createBridgeApp;
var init_bridge_app = __esm({
  "src/app/bridge-app.ts"() {
    "use strict";
    init_sqlite();
    init_reply_aware_receiver();
    init_runtime();
    createBridgeApp = (deps) => {
      return {
        start: async () => {
          prepareSqliteDatabase(deps.storage);
          const { receiver } = createReplyAwareLongConnectionReceiver({
            repositories: deps.repositories,
            persistInboundEvent: (entry) => deps.repositories.upsertInboundEvent(entry),
            enqueueNormalizedReply: async () => {
            }
          });
          attachLongConnectionReceiver(deps.longConnectionRuntime, async (envelope) => {
            await receiver.handleEnvelope(envelope);
          });
          let httpHostStarted = false;
          try {
            await deps.longConnectionRuntime.start();
            await deps.outboundDispatch?.();
            await deps.httpHost.start();
            httpHostStarted = true;
          } catch (error) {
            try {
              if (httpHostStarted) {
                await deps.httpHost.stop();
              }
            } finally {
              await deps.longConnectionRuntime.stop();
            }
            deps.storage.close();
            throw error;
          }
        },
        stop: async () => {
          await deps.httpHost.stop();
          await deps.longConnectionRuntime.stop();
          deps.storage.close();
        }
      };
    };
  }
});

// src/app/index.ts
var app_exports = {};
__export(app_exports, {
  createBridgeApp: () => createBridgeApp
});
var init_app = __esm({
  "src/app/index.ts"() {
    "use strict";
    init_bridge_app();
  }
});

// src/db/repositories.ts
var repositories_exports = {};
__export(repositories_exports, {
  SqliteBridgeRepositories: () => SqliteBridgeRepositories,
  createSqliteBridgeRepositories: () => createSqliteBridgeRepositories
});
import { z as z8 } from "zod";
var RejectionRecordSchema, jsonStringify, parseJsonRecord, toBindingRecord, toResolvedReplyLedgerEntry, SqliteBridgeRepositories, createSqliteBridgeRepositories;
var init_repositories = __esm({
  "src/db/repositories.ts"() {
    "use strict";
    init_src();
    init_contracts();
    RejectionRecordSchema = z8.object({
      dedupeKey: z8.string().min(1),
      openId: z8.string().min(1)
    }).catchall(z8.unknown());
    jsonStringify = (value) => JSON.stringify(value);
    parseJsonRecord = (raw) => {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      return parsed;
    };
    toBindingRecord = (row) => {
      return BindingRecordSchema.parse({
        correlationId: row.correlation_id,
        taskId: row.task_id,
        openId: row.open_id,
        state: row.state,
        createdAt: row.created_at,
        expiresAt: row.expires_at
      });
    };
    toResolvedReplyLedgerEntry = (row) => {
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
    SqliteBridgeRepositories = class {
      constructor(db) {
        this.db = db;
      }
      upsertBinding(input) {
        const binding = BindingRecordSchema.parse(input);
        const existingActiveForOpenId = this.db.query(
          `SELECT correlation_id, task_id, open_id, state, created_at, expires_at
         FROM correlation_bindings
         WHERE open_id = ? AND state = 'awaiting_human_reply'`
        ).all(binding.openId).map((row) => toBindingRecord(row));
        const activeRecords = existingActiveForOpenId.filter(
          (record) => record.correlationId !== binding.correlationId
        );
        if (binding.state === "awaiting_human_reply") {
          activeRecords.push(binding);
        }
        assertSingleActiveAwaitingHumanTask(activeRecords);
        this.db.query(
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
        ).run(
          binding.correlationId,
          binding.taskId,
          binding.openId,
          binding.state,
          binding.createdAt,
          binding.expiresAt,
          BRIDGE_WRITE_ACTOR
        );
      }
      listBindings(openId) {
        return this.db.query(
          `SELECT correlation_id, task_id, open_id, state, created_at, expires_at
         FROM correlation_bindings
         WHERE open_id = ?
         ORDER BY created_at ASC`
        ).all(openId).map((row) => toBindingRecord(row));
      }
      listAwaitingPromptAnchors(openId) {
        return this.db.query(
          `SELECT open_id, provider_message_id, correlation_id
         FROM outbound_delivery_ledger
         WHERE open_id = ?
           AND event_type = 'task.awaiting_human_reply'
           AND provider_message_id IS NOT NULL
           AND correlation_id IS NOT NULL
         ORDER BY created_at DESC`
        ).all(openId).map((row) => ({
          openId: row.open_id,
          providerMessageId: row.provider_message_id,
          correlationId: row.correlation_id
        }));
      }
      upsertResolvedReply(entry) {
        const ledger = ResolvedReplyLedgerEntrySchema.parse(entry);
        this.markDedupeKeySeen(ledger.dedupeKey);
        this.db.query(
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
        ).run(
          ledger.correlationId,
          ledger.state,
          ledger.dedupeKey,
          ledger.openId,
          ledger.state === "accepted" ? jsonStringify(ledger.reply) : null,
          ledger.state === "rejected" ? jsonStringify(ledger.rejection) : null,
          BRIDGE_WRITE_ACTOR
        );
      }
      getResolvedReplyByCorrelation(correlationId) {
        const row = this.db.query(
          `SELECT correlation_id, state, dedupe_key, open_id, reply_json, rejection_json
         FROM resolved_reply_ledger
         WHERE correlation_id = ?`
        ).get(correlationId);
        if (!row) {
          return null;
        }
        return toResolvedReplyLedgerEntry(row);
      }
      hasSeenDedupeKey(dedupeKey) {
        const row = this.db.query(
          `SELECT dedupe_key
         FROM seen_dedupe_keys
         WHERE dedupe_key = ?`
        ).get(dedupeKey);
        return row !== null;
      }
      markDedupeKeySeen(dedupeKey) {
        this.db.query(
          `INSERT OR IGNORE INTO seen_dedupe_keys (
          dedupe_key,
          created_at
        )
        VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
        ).run(dedupeKey);
      }
      upsertRejection(correlationId, rejection) {
        const parsed = RejectionRecordSchema.parse(rejection);
        this.upsertResolvedReply({
          correlationId,
          state: "rejected",
          dedupeKey: parsed.dedupeKey,
          openId: parsed.openId,
          rejection: parsed
        });
      }
      getRejectionByCorrelation(correlationId) {
        const ledger = this.getResolvedReplyByCorrelation(correlationId);
        if (!ledger || ledger.state !== "rejected") {
          return null;
        }
        return ledger.rejection;
      }
      expireBindings(nowIsoTimestamp) {
        const result = this.db.query(
          `UPDATE correlation_bindings
         SET state = 'expired',
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE state = 'awaiting_human_reply' AND expires_at <= ?`
        ).run(nowIsoTimestamp);
        return result.changes;
      }
      insertOutboundDelivery(input) {
        const ledger = OutboundDeliveryLedgerEntrySchema.parse(input);
        const result = this.db.query(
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
        ).run(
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
      recordOutboundDeliveryAttempt(input) {
        const ledger = OutboundDeliveryLedgerEntrySchema.parse(input);
        const inserted = this.insertOutboundDelivery(ledger);
        if (inserted) {
          return;
        }
        this.db.query(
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
        ).run(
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
      getOutboundDeliveryById(deliveryId) {
        const row = this.db.query(
          `SELECT delivery_id, dedupe_key, event_type, task_id, open_id, correlation_id, state, attempt_count,
                provider_message_id, next_retry_at, last_error, payload_json, created_at, expires_at
         FROM outbound_delivery_ledger
         WHERE delivery_id = ?`
        ).get(deliveryId);
        if (!row) {
          return null;
        }
        return OutboundDeliveryLedgerEntrySchema.parse({
          deliveryId: row.delivery_id,
          dedupeKey: row.dedupe_key,
          eventType: row.event_type,
          taskId: row.task_id,
          openId: row.open_id,
          correlationId: row.correlation_id ?? void 0,
          state: row.state,
          attemptCount: row.attempt_count,
          providerMessageId: row.provider_message_id ?? void 0,
          nextRetryAt: row.next_retry_at ?? void 0,
          lastError: row.last_error ?? void 0,
          payload: parseJsonRecord(row.payload_json),
          createdAt: row.created_at,
          expiresAt: row.expires_at
        });
      }
      upsertInboundEvent(input) {
        const event = InboundEventLedgerEntrySchema.parse(input);
        const result = this.db.query(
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
        ).run(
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
      cleanupExpiredLedger(nowIsoTimestamp) {
        const outboundDeleted = this.db.query("DELETE FROM outbound_delivery_ledger WHERE expires_at <= ?").run(nowIsoTimestamp).changes;
        const inboundDeleted = this.db.query("DELETE FROM inbound_event_ledger WHERE expires_at <= ?").run(nowIsoTimestamp).changes;
        return { outboundDeleted, inboundDeleted };
      }
    };
    createSqliteBridgeRepositories = (db) => {
      return new SqliteBridgeRepositories(db);
    };
  }
});

// src/server/plugin-ingress/auth.ts
import { createHmac, timingSafeEqual } from "crypto";
var SIGNATURE_PREFIX, computePluginIngressSignature, verifyPluginIngressSignature, isSignatureWithinTolerance;
var init_auth = __esm({
  "src/server/plugin-ingress/auth.ts"() {
    "use strict";
    SIGNATURE_PREFIX = "sha256=";
    computePluginIngressSignature = (sharedSecret, unixTimestampSeconds, rawBody) => {
      const digest = createHmac("sha256", sharedSecret).update(`${unixTimestampSeconds}.${rawBody}`).digest("hex");
      return `${SIGNATURE_PREFIX}${digest}`;
    };
    verifyPluginIngressSignature = (sharedSecret, unixTimestampSeconds, rawBody, providedSignature) => {
      const expected = computePluginIngressSignature(sharedSecret, unixTimestampSeconds, rawBody);
      const provided = Buffer.from(providedSignature);
      const expectedBuffer = Buffer.from(expected);
      if (provided.length !== expectedBuffer.length) {
        return false;
      }
      return timingSafeEqual(provided, expectedBuffer);
    };
    isSignatureWithinTolerance = (unixTimestampSeconds, nowMs, toleranceSeconds) => {
      const parsedTimestamp = Number.parseInt(unixTimestampSeconds, 10);
      if (!Number.isFinite(parsedTimestamp)) {
        return false;
      }
      const diffSeconds = Math.abs(Math.floor(nowMs / 1e3) - parsedTimestamp);
      return diffSeconds <= toleranceSeconds;
    };
  }
});

// src/server/plugin-ingress/schema.ts
import { z as z9 } from "zod";
var InboundFeishuEventSchema2, CorrelationRecordSchema2, InboundIngressOperationSchema, BindingIngressOperationSchema, OutboundIngressOperationSchema, PollResolvedReplyOperationSchema, PluginIngressPayloadSchema;
var init_schema = __esm({
  "src/server/plugin-ingress/schema.ts"() {
    "use strict";
    init_contracts();
    InboundFeishuEventSchema2 = z9.object({
      eventType: z9.enum(["im.message.receive_v1", "card.action.trigger"]),
      openId: z9.string().min(1),
      receivedAt: z9.string().datetime(),
      messageId: z9.string().min(1).optional(),
      actionTag: z9.string().min(1).optional(),
      body: z9.record(z9.string(), z9.unknown()).default({})
    });
    CorrelationRecordSchema2 = z9.object({
      correlationId: z9.string().min(1),
      taskId: z9.string().min(1),
      openId: z9.string().min(1),
      state: z9.enum(["awaiting_human_reply", "reply_received", "expired"]),
      createdAt: z9.string().datetime(),
      expiresAt: z9.string().datetime()
    });
    InboundIngressOperationSchema = z9.object({
      operation: z9.literal("record_inbound_event"),
      ingressId: z9.string().min(1),
      dedupeKey: z9.string().min(1),
      expiresAt: z9.string().datetime(),
      inboundEvent: InboundFeishuEventSchema2
    });
    BindingIngressOperationSchema = z9.object({
      operation: z9.literal("upsert_binding"),
      binding: CorrelationRecordSchema2
    });
    OutboundIngressOperationSchema = z9.object({
      operation: z9.literal("record_outbound_delivery"),
      outboundDelivery: OutboundDeliveryLedgerEntrySchema
    });
    PollResolvedReplyOperationSchema = z9.object({
      operation: z9.literal("poll_resolved_reply"),
      openId: z9.string().min(1),
      correlationId: z9.string().min(1),
      nowIso: z9.string().datetime().optional()
    });
    PluginIngressPayloadSchema = z9.object({
      requestId: z9.string().min(1),
      sentAt: z9.string().datetime(),
      operation: z9.discriminatedUnion("operation", [
        InboundIngressOperationSchema,
        BindingIngressOperationSchema,
        OutboundIngressOperationSchema,
        PollResolvedReplyOperationSchema
      ])
    });
  }
});

// src/server/plugin-ingress/handler.ts
var handler_exports = {};
__export(handler_exports, {
  createPluginIngressHandler: () => createPluginIngressHandler
});
import { ZodError } from "zod";
var TIMESTAMP_HEADER, SIGNATURE_HEADER, errorResponse, createPluginIngressHandler;
var init_handler = __esm({
  "src/server/plugin-ingress/handler.ts"() {
    "use strict";
    init_auth();
    init_schema();
    TIMESTAMP_HEADER = "x-feishu-plugin-timestamp";
    SIGNATURE_HEADER = "x-feishu-plugin-signature";
    errorResponse = (status, message) => {
      return Response.json({ error: message }, { status });
    };
    createPluginIngressHandler = (deps) => {
      const now = deps.now ?? Date.now;
      return async (request) => {
        const timestamp = request.headers.get(TIMESTAMP_HEADER);
        const signature = request.headers.get(SIGNATURE_HEADER);
        if (!timestamp || !signature) {
          return errorResponse(401, "Missing ingress authentication headers");
        }
        const rawBody = await request.text();
        if (!isSignatureWithinTolerance(
          timestamp,
          now(),
          deps.config.BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS
        )) {
          return errorResponse(401, "Ingress signature timestamp outside allowed window");
        }
        if (!verifyPluginIngressSignature(
          deps.config.BRIDGE_PLUGIN_SHARED_SECRET,
          timestamp,
          rawBody,
          signature
        )) {
          return errorResponse(401, "Invalid ingress signature");
        }
        let payload;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          return errorResponse(400, "Invalid JSON payload");
        }
        try {
          const parsed = PluginIngressPayloadSchema.parse(payload);
          if (parsed.operation.operation === "upsert_binding") {
            deps.repositories.upsertBinding(parsed.operation.binding);
          }
          if (parsed.operation.operation === "record_outbound_delivery") {
            deps.repositories.insertOutboundDelivery(parsed.operation.outboundDelivery);
          }
          if (parsed.operation.operation === "record_inbound_event") {
            deps.repositories.upsertInboundEvent({
              ingressId: parsed.operation.ingressId,
              dedupeKey: parsed.operation.dedupeKey,
              eventType: parsed.operation.inboundEvent.eventType,
              openId: parsed.operation.inboundEvent.openId,
              receivedAt: parsed.operation.inboundEvent.receivedAt,
              messageId: parsed.operation.inboundEvent.messageId,
              actionTag: parsed.operation.inboundEvent.actionTag,
              signature,
              payload: parsed.operation.inboundEvent.body,
              expiresAt: parsed.operation.expiresAt,
              createdAt: parsed.sentAt
            });
          }
          if (parsed.operation.operation === "poll_resolved_reply") {
            if (!deps.replyResolution) {
              return errorResponse(503, "Reply resolution runtime unavailable");
            }
            const polled = deps.replyResolution.pollResolvedReply({
              openId: parsed.operation.openId,
              correlationId: parsed.operation.correlationId,
              nowIso: parsed.operation.nowIso
            });
            const pollResult = polled.status === "rejected" ? {
              status: "rejected",
              reason: polled.rejection.reason,
              continueWaiting: polled.rejection.continueWaiting
            } : polled;
            return Response.json({ requestId: parsed.requestId, result: pollResult }, { status: 200 });
          }
          return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
        } catch (error) {
          if (error instanceof ZodError) {
            return errorResponse(400, "Ingress payload schema validation failed");
          }
          throw error;
        }
      };
    };
  }
});

// src/server/http-host.ts
var http_host_exports = {};
__export(http_host_exports, {
  createNodeHttpHost: () => createNodeHttpHost
});
import { createServer } from "http";
var readIncomingBody, DEFAULT_HOST, DEFAULT_PORT, DEFAULT_PATH, createNodeHttpHost;
var init_http_host = __esm({
  "src/server/http-host.ts"() {
    "use strict";
    readIncomingBody = async (request) => {
      const chunks = [];
      for await (const chunk of request) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      }
      return Buffer.concat(chunks);
    };
    DEFAULT_HOST = "127.0.0.1";
    DEFAULT_PORT = 4319;
    DEFAULT_PATH = "/plugin-ingress";
    createNodeHttpHost = (deps) => {
      const host = deps.config?.host ?? DEFAULT_HOST;
      const configuredPort = deps.config?.port ?? DEFAULT_PORT;
      const path = deps.config?.path ?? DEFAULT_PATH;
      let listeningPort = configuredPort;
      const server = createServer((req, res) => {
        void (async () => {
          const requestUrl = new URL(req.url ?? "/", `http://${host}:${listeningPort}`);
          if (requestUrl.pathname !== path) {
            res.writeHead(404);
            res.end();
            return;
          }
          const body = await readIncomingBody(req);
          const headers = new Headers();
          for (const [headerName, headerValue] of Object.entries(req.headers)) {
            if (Array.isArray(headerValue)) {
              headers.set(headerName, headerValue.join(","));
              continue;
            }
            if (typeof headerValue === "string") {
              headers.set(headerName, headerValue);
            }
          }
          const request = new Request(requestUrl, {
            method: req.method,
            headers,
            body: body.length > 0 ? body : void 0
          });
          const response = await deps.handler(request);
          for (const [headerName, headerValue] of response.headers.entries()) {
            res.setHeader(headerName, headerValue);
          }
          res.statusCode = response.status;
          const responseBody = Buffer.from(await response.arrayBuffer());
          res.end(responseBody);
        })().catch(() => {
          res.writeHead(500);
          res.end();
        });
      });
      return {
        start: async () => {
          if (server.listening) {
            return;
          }
          await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(configuredPort, host, () => {
              server.off("error", reject);
              const address = server.address();
              if (address && typeof address === "object") {
                listeningPort = address.port;
              }
              resolve();
            });
          });
        },
        stop: async () => {
          if (!server.listening) {
            return;
          }
          await new Promise((resolve, reject) => {
            server.close((error) => {
              if (error) {
                reject(error);
                return;
              }
              resolve();
            });
          });
        },
        address: () => ({ host, port: listeningPort, path })
      };
    };
  }
});

// src/runtime/long-connection/in-memory-runtime.ts
var in_memory_runtime_exports = {};
__export(in_memory_runtime_exports, {
  InMemoryLongConnectionRuntime: () => InMemoryLongConnectionRuntime
});
var noopHandler, InMemoryLongConnectionRuntime;
var init_in_memory_runtime = __esm({
  "src/runtime/long-connection/in-memory-runtime.ts"() {
    "use strict";
    noopHandler = async () => {
    };
    InMemoryLongConnectionRuntime = class {
      handler = noopHandler;
      running = false;
      setInboundHandler(handler) {
        this.handler = handler;
      }
      async start() {
        this.running = true;
      }
      async stop() {
        this.running = false;
      }
      async emit(envelope) {
        if (!this.running) {
          throw new Error("Long connection runtime is not running");
        }
        await this.handler(envelope);
      }
    };
  }
});

// src/cli/opencode-bridge.ts
import { pathToFileURL } from "url";
import { ZodError as ZodError2 } from "zod";

// src/config/schema.ts
import { z } from "zod";
var positiveIntegerFromString = z.coerce.number().int().positive();
var BridgeConfigEnvSchema = z.object({
  BRIDGE_SQLITE_PATH: z.string().min(1).default(".data/feishu-bridge.sqlite"),
  BRIDGE_PLUGIN_SHARED_SECRET: z.string().min(16),
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: positiveIntegerFromString.default(300),
  BRIDGE_BINDING_TTL_SECONDS: positiveIntegerFromString.default(86400),
  BRIDGE_LEDGER_TTL_SECONDS: positiveIntegerFromString.default(604800)
});

// src/config/index.ts
var parseBridgeConfig = (input) => {
  return BridgeConfigEnvSchema.parse(input);
};
var loadBridgeConfigFromEnv = () => {
  return parseBridgeConfig(process.env);
};

// src/cli/opencode-bridge.ts
var usageText = `Usage: opencode-bridge <command> [options]

Commands:
  start    Start the bridge server

Options:
  --help   Show this help message

Config (environment variables):
  BRIDGE_PLUGIN_SHARED_SECRET           Required. Minimum 16 characters.
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS  Optional. Default: 300
  BRIDGE_SQLITE_PATH                    Optional. Default: .data/feishu-bridge.sqlite
  BRIDGE_BINDING_TTL_SECONDS            Optional. Default: 86400
  BRIDGE_LEDGER_TTL_SECONDS             Optional. Default: 604800

Default listen address: http://127.0.0.1:4319/plugin-ingress`;
var createDefaultNodeStorageDriver = async (sqlitePath) => {
  const { default: BetterSqlite32 } = await import("better-sqlite3");
  const db = new BetterSqlite32(sqlitePath);
  return {
    exec(sql) {
      db.exec(sql);
    },
    query(sql) {
      const statement = db.prepare(sql);
      return {
        all(...params) {
          return statement.all(...params);
        },
        get(...params) {
          return statement.get(...params) ?? null;
        },
        run(...params) {
          const result = statement.run(...params);
          return { changes: result.changes };
        }
      };
    },
    transaction(fn) {
      return db.transaction(fn);
    },
    close() {
      db.close();
    }
  };
};
var buildBridgeAppDeps = async (config, options = {}) => {
  const [
    { createBridgeApp: createBridgeApp2 },
    { createSqliteBridgeRepositories: createSqliteBridgeRepositories2 },
    { createBridgeReplyResolutionRuntime: createBridgeReplyResolutionRuntime2 },
    { createPluginIngressHandler: createPluginIngressHandler2 },
    { createNodeHttpHost: createNodeHttpHost2 },
    { InMemoryLongConnectionRuntime: InMemoryLongConnectionRuntime2 }
  ] = await Promise.all([
    Promise.resolve().then(() => (init_app(), app_exports)),
    Promise.resolve().then(() => (init_repositories(), repositories_exports)),
    Promise.resolve().then(() => (init_runtime_seams(), runtime_seams_exports)),
    Promise.resolve().then(() => (init_handler(), handler_exports)),
    Promise.resolve().then(() => (init_http_host(), http_host_exports)),
    Promise.resolve().then(() => (init_in_memory_runtime(), in_memory_runtime_exports))
  ]);
  const storage = options.createStorageDriver ? options.createStorageDriver(config.BRIDGE_SQLITE_PATH) : await createDefaultNodeStorageDriver(config.BRIDGE_SQLITE_PATH);
  const repositories = createSqliteBridgeRepositories2(storage);
  const replyResolution = createBridgeReplyResolutionRuntime2({ repositories });
  const ingressHandler = createPluginIngressHandler2({
    config,
    repositories,
    replyResolution
  });
  const httpHost = createNodeHttpHost2({ handler: ingressHandler });
  const longConnectionRuntime = new InMemoryLongConnectionRuntime2();
  const app = createBridgeApp2({
    storage,
    ingressHandler,
    longConnectionRuntime,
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
  return {
    app,
    storage,
    repositories,
    ingressHandler,
    replyResolution,
    httpHost,
    longConnectionRuntime
  };
};
var printUsage = () => {
  process.stdout.write(`${usageText}
`);
};
var runStart = async () => {
  let config;
  try {
    config = loadBridgeConfigFromEnv();
  } catch (error) {
    if (error instanceof ZodError2) {
      process.stderr.write(`${error.message}
`);
      return 1;
    }
    process.stderr.write(`Failed to load bridge config: ${String(error)}
`);
    return 1;
  }
  const { app, httpHost } = await buildBridgeAppDeps(config);
  let stopping = false;
  const stopAndExit = async () => {
    if (stopping) {
      return;
    }
    stopping = true;
    await app.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => {
    void stopAndExit();
  });
  process.on("SIGTERM", () => {
    void stopAndExit();
  });
  await app.start();
  const address = httpHost.address();
  process.stdout.write(`Bridge running at http://${address.host}:${address.port}${address.path}
`);
  return null;
};
var runCli = async (argv) => {
  if (argv.length === 0 || argv.includes("--help")) {
    printUsage();
    return 0;
  }
  const [subcommand] = argv;
  if (subcommand === "start") {
    return runStart();
  }
  process.stderr.write(`Unknown command: ${subcommand}
`);
  printUsage();
  return 1;
};
var isDirectExecution = () => {
  const entrypoint = process.argv[1];
  if (!entrypoint) {
    return false;
  }
  return import.meta.url === pathToFileURL(entrypoint).href;
};
var main = async () => {
  const result = await runCli(process.argv.slice(2));
  if (typeof result === "number") {
    process.exit(result);
  }
};
if (isDirectExecution()) {
  void main();
}
export {
  buildBridgeAppDeps,
  runCli
};
