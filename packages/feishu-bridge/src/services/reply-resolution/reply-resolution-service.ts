import { z } from "zod";

import type { BridgeLogger } from "../../logger.js";
import type { BindingRecord } from "../../db/contracts.js";
import type { NormalizedInboundReply } from "../inbound/index.js";
const AwaitingPromptAnchorSchema = z.object({
  openId: z.string().min(1),
  providerMessageId: z.string().min(1),
  correlationId: z.string().min(1)
});

export type AwaitingPromptAnchor = z.infer<typeof AwaitingPromptAnchorSchema>;

export const NormalizedResolvedReplySchema = z.object({
  sourceEventType: z.union([
    z.literal("im.message.receive_v1"),
    z.literal("card.action.trigger")
  ]),
  dedupeKey: z.string().min(1),
  openId: z.string().min(1),
  taskId: z.string().min(1),
  correlationId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  replyText: z.string().min(1).optional(),
  body: z.record(z.string(), z.unknown()).default({})
});

export type NormalizedResolvedReply = z.infer<typeof NormalizedResolvedReplySchema>;

export type ReplyRejectionReason =
  | "duplicate_reply"
  | "stale_no_active_binding"
  | "stale_binding_expired"
  | "stale_correlation_mismatch"
  | "ambiguous_multiple_active_bindings"
  | "ambiguous_anchor_mapping";

export type ReplyRejection = {
  status: "rejected";
  reason: ReplyRejectionReason;
  openId: string;
  dedupeKey: string;
  receivedAt: string;
  continueWaiting: boolean;
};

export type ReplyAcceptResult = {
  status: "accepted";
  resolvedReply: NormalizedResolvedReply;
};

export type ReplyConsumeResult = ReplyAcceptResult | ReplyRejection;

export type ReplyPollResult =
  | {
      status: "pending";
    }
  | {
      status: "success";
      reply: NormalizedResolvedReply;
    }
  | {
      status: "expired";
      reason: "binding_expired" | "binding_not_active";
    }
  | {
      status: "rejected";
      rejection: ReplyRejection;
    };

type ReplyResolutionStateStore = {
  listBindings: (openId: string) => BindingRecord[];
  upsertBinding: (binding: BindingRecord) => void;
  listAwaitingPromptAnchors: (openId: string) => AwaitingPromptAnchor[];
  hasSeenDedupeKey: (dedupeKey: string) => boolean;
  markDedupeKeySeen: (dedupeKey: string) => void;
  getResolvedReply: (correlationId: string) => NormalizedResolvedReply | null;
  upsertResolvedReply: (correlationId: string, reply: NormalizedResolvedReply) => void;
  getRejection: (correlationId: string) => ReplyRejection | null;
  upsertRejection: (correlationId: string, rejection: ReplyRejection) => void;
};

export type ReplyResolutionDependencies = {
  store: ReplyResolutionStateStore;
  now?: () => Date;
  logger?: BridgeLogger;
};

const asIso = (date: Date): string => date.toISOString();

const correlationIdFromBody = (body: Record<string, unknown>): string | null => {
  const value = body.correlationId;
  return typeof value === "string" && value.length > 0 ? value : null;
};

const findSingleActiveBinding = (
  bindings: readonly BindingRecord[],
  nowIso: string
):
  | { status: "none" }
  | { status: "multiple" }
  | { status: "expired"; binding: BindingRecord }
  | { status: "single"; binding: BindingRecord } => {
  const active = bindings.filter((binding) => binding.state === "awaiting_human_reply");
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

const getAnchorCorrelationCandidates = (
  anchors: readonly AwaitingPromptAnchor[],
  messageId: string | undefined
): string[] => {
  if (!messageId) {
    return [];
  }

  return anchors
    .filter((anchor) => anchor.providerMessageId === messageId)
    .map((anchor) => anchor.correlationId);
};

export const createReplyResolutionService = (deps: ReplyResolutionDependencies) => {
  const now = deps.now ?? (() => new Date());
  const log = deps.logger;

  const buildRejection = (
    base: {
      reason: ReplyRejectionReason;
      openId: string;
      dedupeKey: string;
      receivedAt: string;
      continueWaiting: boolean;
    },
    correlationId?: string
  ): ReplyRejection => {
    const rejection: ReplyRejection = {
      status: "rejected",
      ...base
    };
    if (correlationId) {
      deps.store.upsertRejection(correlationId, rejection);
    }
    log?.info({ event: "reply_rejected", reason: base.reason, openId: base.openId, dedupeKey: base.dedupeKey, continueWaiting: base.continueWaiting }, "reply-resolution: reply rejected");
    return rejection;
  };

  return {
    consumeNormalizedReply(input: NormalizedInboundReply): ReplyConsumeResult {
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
      const correlationCandidates = new Set<string>();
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

      log?.info({ event: "reply_accepted", openId: reply.openId, correlationId: active.correlationId, dedupeKey: reply.dedupeKey }, "reply-resolution: reply accepted");
      return {
        status: "accepted",
        resolvedReply
      };
    },

    pollResolvedReply(input: {
      openId: string;
      correlationId: string;
      nowIso?: string;
    }): ReplyPollResult {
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
