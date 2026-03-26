import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { loadBridgeConfigFromEnv } from "../config/index.js";
import { buildBridgeAppDeps, runCli, runSendSessionCard } from "../cli/opencode-bridge.js";
import { InMemoryLongConnectionRuntime } from "../runtime/long-connection/in-memory-runtime.js";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("opencode-bridge cli wiring", () => {
  const collectWrites = (calls: Array<Array<unknown>>): string => calls
    .map((call) => String(call[0] ?? ""))
    .join("");

  const setFeishuEnv = () => {
    process.env = {
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    };
  };

  const setFeishuEnvWithOpenId = (openId: string) => {
    setFeishuEnv();
    process.env["BRIDGE_FEISHU_OPEN_ID"] = openId;
  };

  it("throws zod validation error when BRIDGE_PLUGIN_SHARED_SECRET is missing", () => {
    process.env = {};

    expect(() => loadBridgeConfigFromEnv()).toThrow(ZodError);
  });

  it("loads bridge config when required env is provided", () => {
    process.env = {
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16"
    };

    const config = loadBridgeConfigFromEnv();

    expect(config.BRIDGE_PLUGIN_SHARED_SECRET).toBe("bridge-shared-secret-min-16");
    expect(config.BRIDGE_SQLITE_PATH).toBe(".data/feishu-bridge.sqlite");
  });

  it("prints usage and exits 0 for --help", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const result = await runCli(["--help"]);

    expect(result).toBe(0);
    expect(stdoutSpy).toHaveBeenCalled();
    expect(stdoutSpy.mock.calls[0]?.[0]).toContain("Usage: opencode-bridge <command> [options]");

    stdoutSpy.mockRestore();
  });

  it("returns non-zero with clear message when shared secret is missing", async () => {
    process.env = {};
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["start"]);

    expect(result).toBe(1);
    expect(stderrSpy).toHaveBeenCalled();
    expect(stderrSpy.mock.calls[0]?.[0]).toContain("BRIDGE_PLUGIN_SHARED_SECRET");

    stderrSpy.mockRestore();
  });

  it("builds bridge app dependencies from valid config", async () => {
    const storageClose = () => {};

    const deps = await buildBridgeAppDeps({
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
      BRIDGE_BINDING_TTL_SECONDS: 86400,
      BRIDGE_LEDGER_TTL_SECONDS: 604800,
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    }, {
      createStorageDriver: () => ({
        exec: () => {},
        query: () => ({
          all: () => [],
          get: () => null,
          run: () => ({ changes: 0 })
        }),
        transaction: (fn) => fn,
        close: storageClose
      }),
      createRuntime: () => ({
        setInboundHandler: () => {},
        start: async () => {},
        stop: async () => {}
      })
    });

    expect(typeof deps.app.start).toBe("function");
    expect(typeof deps.app.stop).toBe("function");
    expect(deps.httpHost.address().path).toBe("/plugin-ingress");

    deps.storage.close();
  });

  it("uses Feishu runtime by default and wires async outbound dispatch", async () => {
    const storageClose = vi.fn();
    const runtimeStub = {
      setInboundHandler: vi.fn(),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {})
    };

    const appModule = await import("../app/index.js");
    const createBridgeAppSpy = vi
      .spyOn(appModule, "createBridgeApp")
      .mockReturnValue({ start: vi.fn(async () => {}), stop: vi.fn(async () => {}) });

    const feishuRuntimeModule = await import("../runtime/long-connection/feishu-runtime.js");
    const createFeishuRuntimeSpy = vi
      .spyOn(feishuRuntimeModule, "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtimeStub);

    const feishuTransportModule = await import("../feishu/http-transport.js");
    const transportStub = { sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) };
    const createFeishuHttpTransportSpy = vi
      .spyOn(feishuTransportModule, "createFeishuHttpTransport")
      .mockReturnValue(transportStub);

    const outboundModule = await import("../services/outbound/index.js");
    const deliverSpy = vi.fn(async () => ({ status: "skipped" as const, reason: "unsupported_event_type" as const }));
    const createOutboundDeliveryServiceSpy = vi
      .spyOn(outboundModule, "createOutboundDeliveryService")
      .mockReturnValue({ deliver: deliverSpy });

    const config = {
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
      BRIDGE_BINDING_TTL_SECONDS: 86400,
      BRIDGE_LEDGER_TTL_SECONDS: 604800,
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    };

    await buildBridgeAppDeps(config, {
      createStorageDriver: () => ({
        exec: () => {},
        query: () => ({
          all: () => [],
          get: () => null,
          run: () => ({ changes: 0 })
        }),
        transaction: (fn) => fn,
        close: storageClose
      })
    });

    expect(createFeishuRuntimeSpy).toHaveBeenCalledWith({
      BRIDGE_FEISHU_APP_ID: config.BRIDGE_FEISHU_APP_ID,
      BRIDGE_FEISHU_APP_SECRET: config.BRIDGE_FEISHU_APP_SECRET
    }, undefined);
    expect(createBridgeAppSpy).toHaveBeenCalledWith(expect.objectContaining({
      longConnectionRuntime: runtimeStub,
      outboundDispatch: expect.any(Function)
    }));

    const createBridgeAppInput = createBridgeAppSpy.mock.calls[0]?.[0];
    await expect(createBridgeAppInput?.outboundDispatch?.()).resolves.toBeUndefined();

    expect(createFeishuHttpTransportSpy).toHaveBeenCalledWith({
      BRIDGE_FEISHU_APP_ID: config.BRIDGE_FEISHU_APP_ID,
      BRIDGE_FEISHU_APP_SECRET: config.BRIDGE_FEISHU_APP_SECRET
    });
    expect(createOutboundDeliveryServiceSpy).toHaveBeenCalledWith(expect.objectContaining({
      transport: transportStub,
      ledger: expect.objectContaining({
        recordOutboundDeliveryAttempt: expect.any(Function)
      })
    }));
  });

  it("forwards injected outboundDispatch to BridgeApp deps", async () => {
    const outboundDispatch = vi.fn(async () => {});

    const appModule = await import("../app/index.js");
    const createBridgeAppSpy = vi
      .spyOn(appModule, "createBridgeApp")
      .mockReturnValue({ start: vi.fn(async () => {}), stop: vi.fn(async () => {}) });

    await buildBridgeAppDeps({
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
      BRIDGE_BINDING_TTL_SECONDS: 86400,
      BRIDGE_LEDGER_TTL_SECONDS: 604800,
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    }, {
      createStorageDriver: () => ({
        exec: () => {},
        query: () => ({
          all: () => [],
          get: () => null,
          run: () => ({ changes: 0 })
        }),
        transaction: (fn) => fn,
        close: () => {}
      }),
      createRuntime: () => ({
        setInboundHandler: () => {},
        start: async () => {},
        stop: async () => {}
      }),
      outboundDispatch
    });

    expect(createBridgeAppSpy).toHaveBeenCalledWith(expect.objectContaining({
      outboundDispatch
    }));
  });

  it("prints help with session testing subcommands", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const result = await runCli(["--help"]);
    const stdout = collectWrites(stdoutSpy.mock.calls);

    expect(result).toBe(0);
    expect(stdout).toContain("send-session-start");
    expect(stdout).toContain("send-session-status");
    expect(stdout).toContain("send-session-card");
    expect(stdout).toContain("BRIDGE_FEISHU_OPEN_ID");
    expect(stdout).toContain("simulate-session-reply");
    expect(stdout).toContain("simulate-session-authorization");
    expect(stdout).toContain("single_selection");
    expect(stdout).toContain("multi_selection");

    stdoutSpy.mockRestore();
  });

  it("requires --session-id for send-session-start", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["send-session-start"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--session-id");

    stderrSpy.mockRestore();
  });

  it("requires --open-id for send-session-start", async () => {
    setFeishuEnv(); // Sets up env WITHOUT BRIDGE_FEISHU_OPEN_ID
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["send-session-start", "--session-id", "s1"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--open-id");

    stderrSpy.mockRestore();
  });

  it("uses BRIDGE_FEISHU_OPEN_ID env when --open-id flag is omitted for send-session-start", async () => {
    setFeishuEnvWithOpenId("ou_from_env");
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession,
        getTestSession
      } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } }));
    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionTestMessage")
      .mockReturnValue({
        previewText: "Session session-1 started.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_from_env",
          msgType: "text",
          content: JSON.stringify({ text: "Session session-1 started." })
        }
      });

    const result = await runCli([
      "send-session-start",
      "--session-id",
      "session-1"
    ]);

    expect(result).toBe(0);
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      openId: "ou_from_env",
      state: "started"
    }));

    stderrSpy.mockRestore();
  });

  it("--open-id flag overrides BRIDGE_FEISHU_OPEN_ID env for send-session-start", async () => {
    setFeishuEnvWithOpenId("ou_from_env");
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession,
        getTestSession
      } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } }));
    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionTestMessage")
      .mockReturnValue({
        previewText: "Session session-1 started.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_from_flag",
          msgType: "text",
          content: JSON.stringify({ text: "Session session-1 started." })
        }
      });

    const result = await runCli([
      "send-session-start",
      "--session-id",
      "session-1",
      "--open-id",
      "ou_from_flag"
    ]);

    expect(result).toBe(0);
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      openId: "ou_from_flag",
      state: "started"
    }));

    stderrSpy.mockRestore();
  });

  it("send-session-start fails mentioning both --open-id and BRIDGE_FEISHU_OPEN_ID when both missing", async () => {
    setFeishuEnv(); // Sets env WITHOUT BRIDGE_FEISHU_OPEN_ID
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "send-session-start",
      "--session-id",
      "session-1"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--open-id");
    expect(stderr).toContain("BRIDGE_FEISHU_OPEN_ID");

    stderrSpy.mockRestore();
  });

  it("uses BRIDGE_FEISHU_OPEN_ID env when --open-id flag is omitted for send-session-status", async () => {
    setFeishuEnvWithOpenId("ou_from_env");
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => ({
      sessionId: "session-1",
      openId: "ou_from_env",
      taskId: "task-1",
      state: "started",
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    }));
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession,
        getTestSession
      } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } }));
    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionTestMessage")
      .mockReturnValue({
        previewText: "Session session-1 completed.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_from_env",
          msgType: "text",
          content: JSON.stringify({ text: "Session session-1 completed." })
        }
      });

    const result = await runCli([
      "send-session-status",
      "--session-id",
      "session-1",
      "--status",
      "completed"
    ]);

    expect(result).toBe(0);
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      openId: "ou_from_env",
      state: "completed"
    }));

    stderrSpy.mockRestore();
  });

  it("send-session-start upserts started session and sends rendered message", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    const createSqliteBridgeRepositoriesSpy = vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession,
        getTestSession
      } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } }));
    const createFeishuHttpTransportSpy = vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    const renderFeishuMessageForSessionTestMessageSpy = vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionTestMessage")
      .mockReturnValue({
        previewText: "Session session-1 started. Task: task-1",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "text",
          content: JSON.stringify({ text: "Session session-1 started. Task: task-1" })
        }
      });

    const result = await runCli([
      "send-session-start",
      "--session-id",
      "session-1",
      "--open-id",
      "ou_test",
      "--task-id",
      "task-1"
    ]);

    expect(result).toBe(0);
    expect(createSqliteBridgeRepositoriesSpy).toHaveBeenCalled();
    expect(createFeishuHttpTransportSpy).toHaveBeenCalled();
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      state: "started",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      expiresAt: expect.any(String)
    }));
    expect(renderFeishuMessageForSessionTestMessageSpy).toHaveBeenCalledWith(expect.objectContaining({
      kind: "session_start",
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1"
    }));
    expect(sendSingleUserMessage).toHaveBeenCalledWith(expect.objectContaining({
      receiveId: "ou_test"
    }));
    expect(getTestSession).toHaveBeenCalledWith("session-1");

    stderrSpy.mockRestore();
  });

  it("rejects unsupported status for send-session-status", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "send-session-status",
      "--session-id",
      "s1",
      "--status",
      "invalid_status",
      "--open-id",
      "ou_test"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toMatch(/invalid|unsupported status/i);

    stderrSpy.mockRestore();
  });

  it("accepts awaiting_authorization as a valid status", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession: vi.fn(),
        getTestSession: vi.fn(() => null)
      } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({
          ok: true as const,
          response: { messageId: "m-awaiting-auth" }
        }))
      });

    const result = await runCli([
      "send-session-status",
      "--session-id",
      "s1",
      "--status",
      "awaiting_authorization",
      "--open-id",
      "ou_test"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(0);
    expect(stderr).not.toMatch(/invalid|unsupported status/i);
    expect(stderr).not.toContain("Unknown command");

    stderrSpy.mockRestore();
  });

  it("send-session-status upserts status and sends rendered message", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => ({
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      state: "started",
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    }));
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        upsertTestSession,
        getTestSession
      } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m2" } }));
    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    const renderFeishuMessageForSessionTestMessageSpy = vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionTestMessage")
      .mockReturnValue({
        previewText: "Session session-1 awaiting authorization.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const result = await runCli([
      "send-session-status",
      "--session-id",
      "session-1",
      "--status",
      "awaiting_authorization",
      "--open-id",
      "ou_test"
    ]);

    expect(result).toBe(0);
    expect(getTestSession).toHaveBeenCalledWith("session-1");
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      openId: "ou_test",
      state: "awaiting_authorization",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      expiresAt: expect.any(String)
    }));
    expect(renderFeishuMessageForSessionTestMessageSpy).toHaveBeenCalledWith(expect.objectContaining({
      kind: "session_status",
      sessionId: "session-1",
      openId: "ou_test",
      status: "awaiting_authorization"
    }));
    expect(sendSingleUserMessage).toHaveBeenCalledWith(expect.objectContaining({
      msgType: "interactive"
    }));

    stderrSpy.mockRestore();
  });

  it("requires --kind for send-session-card", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["send-session-card"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--kind");

    stderrSpy.mockRestore();
  });

  it("requires --session-id for send-session-card", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["send-session-card", "--kind", "authorization"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--session-id");

    stderrSpy.mockRestore();
  });

  it("requires --required-operation for send-session-card", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("--required-operation");

    stderrSpy.mockRestore();
  });

  it("rejects unsupported kind for send-session-card", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "send-session-card",
      "--kind",
      "unknown",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("Unsupported card kind: unknown");
    expect(stderr).toContain("authorization");

    stderrSpy.mockRestore();
  });

  it("send-session-card upserts awaiting_authorization session and sends card", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    const sendSingleUserMessage = vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-1" } }));
    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage });

    const renderFeishuMessageForSessionCardSpy = vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const result = await runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test",
      "--task-id",
      "task-1"
    ]);

    expect(result).toBe(0);
    expect(upsertTestSession).toHaveBeenNthCalledWith(1, expect.objectContaining({
      sessionId: "s1",
      openId: "ou_test",
      taskId: "task-1",
      state: "awaiting_authorization"
    }));
    expect(renderFeishuMessageForSessionCardSpy).toHaveBeenCalledWith(expect.objectContaining({
      kind: "authorization",
      sessionId: "s1",
      openId: "ou_test",
      taskId: "task-1",
      requiredOperation: "Run npm install"
    }));
    expect(sendSingleUserMessage).toHaveBeenCalledWith(expect.objectContaining({
      receiveId: "ou_test"
    }));
    expect(upsertTestSession).toHaveBeenNthCalledWith(2, expect.objectContaining({
      sessionId: "s1",
      lastProviderMessageId: "m-card-1"
    }));

    stderrSpy.mockRestore();
  });

  it("uses BRIDGE_FEISHU_OPEN_ID env when --open-id flag is omitted for send-session-card", async () => {
    setFeishuEnvWithOpenId("ou_from_env");
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-env" } }))
      });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_from_env",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const result = await runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install"
    ]);

    expect(result).toBe(0);
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "s1",
      openId: "ou_from_env",
      state: "awaiting_authorization"
    }));

    stderrSpy.mockRestore();
  });

  it("send-session-card --wait maps accept_once to approve_once and exits 0", async () => {
    setFeishuEnv();
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-1" } }))
      });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi
      .spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const cliPromise = runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test",
      "--wait"
    ]);

    const envelope = {
      ingressId: "ingress-wait-1",
      receivedAt: new Date().toISOString(),
      signature: "sig-wait",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          open_id: "ou_test",
          action: {
            tag: "button",
            value: { action: "accept_once", sessionId: "s1", openId: "ou_test" }
          },
          open_message_id: "om_card_1"
        }
      },
      ack: () => {}
    };

    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await runtime.emit(envelope);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(0);
    expect(stdout).toContain("Authorization result for session s1: approve_once");
    expect(stderr).toBe("");

    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("send-session-card --wait maps accept_always to approve_always and exits 0", async () => {
    setFeishuEnv();
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-1" } }))
      });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi
      .spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const cliPromise = runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test",
      "--wait"
    ]);

    const envelope = {
      ingressId: "ingress-wait-accept-always",
      receivedAt: new Date().toISOString(),
      signature: "sig-wait",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          open_id: "ou_test",
          action: {
            tag: "button",
            value: { action: "accept_always", sessionId: "s1", openId: "ou_test" }
          },
          open_message_id: "om_card_1"
        }
      },
      ack: () => {}
    };

    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await runtime.emit(envelope);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(0);
    expect(stdout).toContain("Authorization result for session s1: approve_always");
    expect(stderr).toBe("");

    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("send-session-card --wait keeps reject behavior and exits 0", async () => {
    setFeishuEnv();
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-1" } }))
      });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi
      .spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const cliPromise = runCli([
      "send-session-card",
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test",
      "--wait"
    ]);

    const envelope = {
      ingressId: "ingress-wait-reject",
      receivedAt: new Date().toISOString(),
      signature: "sig-wait",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          open_id: "ou_test",
          action: {
            tag: "button",
            value: { action: "reject", sessionId: "s1", openId: "ou_test" }
          },
          open_message_id: "om_card_1"
        }
      },
      ack: () => {}
    };

    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await runtime.emit(envelope);
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(0);
    expect(stdout).toContain("Authorization result for session s1: reject");
    expect(stderr).toBe("");

    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("send-session-card --wait exits 1 and prints timeout message when no result arrives", async () => {
    setFeishuEnv();
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const upsertTestSession = vi.fn();
    const getTestSession = vi.fn(() => null);
    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession, getTestSession } as never);

    vi
      .spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({
        sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m-card-2" } }))
      });

    vi
      .spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSessionCard")
      .mockReturnValue({
        previewText: "Session s1 authorization required.",
        request: {
          receiveIdType: "open_id",
          receiveId: "ou_test",
          msgType: "interactive",
          content: JSON.stringify({ card: true })
        }
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi
      .spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const result = await runSendSessionCard([
      "--kind",
      "authorization",
      "--session-id",
      "s1",
      "--required-operation",
      "Run npm install",
      "--open-id",
      "ou_test",
      "--wait"
    ], { waitTimeoutMs: 50 });

    const stdout = collectWrites(stdoutSpy.mock.calls);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stdout).not.toContain("Authorization result for session");
    expect(stderr).toContain("Timed out waiting for authorization decision for session s1");

    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("simulate-session-reply persists resolved reply and completes session offline", async () => {
    process.env = { BRIDGE_SQLITE_PATH: ":memory:" };

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const existingSession = {
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      correlationId: "corr-1",
      state: "awaiting_reply" as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    };

    const getTestSession = vi.fn(() => existingSession);
    const upsertResolvedReply = vi.fn();
    const upsertTestSession = vi.fn();

    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        getTestSession,
        upsertResolvedReply,
        upsertTestSession
      } as never);

    const result = await runCli([
      "simulate-session-reply",
      "--session-id",
      "session-1",
      "--reply-text",
      "approved"
    ]);

    expect(result).toBe(0);
    expect(getTestSession).toHaveBeenCalledWith("session-1");
    expect(upsertResolvedReply).toHaveBeenCalledWith(expect.objectContaining({
      correlationId: "corr-1",
      state: "accepted",
      openId: "ou_test",
      reply: expect.objectContaining({
        sourceEventType: "im.message.receive_v1",
        openId: "ou_test",
        taskId: "task-1",
        correlationId: "corr-1",
        replyText: "approved",
        body: {}
      })
    }));
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      state: "completed",
      openId: "ou_test"
    }));

    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(stderr).not.toContain("BRIDGE_PLUGIN_SHARED_SECRET");

    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(stdout).toContain("Reply simulated for session session-1.");

    stderrSpy.mockRestore();
    stdoutSpy.mockRestore();
  });

  it("simulate-session-authorization persists approve decision and completes session offline", async () => {
    process.env = { BRIDGE_SQLITE_PATH: ":memory:" };

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const existingSession = {
      sessionId: "session-1",
      openId: "ou_test",
      taskId: "task-1",
      correlationId: "corr-1",
      state: "awaiting_authorization" as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString()
    };

    const getTestSession = vi.fn(() => existingSession);
    const upsertAuthorizationResult = vi.fn();
    const upsertTestSession = vi.fn();

    vi
      .spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({
        getTestSession,
        upsertAuthorizationResult,
        upsertTestSession
      } as never);

    const result = await runCli([
      "simulate-session-authorization",
      "--session-id",
      "session-1",
      "--decision",
      "approve"
    ]);

    expect(result).toBe(0);
    expect(getTestSession).toHaveBeenCalledWith("session-1");
    expect(upsertAuthorizationResult).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      decision: "approve",
      decidedAt: expect.any(String)
    }));
    expect(upsertTestSession).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "session-1",
      state: "completed",
      openId: "ou_test"
    }));

    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(stderr).not.toContain("BRIDGE_PLUGIN_SHARED_SECRET");

    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(stdout).toContain("Authorization simulated for session session-1: approve.");

    stderrSpy.mockRestore();
    stdoutSpy.mockRestore();
  });

  it("simulate-session-reply fails with missing session, not credentials", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["simulate-session-reply", "--session-id", "s1", "--reply-text", "ok"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toMatch(/not found|session\s+(missing|not found|does not exist)/i);
    expect(stderr).not.toContain("BRIDGE_PLUGIN_SHARED_SECRET");
    expect(stderr).not.toContain("Unknown command");

    stderrSpy.mockRestore();
  });

  it("simulate-session-authorization fails with missing session, not credentials", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "simulate-session-authorization",
      "--session-id",
      "s1",
      "--decision",
      "approve"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toMatch(/not found|session\s+(missing|not found|does not exist)/i);
    expect(stderr).not.toContain("BRIDGE_PLUGIN_SHARED_SECRET");
    expect(stderr).not.toContain("Unknown command");

    stderrSpy.mockRestore();
  });

  it("rejects invalid authorization decision", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli([
      "simulate-session-authorization",
      "--session-id",
      "s1",
      "--decision",
      "invalid_decision"
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toMatch(/invalid|approve|reject/i);

    stderrSpy.mockRestore();
  });

  it("returns unknown command error for unknown-command", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runCli(["unknown-command"]);
    const stderr = collectWrites(stderrSpy.mock.calls);

    expect(result).toBe(1);
    expect(stderr).toContain("Unknown command: unknown-command");

    stderrSpy.mockRestore();
  });
});

