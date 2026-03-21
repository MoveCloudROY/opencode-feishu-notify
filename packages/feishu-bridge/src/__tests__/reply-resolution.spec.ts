import { describe, expect, it } from "vitest";

import type { BindingRecord } from "../db/contracts.js";
import { createLongConnectionReceiver } from "../runtime/long-connection/index.js";
import {
  NormalizedResolvedReplySchema,
  createBridgeReplyResolutionRuntime,
  createReplyResolutionService,
  type AwaitingPromptAnchor,
  type NormalizedResolvedReply,
  type ReplyRejection
} from "../services/reply-resolution/index.js";

type InMemoryStore = {
  bindings: BindingRecord[];
  anchors: AwaitingPromptAnchor[];
  seenDedupeKeys: Set<string>;
  resolvedByCorrelation: Map<string, NormalizedResolvedReply>;
  rejectionByCorrelation: Map<string, ReplyRejection>;
};

const createStore = (seed?: Partial<InMemoryStore>) => {
  const state: InMemoryStore = {
    bindings: seed?.bindings ? [...seed.bindings] : [],
    anchors: seed?.anchors ? [...seed.anchors] : [],
    seenDedupeKeys: new Set<string>(),
    resolvedByCorrelation: new Map<string, NormalizedResolvedReply>(),
    rejectionByCorrelation: new Map<string, ReplyRejection>()
  };

  return {
    state,
    listBindings: (openId: string) => state.bindings.filter((binding) => binding.openId === openId),
    upsertBinding: (next: BindingRecord) => {
      const index = state.bindings.findIndex((binding) => binding.correlationId === next.correlationId);
      if (index >= 0) {
        state.bindings[index] = next;
        return;
      }
      state.bindings.push(next);
    },
    listAwaitingPromptAnchors: (openId: string) => state.anchors.filter((anchor) => anchor.openId === openId),
    hasSeenDedupeKey: (dedupeKey: string) => state.seenDedupeKeys.has(dedupeKey),
    markDedupeKeySeen: (dedupeKey: string) => {
      state.seenDedupeKeys.add(dedupeKey);
    },
    getResolvedReply: (correlationId: string) => state.resolvedByCorrelation.get(correlationId) ?? null,
    upsertResolvedReply: (correlationId: string, reply: NormalizedResolvedReply) => {
      state.resolvedByCorrelation.set(correlationId, reply);
    },
    getRejection: (correlationId: string) => state.rejectionByCorrelation.get(correlationId) ?? null,
    upsertRejection: (correlationId: string, rejection: ReplyRejection) => {
      state.rejectionByCorrelation.set(correlationId, rejection);
    }
  };
};

