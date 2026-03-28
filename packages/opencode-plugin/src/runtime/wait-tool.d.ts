import { z } from "zod";
declare const WaitToolArgsSchema: z.ZodObject<{
    openId: z.ZodString;
    prompt: z.ZodString;
    timeoutMs: z.ZodDefault<z.ZodNumber>;
    pollIntervalMs: z.ZodDefault<z.ZodNumber>;
    correlationId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type WaitToolArgs = z.infer<typeof WaitToolArgsSchema>;
export type WaitToolDependencies = {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
};
type WaitToolContext = {
    sessionID: string;
    metadata: (data: unknown) => void;
};
export declare const createWaitTool: (deps: WaitToolDependencies) => {
    description: string;
    args: z.ZodObject<{
        openId: z.ZodString;
        prompt: z.ZodString;
        timeoutMs: z.ZodDefault<z.ZodNumber>;
        pollIntervalMs: z.ZodDefault<z.ZodNumber>;
        correlationId: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>;
    execute(args: WaitToolArgs, context: WaitToolContext): Promise<string>;
};
export {};
