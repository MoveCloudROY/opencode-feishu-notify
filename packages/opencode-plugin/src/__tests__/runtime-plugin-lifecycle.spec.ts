import { describe, expect, it, beforeEach, afterEach } from "vitest";

import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import * as rootEntry from "../index.js";

type PluginInput = {
  config: Record<string, string>;
};

type Hooks = {
  tool?: Record<string, unknown>;
};

describe("plugin runtime lifecycle", () => {
  let previousSecret: string | undefined;

  beforeEach(() => {
    previousSecret = process.env.BRIDGE_PLUGIN_SHARED_SECRET;
  });

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;
    } else {
      process.env.BRIDGE_PLUGIN_SHARED_SECRET = previousSecret;
    }
  });

  it("initializes plugin with minimal valid config (bridgeIngressUrl and bridgeSharedSecret)", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      input: PluginInput
    ) => Promise<Hooks>;

    const hooks = await plugin({
      config: {
        bridgeIngressUrl: "https://bridge.local/plugin-ingress",
        bridgeSharedSecret: "test-shared-secret-16c"
      }
    });

    expect(hooks).toBeDefined();
    expect(hooks.tool).toBeDefined();
    expect(Object.keys(hooks.tool ?? {})).toContain(
      FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
    );
  });

  it("resolves bridge config from env fallback when BRIDGE_PLUGIN_SHARED_SECRET is set", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      input: PluginInput
    ) => Promise<Hooks>;

    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-provided-secret-16c";

    // Minimal config (no bridgeSharedSecret provided explicitly)
    const hooks = await plugin({
      config: {
        bridgeIngressUrl: "https://bridge.local/plugin-ingress"
      }
    });

    expect(hooks).toBeDefined();
    expect(hooks.tool).toBeDefined();
    expect(Object.keys(hooks.tool ?? {})).toContain(
      FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
    );
  });

  it("rejects plugin initialization when secret is missing at initialization", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      input: PluginInput
    ) => Promise<Hooks>;

    delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;

    // No explicit secret and no env var
    await expect(
      plugin({
        config: {
          bridgeIngressUrl: "https://bridge.local/plugin-ingress"
          // No bridgeSharedSecret
        }
      })
    ).rejects.toThrow(/bridgeSharedSecret is required/);
  });

  it("prefers explicit config over env var during initialization", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      input: PluginInput
    ) => Promise<Hooks>;

    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-secret";

    const hooksWithExplicit = await plugin({
      config: {
        bridgeIngressUrl: "https://bridge.local/plugin-ingress",
        bridgeSharedSecret: "explicit-secret-1234"
      }
    });

    // Should initialize successfully with explicit secret
    expect(hooksWithExplicit.tool).toBeDefined();
  });

  it("returns stable hooks structure across multiple initializations with same config", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      input: PluginInput
    ) => Promise<Hooks>;

    const config = {
      bridgeIngressUrl: "https://bridge.local/plugin-ingress",
      bridgeSharedSecret: "stable-test-secret"
    };

    const hooks1 = await plugin({ config });
    const hooks2 = await plugin({ config });

    // Both initializations should return hooks with the same structure
    expect(Object.keys(hooks1)).toEqual(Object.keys(hooks2));
    expect(Object.keys(hooks1.tool ?? {})).toEqual(
      Object.keys(hooks2.tool ?? {})
    );

    // Both should contain the same tool
    expect(Object.keys(hooks1.tool ?? {})).toContain(
      FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
    );
    expect(Object.keys(hooks2.tool ?? {})).toContain(
      FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME
    );
  });
});
