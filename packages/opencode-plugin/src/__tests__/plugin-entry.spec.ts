import { describe, expect, it, vi } from "vitest";

import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import * as rootEntry from "../index.js";

type PluginContext = {
  config: Record<string, string>;
  _fetchImpl?: typeof fetch;
};

type PluginDeps = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  heartbeatIntervalMs?: number;
  setIntervalImpl?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl?: (id: ReturnType<typeof setInterval>) => void;
  logger?: {
    debug: (message: string, context?: Record<string, unknown>) => void;
    info: (message: string, context?: Record<string, unknown>) => void;
    warn: (message: string, context?: Record<string, unknown>) => void;
    error: (message: string, context?: Record<string, unknown>) => void;
  };
};

type Hooks = {
  tool?: Record<string, unknown>;
  event?: (input: { event: { type: string; properties?: Record<string, unknown> } }) => Promise<void>;
  "tool.execute.after"?: (input: { tool: string; sessionID?: string }, output: unknown) => Promise<void>;
};

const createPluginContext = (): PluginContext => ({
  config: {
    bridgeIngressUrl: "https://bridge.local/plugin-ingress",
    bridgeSharedSecret: "test-shared-secret"
  }
});

const createTimerDeps = (): Pick<PluginDeps, "setIntervalImpl" | "clearIntervalImpl"> => ({
  setIntervalImpl: vi.fn(() => "timer-id" as unknown as ReturnType<typeof setInterval>),
  clearIntervalImpl: vi.fn()
});

const createLogger = () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
});

describe("plugin entry runtime contract", () => {
  it("exports one named plugin function from root entry", () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin;
    expect(plugin).toBeTypeOf("function");
  });

  it("returns only tool hook and registers exactly feishu.awaitHumanReply", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), createTimerDeps());

    expect(Object.keys(hooks).sort()).toEqual(["event", "tool", "tool.execute.after"].sort());
    expect(hooks.tool).toBeTypeOf("object");
    expect(Object.keys(hooks.tool ?? {})).toEqual([FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME]);
  });

  it("returns an event hook function", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), createTimerDeps());

    expect(hooks.event).toBeTypeOf("function");
  });

  it("returns a tool.execute.after hook function", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), createTimerDeps());

    expect(hooks["tool.execute.after"]).toBeTypeOf("function");
  });

  it("event hook updates currentSessionId on session.created", async () => {
    const fetchCalls: string[] = [];
    const fakeFetch = vi.fn(async (url: string) => {
      fetchCalls.push(url);
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    });

    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), {
      ...createTimerDeps(),
      fetchImpl: fakeFetch as unknown as typeof fetch
    });

    await hooks.event?.({
      event: {
        type: "session.created",
        properties: { info: { id: "session-123" } }
      }
    });

    expect(fetchCalls).toHaveLength(2);
  });

  it("event hook delegates to session event handler", async () => {
    const fetchCalls: string[] = [];
    const fakeFetch = vi.fn(async (url: string) => {
      fetchCalls.push(url);
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    });

    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), {
      ...createTimerDeps(),
      fetchImpl: fakeFetch as unknown as typeof fetch
    });

    await hooks.event?.({
      event: {
        type: "session.updated",
        properties: { info: { id: "session-456" }, status: "running" }
      }
    });

    expect(fetchCalls).toHaveLength(2);
  });

  it("event hook catches and logs errors", async () => {
    const logger = createLogger();
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;

    const hooks = await plugin(createPluginContext(), {
      ...createTimerDeps(),
      logger
    });

    const throwingEvent = {
      type: "session.created",
      get properties() {
        throw new Error("event-properties-failed");
      }
    } as unknown as { type: string; properties?: Record<string, unknown> };

    await hooks.event?.({ event: throwingEvent });

    expect(logger.error).toHaveBeenCalledWith(
      "Error in event hook",
      expect.objectContaining({ eventType: "session.created" })
    );
  });

  it("tool.execute.after hook logs tool execution", async () => {
    const logger = createLogger();
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), {
      ...createTimerDeps(),
      logger
    });

    await hooks["tool.execute.after"]?.(
      { tool: FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME, sessionID: "session-789" },
      { ok: true }
    );

    expect(logger.debug).toHaveBeenCalledWith("Tool executed", {
      tool: FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME,
      sessionID: "session-789"
    });
  });

  it("keeps feishu.awaitHumanReply tool registered", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;
    const hooks = await plugin(createPluginContext(), createTimerDeps());

    expect(hooks.tool).toBeDefined();
    expect(Object.keys(hooks.tool ?? {})).toEqual([FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME]);
  });

  it("stops heartbeat on process beforeExit", async () => {
    const processOnSpy = vi.spyOn(process, "on");
    const clearIntervalImpl = vi.fn();
    const setIntervalImpl = vi.fn(() => "timer-id" as unknown as ReturnType<typeof setInterval>);
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<Hooks>;

    await plugin(createPluginContext(), { setIntervalImpl, clearIntervalImpl });

    const beforeExitRegistration = processOnSpy.mock.calls.find(
      ([event]) => event === "beforeExit"
    );
    expect(beforeExitRegistration).toBeDefined();

    const beforeExitHandler = beforeExitRegistration?.[1] as (() => void) | undefined;
    beforeExitHandler?.();

    expect(clearIntervalImpl).toHaveBeenCalledTimes(1);

    processOnSpy.mockRestore();
  });

  it("sends a register_plugin ping to bridge on startup", async () => {
    const fetchCalls: string[] = [];
    const fakeFetch = vi.fn(async (url: string) => {
      fetchCalls.push(url);
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    });

    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: PluginContext,
      deps?: PluginDeps
    ) => Promise<{ tool?: Record<string, unknown> }>;

    await plugin(createPluginContext(), {
      ...createTimerDeps(),
      fetchImpl: fakeFetch as unknown as typeof fetch
    });

    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]).toBe("https://bridge.local/plugin-ingress");
  });
});