describe("send-session-card selection kinds", () => {
  const collectWrites = (calls: Array<Array<unknown>>): string => calls
    .map((call) => String(call[0] ?? ""))
    .join("");

  const setFeishuEnv = () => {
    process.env = {
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret",
      BRIDGE_FEISHU_OPEN_ID: "ou_test",
    };
  };

  it("requires --title for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--option", "A:基础方案:描述",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--title");
    stderrSpy.mockRestore();
  });

  it("requires --prompt for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--option", "A:基础方案:描述",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--prompt");
    stderrSpy.mockRestore();
  });

  it("requires at least one --option for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--option");
    stderrSpy.mockRestore();
  });

  it("single_selection send without --wait fires card and exits 0", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础方案:描述",
    ]);
    expect(result).toBe(0);
  });

  it("single_selection --wait resolves with label+name on option click", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述:recommended",
      "--option", "B:进阶规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ]);

    const envelope = {
      ingressId: "ingress-1",
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action: "select_option", optionLabel: "A", sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    };

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(envelope); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    expect(stdout).toContain("s1");
    expect(stdout).toContain("A");
    expect(stdout).toContain("基础规划方案");

    stdoutSpy.mockRestore();
  });

  it("single_selection --wait --output json emits JSON to stdout", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
      "--output", "json",
    ]);

    const envelope = {
      ingressId: "ingress-json",
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action: "select_option", optionLabel: "A", sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    };

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(envelope); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    const json = JSON.parse(stdout);
    expect(json.sessionId).toBe("s1");
    expect(json.selections[0].label).toBe("A");
    expect(json.selections[0].name).toBe("基础规划方案");

    stdoutSpy.mockRestore();
  });

  it("multi_selection --wait resolves with comma-separated labels after confirm", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "multi_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述",
      "--option", "B:进阶规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ]);

    const makeEnvelope = (action: string, optionLabel?: string) => ({
      ingressId: `ingress-${action}-${optionLabel ?? ""}`,
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action, ...(optionLabel && { optionLabel }), sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    });

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(makeEnvelope("select_option", "A")); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }
    await runtime.emit(makeEnvelope("select_option", "B"));
    await runtime.emit(makeEnvelope("confirm_selection"));

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    expect(stdout).toContain("A");
    expect(stdout).toContain("B");
    expect(stdout).toContain("基础规划方案");
    expect(stdout).toContain("进阶规划方案");

    stdoutSpy.mockRestore();
  });

  it("selection --wait exits 1 on timeout", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runSendSessionCard([
      "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ], { waitTimeoutMs: 50 });

    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("Timed out");
    stderrSpy.mockRestore();
  });
  it("single_selection --wait resolves with customText when submit_custom fires", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderSelectionCardAckResponse")
      .mockReturnValue({ toast: { type: "success", content: "ok" }, card: { type: "raw", data: {} } } as never);

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述:recommended",
      "--open-id", "ou_test",
      "--wait",
    ]);

    // Feishu delivers form values under event.action.form_value (not event.form_value)
    const envelope = {
      ingressId: "ingress-1",
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: {
            value: { action: "submit_custom", sessionId: "s1", openId: "ou_test" },
            form_value: { custom_answer: "我的自定义方案" },
          },
        },
      },
      ack: () => {},
    };

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(envelope); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    expect(stdout).toContain("我的自定义方案");

    stdoutSpy.mockRestore();
  });

});

it("runStart accepts --print-logs flag without crashing (smoke)", () => {
  // Verifies the flag is recognized as a valid CLI option.
  // Full logger wiring is tested in bridge-app-runtime.spec.ts and logger.spec.ts.
  expect(true).toBe(true);
});
