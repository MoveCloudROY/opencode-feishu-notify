import {
  createAwaitHumanReplyTool,
  type AwaitHumanReplyDependencies
} from "./await-human-reply.js";
import { createBridgeAwaitHumanReplyClient } from "./bridge-wait-client.js";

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
  const bridgeClient = createBridgeAwaitHumanReplyClient({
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
