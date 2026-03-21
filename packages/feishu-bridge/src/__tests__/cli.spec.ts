import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { loadBridgeConfigFromEnv } from "../config/index.js";
import { buildBridgeAppDeps, runCli } from "../cli/opencode-bridge.js";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("opencode-bridge cli wiring", () => {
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
      BRIDGE_LEDGER_TTL_SECONDS: 604800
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
      })
    });

    expect(typeof deps.app.start).toBe("function");
    expect(typeof deps.app.stop).toBe("function");
    expect(deps.httpHost.address().path).toBe("/plugin-ingress");

    deps.storage.close();
  });
});
