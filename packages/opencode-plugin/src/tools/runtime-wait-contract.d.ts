import { type AwaitHumanReplyDependencies } from "./await-human-reply.js";
export type RuntimeWaitContractDependencies = {
    bridgeIngressUrl: string;
    bridgeSharedSecret?: string;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    sleep?: AwaitHumanReplyDependencies["sleep"];
};
export declare const createRuntimeWaitContractTool: (deps: RuntimeWaitContractDependencies) => {
    name: "feishu.awaitHumanReply";
    execute(inputRaw: import("./await-human-reply.js").AwaitHumanReplyInput): Promise<import("./await-human-reply.js").AwaitHumanReplyResolved>;
};
