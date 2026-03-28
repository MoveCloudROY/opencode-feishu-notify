import type { AwaitHumanReplyBridgeClient } from "./await-human-reply.js";
type BridgeWaitClientDependencies = {
    bridgeIngressUrl?: string;
    bridgeSharedSecret?: string;
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
    now?: () => Date;
    requestIdFactory?: () => string;
};
export declare const createBridgeAwaitHumanReplyClient: (deps: BridgeWaitClientDependencies) => AwaitHumanReplyBridgeClient;
export {};
