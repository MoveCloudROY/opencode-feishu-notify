import { describe, expect, it } from "vitest";

import { parseBridgeConfig } from "../config/index.js";

describe("bridge config", () => {
  it("parses required values and applies defaults", () => {
    const config = parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_SQLITE_PATH: "/tmp/bridge.sqlite"
    });

    expect(config).toEqual({
      BRIDGE_SQLITE_PATH: "/tmp/bridge.sqlite",
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300,
      BRIDGE_BINDING_TTL_SECONDS: 86400,
      BRIDGE_LEDGER_TTL_SECONDS: 604800
    });
  });

  it("rejects weak ingress shared secrets", () => {
    expect(() =>
      parseBridgeConfig({
        BRIDGE_PLUGIN_SHARED_SECRET: "weak"
      })
    ).toThrow();
  });
});
