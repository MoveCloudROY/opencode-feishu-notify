import {
  createAwaitHumanReplyTool,
  type AwaitHumanReplyDependencies
} from "../tools/await-human-reply.js";
import { createBridgeWaitClient } from "./bridge-await-human-reply-client.js";

export type RuntimeWaitContractDependencies = {
  bridgeIngressUrl: string;
  bridgeSharedSecret?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: AwaitHumanReplyDependencies["sleep"];
};

export const createRuntimeWaitContractTool = (
  deps: RuntimeWaitContractDependencies
) => {
  const bridgeClient = createBridgeWaitClient({
    bridgeIngressUrl: deps.bridgeIngressUrl,
    bridgeSharedSecret: deps.bridgeSharedSecret,
    env: deps.env,
    fetchImpl: deps.fetchImpl,
    now: deps.now
  });

  return createAwaitHumanReplyTool({
    bridgeClient,
    now: deps.now,
    sleep: deps.sleep
  });
};
