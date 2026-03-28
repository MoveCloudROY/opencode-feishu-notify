import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export * from "./logger.js";
export * from "./event-adapter.js";
export * from "./bridge-publisher.js";
export * from "./transport.js";
export {
  createBridgeWaitClient,
  createBridgeAwaitHumanReplyClient,
  pollBridgeReply
} from "./bridge-await-human-reply-client.js";
export * from "./runtime-wait-contract.js";
export {
  AwaitHumanReplyExpiredError,
  AwaitHumanReplyRejectedError,
  AwaitHumanReplyTimeoutError,
  FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME,
  createAwaitHumanReplyTool,
  isRetryableAwaitHumanReplyRejection,
  type AwaitHumanReplyBridgeClient,
  type AwaitHumanReplyDependencies,
  type AwaitHumanReplyInput,
  type AwaitHumanReplyPollResult,
  type AwaitHumanReplyResolved
} from "../tools/await-human-reply.js";

export function getPluginWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "opencode-feishu-plugin" });
}
