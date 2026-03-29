import { resolvePluginConfig } from "../config.js";
import { createNoopLogger, type OpenCodeLogger } from "../sdk/logger.js";
import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import { createHeartbeat } from "./heartbeat.js";
import { sendRegisterPlugin } from "./register-plugin.js";
import { createSessionEventHandler } from "./session-event-handler.js";
import { createWaitTool } from "./wait-tool.js";

type PluginContext = {
  config?: Record<string, string>;
  _fetchImpl?: typeof fetch;
  client?: {
    session: {
      prompt: (opts: {
        path: { id: string };
        body: { parts: Array<{ type: string; text: string }>; noReply?: boolean };
      }) => Promise<void>;
    };
    event: {
      subscribe: () => Promise<{
        stream: AsyncIterable<{ type: string; properties?: Record<string, unknown> }>;
      }>;
    };
  };
  project?: { id?: string };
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
  event?: (input: { event: { type: string; properties?: Record<string, unknown> } }) => Promise<void>;
  "tool.execute.after"?: (input: { tool: string; sessionID?: string }, output: unknown) => Promise<void>;
};

export async function plugin(ctx: PluginContext, _deps?: PluginDeps): Promise<Hooks> {
  const fetchImpl = _deps?.fetchImpl ?? _deps?._fetchImpl ?? ctx._fetchImpl;
  const logger = _deps?.logger ?? createNoopLogger();

  const config = resolvePluginConfig({
    bridgeIngressUrl: ctx.config?.bridgeIngressUrl,
    bridgeSharedSecret: ctx.config?.bridgeSharedSecret,
    feishuOpenId: ctx.config?.feishuOpenId,
    openId: ctx.config?.openId,
    env: process.env
  });

  await sendRegisterPlugin({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret,
    fetchImpl,
    now: _deps?.now
  });

  let currentSessionId: string | null = null;

  const heartbeat = createHeartbeat({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret,
    intervalMs: _deps?.heartbeatIntervalMs,
    getSessionId: () => currentSessionId,
    fetchImpl,
    now: _deps?.now,
    setIntervalImpl: _deps?.setIntervalImpl,
    clearIntervalImpl: _deps?.clearIntervalImpl,
    logger
  });
  heartbeat.start();

  const sessionEventHandler = createSessionEventHandler({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret,
    getSessionId: () => currentSessionId,
    defaultOpenId: config.feishuOpenId ?? "unknown",
    fetchImpl,
    now: _deps?.now,
    logger
  });

  const waitTool = createWaitTool({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret,
    fetchImpl,
    now: _deps?.now
  });

  process.on("beforeExit", () => heartbeat.stop());

  return {
    tool: {
      [FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME]: waitTool
    },
    event: async ({ event }: { event: { type: string; properties?: Record<string, unknown> } }) => {
      try {
        if (
          (event.type === "session.created" || event.type === "session.updated") &&
          typeof (event.properties as any)?.info?.id === "string"
        ) {
          currentSessionId = (event.properties as any).info.id;
        } else if (
          (event.type === "session.idle" || event.type === "session.error") &&
          typeof event.properties?.sessionID === "string" &&
          !currentSessionId
        ) {
          currentSessionId = event.properties.sessionID as string;
        }

        await sessionEventHandler.handleEvent(event);
      } catch (err) {
        logger.error("Error in event hook", { error: err, eventType: event.type });
      }
    },
    "tool.execute.after": async (input: { tool: string; sessionID?: string }, _output: unknown) => {
      try {
        logger.debug("Tool executed", { tool: input.tool, sessionID: input.sessionID });
      } catch (err) {
        logger.error("Error in tool.execute.after hook", { error: err });
      }
    }
  };
}
