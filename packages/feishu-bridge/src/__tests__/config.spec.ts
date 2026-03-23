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
      BRIDGE_FEISHU_APP_SECRET: "app-secret",
      BRIDGE_FEISHU_APP_TOKEN: "app-token",
      BRIDGE_FEISHU_ENCRYPT_KEY: "encrypt-key",
      BRIDGE_FEISHU_VERIFICATION_TOKEN: "verify-token"
    });

    expect(() => bridgeConfig.validateConfigForStart(config)).toThrow(
      "BRIDGE_FEISHU_APP_ID"
    );
  });

  it("validateConfigForStart passes when all feishu credentials are present", () => {
    const config = bridgeConfig.parseBridgeConfig({
      BRIDGE_PLUGIN_SHARED_SECRET: "super-secret-super-secret",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret",
      BRIDGE_FEISHU_APP_TOKEN: "app-token",
      BRIDGE_FEISHU_ENCRYPT_KEY: "encrypt-key",
      BRIDGE_FEISHU_VERIFICATION_TOKEN: "verify-token"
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
});
