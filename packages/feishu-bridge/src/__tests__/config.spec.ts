import { describe, expect, it } from "vitest";

import * as bridgeConfig from "../config/index.js";

describe("bridge config", () => {
  it("parses required values and applies defaults", () => {
    const config = bridgeConfig.parseBridgeConfig({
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
      bridgeConfig.parseBridgeConfig({
        BRIDGE_PLUGIN_SHARED_SECRET: "weak"
      })
    ).toThrow();
  });

  it("validateConfigForStart throws when BRIDGE_FEISHU_APP_ID is missing", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    });

    expect(() => bridgeConfig.validateConfigForStart(config)).toThrow(
      "BRIDGE_FEISHU_APP_ID"
    );
  });

  it("validateConfigForStart passes when all feishu credentials are present", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    });

    expect(() => bridgeConfig.validateConfigForStart(config)).not.toThrow();
  });

  it("parses config without feishu credentials for simulation commands", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret"
    });

    expect(config).toMatchObject({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret"
    });
  });
  it("parses BRIDGE_FEISHU_OPEN_ID when provided", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_FEISHU_OPEN_ID: "ou_default_user"
    });
    expect(config.BRIDGE_FEISHU_OPEN_ID).toBe("ou_default_user");
  });

  it("omits BRIDGE_FEISHU_OPEN_ID when not provided", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret"
    });
    expect(config.BRIDGE_FEISHU_OPEN_ID).toBeUndefined();
  });

  it("validateConfigForStart does not require BRIDGE_FEISHU_OPEN_ID", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret"
    });
    expect(() => bridgeConfig.validateConfigForStart(config)).not.toThrow();
    expect(config.BRIDGE_FEISHU_OPEN_ID).toBeUndefined();
  });
});
