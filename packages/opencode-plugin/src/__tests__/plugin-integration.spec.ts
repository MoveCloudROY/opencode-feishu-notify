import { describe, expect, it, vi } from "vitest";

import { plugin } from "../runtime/plugin.js";
import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";

type PluginContext = {
  config: {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
    openId: string;
  };
};

type PluginDeps = {
  fetchImpl: typeof fetch;
  setIntervalImpl: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl: (id: ReturnType<typeof setInterval>) => void;
  now: () => Date;
  heartbeatIntervalMs: number;
  logger: {
    debug: (message: string, context?: Record<string, unknown>) => void;
    info: (message: string, context?: Record<string, unknown>) => void;
    warn: (message: string, context?: Record<string, unknown>) => void;
    error: (message: string, context?: Record<string, unknown>) => void;
  };
};

const createContext = (): PluginContext => ({
  config: {
    bridgeIngressUrl: "https://bridge.test/plugin-ingress",
    bridgeSharedSecret: "test-shared-secret-min-16",
    openId: "ou_test123"
  }
});

const createFetchOk = () =>
  vi.fn(async () => new Response(JSON.stringify({ accepted: true }), { status: 202 })) as unknown as typeof fetch;

const createDeps = (overrides: Partial<PluginDeps> = {}): PluginDeps => {
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn()
  };

  return {
    fetchImpl: createFetchOk(),
    setIntervalImpl: vi.fn(() => 42 as unknown as ReturnType<typeof setInterval>),
    clearIntervalImpl: vi.fn(),
    now: vi.fn(() => new Date("2026-01-01T00:00:00.000Z")),
    heartbeatIntervalMs: 100,
    logger,
    ...overrides
  };
};

const getOperationBodies = (fetchMock: ReturnType<typeof vi.fn>) => {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)));
};

describe("plugin integration lifecycle", () => {
  it("runs startup sequence: register ping + heartbeat start", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    const fetchMock = deps.fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const operations = getOperationBodies(fetchMock);

    expect(operations[0].operation.operation).toBe("register_plugin");
    expect(deps.setIntervalImpl).toHaveBeenCalledTimes(1);
    expect(deps.setIntervalImpl).toHaveBeenCalledWith(expect.any(Function), 100);
    expect(hooks.event).toBeTypeOf("function");
  });

  it("tracks session.created and uses sessionId in heartbeat", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    await hooks.event?.({
      event: {
        type: "session.created",
        properties: { info: { id: "ses-abc123" } }
      }
    });

    const heartbeatCallback = (deps.setIntervalImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as
      | (() => Promise<void>)
      | undefined;
    await heartbeatCallback?.();

    const fetchMock = deps.fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const operations = getOperationBodies(fetchMock);
    const heartbeatOperation = operations.find(
      (payload) => payload?.operation?.operation === "heartbeat"
    )?.operation;

    expect(heartbeatOperation).toBeDefined();
    expect(heartbeatOperation.sessionId).toBe("ses-abc123");
  });

  it("maps session.idle to task.completed in session_event", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    await hooks.event?.({ event: { type: "session.created", properties: { info: { id: "ses-abc123" } } } });
    await hooks.event?.({ event: { type: "session.idle", properties: { sessionID: "ses-abc123" } } });

    const fetchMock = deps.fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const operations = getOperationBodies(fetchMock);
    const sessionEventOp = operations.find(
      (payload) =>
        payload?.operation?.operation === "session_event" &&
        payload?.operation?.eventType === "session.idle"
    )?.operation;

    expect(sessionEventOp).toBeDefined();
    expect(sessionEventOp.mappedType).toBe("task.completed");
    expect(sessionEventOp.sessionId).toBe("ses-abc123");
  });

  it("maps session.error to task.interrupted in session_event", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    await hooks.event?.({ event: { type: "session.created", properties: { info: { id: "ses-abc123" } } } });
    await hooks.event?.({ event: { type: "session.error", properties: { sessionID: "ses-abc123" } } });

    const fetchMock = deps.fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const operations = getOperationBodies(fetchMock);
    const sessionEventOp = operations.find(
      (payload) =>
        payload?.operation?.operation === "session_event" &&
        payload?.operation?.eventType === "session.error"
    )?.operation;

    expect(sessionEventOp).toBeDefined();
    expect(sessionEventOp.mappedType).toBe("task.interrupted");
    expect(sessionEventOp.sessionId).toBe("ses-abc123");
  });

  it("isolates event hook errors and does not propagate", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    const throwingEvent = {
      type: "session.created",
      get properties() {
        throw new Error("boom");
      }
    } as unknown as { type: string; properties?: Record<string, unknown> };

    await expect(hooks.event?.({ event: throwingEvent })).resolves.toBeUndefined();
    await expect(
      hooks.event?.({ event: { type: "session.created", properties: { info: { id: "ses-abc123" } } } })
    ).resolves.toBeUndefined();

    expect(deps.logger.error).toHaveBeenCalledWith(
      "Error in event hook",
      expect.objectContaining({ eventType: "session.created" })
    );
  });

  it("isolates heartbeat send errors and keeps subsequent heartbeats running", async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error("network-down");
    }) as unknown as typeof fetch;
    const deps = createDeps({ fetchImpl: failingFetch });
    const hooks = await plugin(createContext(), deps);

    await hooks.event?.({ event: { type: "session.created", properties: { info: { id: "ses-abc123" } } } });

    const heartbeatCallback = (deps.setIntervalImpl as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as
      | (() => Promise<void>)
      | undefined;

    expect(heartbeatCallback).toBeTypeOf("function");
    expect(() => heartbeatCallback?.()).not.toThrow();
    await Promise.resolve();
    expect(() => heartbeatCallback?.()).not.toThrow();
    await Promise.resolve();

    const operations = getOperationBodies(failingFetch as unknown as ReturnType<typeof vi.fn>);
    const heartbeatOps = operations.filter((payload) => payload?.operation?.operation === "heartbeat");

    expect(heartbeatOps).toHaveLength(2);
    expect(deps.logger.error).toHaveBeenCalledWith(
      "Failed to send plugin heartbeat",
      expect.objectContaining({ sessionId: "ses-abc123" })
    );
  });

  it("tool.execute.after hook logs tool name", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    await hooks["tool.execute.after"]?.({ tool: "my.tool", sessionID: "ses-abc123" }, { ok: true });

    expect(deps.logger.debug).toHaveBeenCalledWith("Tool executed", {
      tool: "my.tool",
      sessionID: "ses-abc123"
    });
  });

  it("registers feishu.awaitHumanReply in tool hooks", async () => {
    const deps = createDeps();
    const hooks = await plugin(createContext(), deps);

    expect(hooks.tool).toBeDefined();
    expect(Object.keys(hooks.tool ?? {})).toContain(FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME);
  });
});
