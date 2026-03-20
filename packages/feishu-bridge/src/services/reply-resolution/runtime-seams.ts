import type { SqliteBridgeRepositories } from "../../db/repositories.js";
import type { NormalizedInboundReply } from "../inbound/index.js";
import {
  createReplyResolutionService,
  type ReplyConsumeResult,
  type ReplyPollResult
} from "./reply-resolution-service.js";

export type BridgeReplyResolutionRuntimeDependencies = {
  repositories: Pick<
    SqliteBridgeRepositories,
    "listBindings" | "upsertBinding" | "listAwaitingPromptAnchors"
  >;
  now?: () => Date;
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
      listBindings: deps.repositories.listBindings,
      upsertBinding: deps.repositories.upsertBinding,
      listAwaitingPromptAnchors: deps.repositories.listAwaitingPromptAnchors
    },
    now: deps.now
  });

  return {
    consumeNormalizedReply: service.consumeNormalizedReply,
    pollResolvedReply: service.pollResolvedReply
  };
};
