import { type OpenCodeLogger } from "../logger.js";
type SessionEventInput = {
    type: string;
    properties?: Record<string, unknown>;
};
type SessionMappedType = "task.completed" | "task.interrupted";
type SessionEventOperation = {
    operation: "session_event";
    sessionId: string;
    eventType: string;
    mappedType?: SessionMappedType;
    payload: Record<string, unknown>;
};
export declare const mapOpenCodeEventToSessionEventPayload: (eventType: string, sessionId: string, payload: Record<string, unknown>) => SessionEventOperation;
export type SessionEventHandlerDeps = {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
    getSessionId: () => string | null;
    defaultOpenId: string;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    logger?: OpenCodeLogger;
};
export declare const createSessionEventHandler: (deps: SessionEventHandlerDeps) => {
    handleEvent(event: SessionEventInput): Promise<void>;
};
export {};
