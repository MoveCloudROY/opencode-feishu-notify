import { z } from "zod";
import { type OpenCodeLifecycleObservation, type OpenCodeLifecycleStatus, type V1DomainEvent } from "@feishu-opencode/shared";
import { type OpenCodeLogger } from "./logger.js";
declare const OpenCodeHookEventSchema: z.ZodObject<{
    status: z.ZodString;
    taskId: z.ZodString;
    openId: z.ZodString;
    observedAt: z.ZodString;
    correlationId: z.ZodOptional<z.ZodString>;
    payload: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
}, z.core.$strip>;
export type OpenCodeHookEvent = z.infer<typeof OpenCodeHookEventSchema>;
export type EventAdapterDependencies = {
    logger?: OpenCodeLogger;
};
export declare const createEventAdapter: (deps?: EventAdapterDependencies) => {
    fromHookEvent(eventInput: OpenCodeHookEvent): V1DomainEvent | null;
    fromAwaitingHumanReplyBoundary(observationInput: Omit<OpenCodeLifecycleObservation, "status"> & {
        status?: OpenCodeLifecycleStatus;
    }): V1DomainEvent;
    fromSessionLifecycleEvent(input: {
        sessionId: string;
        eventType: "session.idle" | "session.error";
        openId: string;
        observedAt: string;
        payload?: Record<string, unknown>;
    }): V1DomainEvent;
};
export {};