describe("reply resolution service", () => {
  it("accepts anchored text replies and resolves exactly one normalized reply", () => {
    const store = createStore({
      bindings: [
        {
          correlationId: "corr-1",
          taskId: "task-1",
          openId: "ou_123",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T08:10:00.000Z"
        }
      ],
      anchors: [
        {
          openId: "ou_123",
          providerMessageId: "om_prompt_1",
          correlationId: "corr-1"
        }
      ]
    });

    const service = createReplyResolutionService({
      store
    });

    const consumed = service.consumeNormalizedReply({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:om_user_1",
      openId: "ou_123",
      receivedAt: "2026-03-21T08:01:00.000Z",
      messageId: "om_prompt_1",
      replyText: "approved",
      body: { text: "approved" }
    });

    expect(consumed.status).toBe("accepted");
    if (consumed.status === "accepted") {
      expect(consumed.resolvedReply).toMatchObject({
        correlationId: "corr-1",
        taskId: "task-1",
        openId: "ou_123",
        replyText: "approved"
      });
    }

    const poll = service.pollResolvedReply({
      openId: "ou_123",
      correlationId: "corr-1",
      nowIso: "2026-03-21T08:01:01.000Z"
    });

    expect(poll).toMatchObject({
      status: "success"
    });
    expect(store.state.bindings[0]?.state).toBe("reply_received");
  });

  it("accepts card actions through same wait contract", () => {
    const store = createStore({
      bindings: [
        {
          correlationId: "corr-1",
          taskId: "task-1",
          openId: "ou_456",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T08:10:00.000Z"
        }
      ],
      anchors: []
    });

    const service = createReplyResolutionService({ store });
    const consumed = service.consumeNormalizedReply({
      sourceEventType: "card.action.trigger",
      dedupeKey: "action:ou_456:approve",
      openId: "ou_456",
      receivedAt: "2026-03-21T08:02:00.000Z",
      actionTag: "approve",
      replyText: "Ship it",
      body: {
        correlationId: "corr-1",
        action: "approve"
      }
    });

    expect(consumed).toMatchObject({
      status: "accepted"
    });
  });

  it("rejects ambiguous or stale replies deterministically without unblocking", () => {
    const store = createStore({
      bindings: [
        {
          correlationId: "corr-live",
          taskId: "task-live",
          openId: "ou_999",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T08:10:00.000Z"
        }
      ],
      anchors: [
        {
          openId: "ou_999",
          providerMessageId: "om_prompt_ambiguous",
          correlationId: "corr-live"
        },
        {
          openId: "ou_999",
          providerMessageId: "om_prompt_ambiguous",
          correlationId: "corr-other"
        }
      ]
    });

    const service = createReplyResolutionService({ store });
    const ambiguous = service.consumeNormalizedReply({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:one",
      openId: "ou_999",
      receivedAt: "2026-03-21T08:03:00.000Z",
      messageId: "om_prompt_ambiguous",
      replyText: "yes",
      body: { text: "yes" }
    });

    expect(ambiguous).toMatchObject({
      status: "rejected",
      reason: "ambiguous_anchor_mapping",
      continueWaiting: true
    });

    const stale = service.consumeNormalizedReply({
      sourceEventType: "card.action.trigger",
      dedupeKey: "action:two",
      openId: "ou_999",
      receivedAt: "2026-03-21T08:03:05.000Z",
      actionTag: "approve",
      body: {
        correlationId: "corr-old"
      }
    });

    expect(stale).toMatchObject({
      status: "rejected",
      reason: "stale_correlation_mismatch",
      continueWaiting: true
    });

    const poll = service.pollResolvedReply({
      openId: "ou_999",
      correlationId: "corr-live",
      nowIso: "2026-03-21T08:03:06.000Z"
    });
    expect(poll).toMatchObject({
      status: "rejected"
    });
    expect(store.state.bindings[0]?.state).toBe("awaiting_human_reply");
  });

  it("marks duplicate replies as deterministic rejections", () => {
    const store = createStore({
      bindings: [
        {
          correlationId: "corr-dup",
          taskId: "task-dup",
          openId: "ou_dup",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T08:10:00.000Z"
        }
      ]
    });

    const service = createReplyResolutionService({ store });
    const first = service.consumeNormalizedReply({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:dup",
      openId: "ou_dup",
      receivedAt: "2026-03-21T08:05:00.000Z",
      replyText: "ok",
      body: { text: "ok" }
    });
    expect(first.status).toBe("accepted");

    const duplicate = service.consumeNormalizedReply({
      sourceEventType: "im.message.receive_v1",
      dedupeKey: "message:dup",
      openId: "ou_dup",
      receivedAt: "2026-03-21T08:05:10.000Z",
      replyText: "ok",
      body: { text: "ok" }
    });

    expect(duplicate).toMatchObject({
      status: "rejected",
      reason: "duplicate_reply",
      continueWaiting: true
    });
  });

  it("expires timed-out bindings during polling", () => {
    const store = createStore({
      bindings: [
        {
          correlationId: "corr-exp",
          taskId: "task-exp",
          openId: "ou_exp",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T08:00:10.000Z"
        }
      ]
    });

    const service = createReplyResolutionService({ store });
    const poll = service.pollResolvedReply({
      openId: "ou_exp",
      correlationId: "corr-exp",
      nowIso: "2026-03-21T08:00:11.000Z"
    });

    expect(poll).toEqual({
      status: "expired",
      reason: "binding_expired"
    });
    expect(store.state.bindings[0]?.state).toBe("expired");
  });

  it("wires long-connection normalized replies into bridge-backed poll state", async () => {
    const bindings: BindingRecord[] = [
      {
        correlationId: "corr-runtime",
        taskId: "task-runtime",
        openId: "ou_runtime",
        state: "awaiting_human_reply",
        createdAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T08:10:00.000Z"
      }
    ];
    const seenDedupeKeys = new Set<string>();
    const resolvedByCorrelation = new Map<string, NormalizedResolvedReply>();
    const rejectionByCorrelation = new Map<string, ReplyRejection>();

    const runtime = createBridgeReplyResolutionRuntime({
      repositories: {
        listBindings: (openId) => bindings.filter((binding) => binding.openId === openId),
        upsertBinding: (next) => {
          const index = bindings.findIndex((binding) => binding.correlationId === next.correlationId);
          if (index >= 0) {
            bindings[index] = next;
            return;
          }

          bindings.push(next);
        },
        listAwaitingPromptAnchors: () => [],
        hasSeenDedupeKey: (dedupeKey) => seenDedupeKeys.has(dedupeKey),
        markDedupeKeySeen: (dedupeKey) => {
          seenDedupeKeys.add(dedupeKey);
        },
        upsertResolvedReply: (entry) => {
          if (entry.state === "accepted") {
            resolvedByCorrelation.set(entry.correlationId, NormalizedResolvedReplySchema.parse(entry.reply));
          }
        },
        getResolvedReplyByCorrelation: (correlationId) => {
          const reply = resolvedByCorrelation.get(correlationId);
          if (!reply) {
            return null;
          }

          return {
            correlationId,
            state: "accepted" as const,
            dedupeKey: reply.dedupeKey,
            openId: reply.openId,
            reply
          };
        },
        upsertRejection: (correlationId, rejection) => {
          rejectionByCorrelation.set(correlationId, rejection as ReplyRejection);
        },
        getRejectionByCorrelation: (correlationId) => rejectionByCorrelation.get(correlationId) ?? null
      }
    });

    const receiver = createLongConnectionReceiver({
      persistInboundEvent: () => true,
      enqueueNormalizedReply: async () => {},
      resolveHumanReply: runtime.consumeNormalizedReply,
      now: () => Date.parse("2026-03-21T08:00:00.000Z"),
      expiresAt: () => "2026-03-21T08:30:00.000Z"
    });

    await receiver.handleEnvelope({
      ingressId: "ingress-runtime",
      receivedAt: "2026-03-21T08:01:00.000Z",
      signature: "sig-runtime",
      payload: {
        header: { event_type: "im.message.receive_v1" },
        event: {
          sender: { sender_id: { open_id: "ou_runtime" } },
          message: {
            message_id: "om_runtime_reply",
            content: '{"text":"approved"}'
          }
        }
      },
      ack: () => {}
    });

    const polled = runtime.pollResolvedReply({
      openId: "ou_runtime",
      correlationId: "corr-runtime",
      nowIso: "2026-03-21T08:01:01.000Z"
    });

    expect(polled).toMatchObject({
      status: "success"
    });
  });
});
