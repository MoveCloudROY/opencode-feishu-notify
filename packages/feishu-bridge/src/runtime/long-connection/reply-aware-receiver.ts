import type { SqliteBridgeRepositories } from "../../db/repositories.js";
import type { BridgeLogger } from "../../logger.js";
import { createBridgeReplyResolutionRuntime } from "../../services/reply-resolution/index.js";
import { createLongConnectionReceiver, type LongConnectionReceiverDependencies } from "./receiver.js";

export type ReplyAwareLongConnectionReceiverDependencies = Omit<
  LongConnectionReceiverDependencies,
  "resolveHumanReply"
> & {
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
  replyResolutionNow?: () => Date;
  logger?: BridgeLogger;
};

export const createReplyAwareLongConnectionReceiver = (
  deps: ReplyAwareLongConnectionReceiverDependencies
) => {
  const replyResolutionRuntime = createBridgeReplyResolutionRuntime({
    repositories: deps.repositories,
    now: deps.replyResolutionNow,
    logger: deps.logger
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
