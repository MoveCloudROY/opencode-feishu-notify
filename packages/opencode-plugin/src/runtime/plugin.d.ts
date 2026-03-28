import { type OpenCodeLogger } from "../logger.js";
type PluginContext = {
    config: Record<string, string>;
    _fetchImpl?: typeof fetch;
    client?: {
        session: {
            prompt: (opts: {
                path: {
                    id: string;
                };
                body: {
                    parts: Array<{
                        type: string;
                        text: string;
                    }>;
                    noReply?: boolean;
                };
            }) => Promise<void>;
        };
        event: {
            subscribe: () => Promise<{
                stream: AsyncIterable<{
                    type: string;
                    properties?: Record<string, unknown>;
                }>;
            }>;
        };
    };
    project?: {
        id?: string;
    };
};
type PluginDeps = {
    _fetchImpl?: typeof fetch;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    heartbeatIntervalMs?: number;
    setIntervalImpl?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
    clearIntervalImpl?: (id: ReturnType<typeof setInterval>) => void;
    logger?: OpenCodeLogger;
};
type Hooks = {
    tool?: Record<string, unknown>;
    event?: (input: {
        event: {
            type: string;
            properties?: Record<string, unknown>;
        };
    }) => Promise<void>;
    "tool.execute.after"?: (input: {
        tool: string;
        sessionID?: string;
    }, output: unknown) => Promise<void>;
};
export declare function plugin(ctx: PluginContext, _deps?: PluginDeps): Promise<Hooks>;
export {};
