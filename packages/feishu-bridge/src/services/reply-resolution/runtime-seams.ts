import type { SqliteBridgeRepositories } from "../../db/repositories.js";
import type { BridgeLogger } from "../../logger.js";
import type { NormalizedInboundReply } from "../inbound/index.js";
import {
  createReplyResolutionService,
  NormalizedResolvedReplySchema,
  type ReplyConsumeResult,
  type ReplyPollResult,
  type ReplyRejection
} from "./reply-resolution-service.js";

export type BridgeReplyResolutionRuntimeDependencies = {
  repositories: Pick<
    SqliteBridgeRepositories,
    | "listBindings"
    | "upsertBinding"
    | "listAwaitingPromptAnchors"
    | "hasSeenDedupeKey"
    | "markDedupeKeySeen"
    | "upsertResolvedReply"
    | "getResolvedReplyByCorrelation"
    | "upsertRejection"
    | "getRejectionByCorrelation"
  >;
  now?: () => Date;
  logger?: BridgeLogger;
};

export type BridgeReplyResolutionRuntime = {
  consumeNormalizedReply: (reply: NormalizedInboundReply) => ReplyConsumeResult;
  pollResolvedReply: (input: { openId: string; correlationId: string; nowIso?: string }) => ReplyPollResult;
};

export const createBridgeReplyResolutionRuntime = (
  deps: BridgeReplyResolutionRuntimeDependencies
): BridgeReplyResolutionRuntime => {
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

        return rejection as ReplyRejection;
      },
      upsertRejection: (correlationId, rejection) => deps.repositories.upsertRejection(correlationId, rejection)
    },
    now: deps.now,
    logger: deps.logger
  });

  return {
    consumeNormalizedReply: service.consumeNormalizedReply,
    pollResolvedReply: service.pollResolvedReply
  };
};
