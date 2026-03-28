import { type OpenCodeLogger } from "../logger.js";
export type HeartbeatDeps = {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
    intervalMs?: number;
    getSessionId: () => string | null;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    setIntervalImpl?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearIntervalImpl?: (id: ReturnType<typeof setInterval>) => void;
    logger?: OpenCodeLogger;
};
export declare const createHeartbeat: (deps: HeartbeatDeps) => {
    start(): void;
    stop(): void;
    isRunning(): boolean;
};
