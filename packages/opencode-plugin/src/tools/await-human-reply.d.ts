import { z } from "zod";
import type { V1DomainEvent } from "@feishu-opencode/shared";
export declare const FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME: "feishu.awaitHumanReply";
declare const AwaitHumanReplyInputSchema: z.ZodObject<{
    taskId: z.ZodString;
    openId: z.ZodString;
    correlationId: z.ZodString;
    prompt: z.ZodString;
    observedAt: z.ZodString;
    expiresAt: z.ZodString;
    timeoutMs: z.ZodDefault<z.ZodNumber>;
    pollIntervalMs: z.ZodDefault<z.ZodNumber>;
}, z.core.$strip>;
declare const AwaitHumanReplyResolvedSchema: z.ZodObject<{
    sourceEventType: z.ZodUnion<readonly [z.ZodLiteral<"im.message.receive_v1">, z.ZodLiteral<"card.action.trigger">]>;
    dedupeKey: z.ZodString;
    openId: z.ZodString;
    taskId: z.ZodString;
    correlationId: z.ZodString;
    receivedAt: z.ZodString;
    messageId: z.ZodOptional<z.ZodString>;
    actionTag: z.ZodOptional<z.ZodString>;
    replyText: z.ZodOptional<z.ZodString>;
    body: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
}, z.core.$strip>;
export type AwaitHumanReplyInput = z.infer<typeof AwaitHumanReplyInputSchema>;
export type AwaitHumanReplyResolved = z.infer<typeof AwaitHumanReplyResolvedSchema>;
export type AwaitHumanReplyPollResult = {
    status: "pending";
} | {
    status: "success";
    reply: AwaitHumanReplyResolved;
} | {
    status: "expired";
    reason: "binding_expired" | "binding_not_active";
} | {
    status: "rejected";
    reason: "duplicate_reply" | "stale_no_active_binding" | "stale_binding_expired" | "stale_correlation_mismatch" | "ambiguous_multiple_active_bindings" | "ambiguous_anchor_mapping";
    continueWaiting: boolean;
};
export type AwaitHumanReplyBridgeClient = {
    upsertAwaitingBinding: (input: {
        correlationId: string;
        taskId: string;
        openId: string;
        createdAt: string;
        expiresAt: string;
    }) => Promise<void>;
    publishAwaitingHumanReplyEvent: (event: V1DomainEvent) => Promise<void>;
    pollReply: (input: {
        openId: string;
        correlationId: string;
        nowIso: string;
    }) => Promise<AwaitHumanReplyPollResult>;
};
export type AwaitHumanReplyDependencies = {
    bridgeClient: AwaitHumanReplyBridgeClient;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
};
export declare class AwaitHumanReplyTimeoutError extends Error {
    constructor(message?: string);
}
export declare class AwaitHumanReplyExpiredError extends Error {
    constructor(message?: string);
}
export declare class AwaitHumanReplyRejectedError extends Error {
    readonly reason: RejectedPoll["reason"];
    constructor(reason: RejectedPoll["reason"]);
}
type RejectedPoll = Extract<AwaitHumanReplyPollResult, {
    status: "rejected";
}>;
export declare const createAwaitHumanReplyTool: (deps: AwaitHumanReplyDependencies) => {
    name: "feishu.awaitHumanReply";
    execute(inputRaw: AwaitHumanReplyInput): Promise<AwaitHumanReplyResolved>;
};
export declare const isRetryableAwaitHumanReplyRejection: (rejected: RejectedPoll) => boolean;
export {};
