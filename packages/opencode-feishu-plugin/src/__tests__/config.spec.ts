import { createHash } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BRIDGE_FEISHU_OPEN_ID,
  resolvePluginConfig,
  resolveRuntimeWrapperInputs
} from "../config.js";
import { DEFAULT_BRIDGE_INGRESS_URL } from "../sdk/bridge-publisher.js";

describe("config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolvePluginConfig returns explicit fields when provided", () => {
    const resolved = resolvePluginConfig({
      bridgeIngressUrl: "http://127.0.0.1:9999/plugin-ingress",
      bridgeSharedSecret: "  explicit-shared-secret  ",
      feishuOpenId: "ou_explicit",
      env: {}
    });

    expect(resolved).toEqual({
      bridgeIngressUrl: "http://127.0.0.1:9999/plugin-ingress",
      bridgeSharedSecret: "explicit-shared-secret",
      feishuOpenId: "ou_explicit"
    });
  });

  it("resolvePluginConfig falls back to BRIDGE_PLUGIN_SHARED_SECRET env", () => {
    vi.stubEnv("BRIDGE_PLUGIN_SHARED_SECRET", "env-shared-secret");

    const resolved = resolvePluginConfig({
      env: process.env
    });

    expect(resolved.bridgeSharedSecret).toBe("env-shared-secret");
  });

  it("resolvePluginConfig throws when bridge secret is missing everywhere", () => {
    expect(() => resolvePluginConfig({ env: {} })).toThrowError(
      "bridgeSharedSecret is required: pass bridgeSharedSecret or set BRIDGE_PLUGIN_SHARED_SECRET"
    );
  });

  it("resolvePluginConfig uses DEFAULT_BRIDGE_INGRESS_URL when omitted", () => {
    const resolved = resolvePluginConfig({
      bridgeSharedSecret: "secret-1234567890",
      env: {}
    });

    expect(resolved.bridgeIngressUrl).toBe(DEFAULT_BRIDGE_INGRESS_URL);
  });

  it("resolvePluginConfig resolves feishuOpenId from openId alias", () => {
    const resolved = resolvePluginConfig({
      bridgeSharedSecret: "secret-1234567890",
      openId: "ou_alias",
      env: {}
    });

    expect(resolved.feishuOpenId).toBe("ou_alias");
  });

  it("resolvePluginConfig resolves feishuOpenId from BRIDGE_FEISHU_OPEN_ID env", () => {
    vi.stubEnv(BRIDGE_FEISHU_OPEN_ID, "ou_from_env");

    const resolved = resolvePluginConfig({
      bridgeSharedSecret: "secret-1234567890",
      env: process.env
    });

    expect(resolved.feishuOpenId).toBe("ou_from_env");
  });

  it("resolveRuntimeWrapperInputs derives deterministic correlationId when omitted", () => {
    const now = new Date("2026-03-21T08:00:00.000Z");
    const resolved = resolveRuntimeWrapperInputs({
      context: { sessionID: "session-abc" },
      timeoutMs: 30_000,
      nowFn: () => now
    });

    const expectedCorrelationId = createHash("sha256")
      .update("session-abc:2026-03-21T08:00:00.000Z")
      .digest("hex")
      .slice(0, 36);

    expect(resolved.correlationId).toBe(expectedCorrelationId);
    expect(resolved.taskId).toBe("session-abc");
    expect(resolved.expiresAt).toBe("2026-03-21T08:00:30.000Z");
  });

  it("resolveRuntimeWrapperInputs keeps provided correlationId", () => {
    const resolved = resolveRuntimeWrapperInputs({
      context: { sessionID: "session-xyz" },
      timeoutMs: 5_000,
      nowFn: () => new Date("2026-03-21T08:10:00.000Z"),
      correlationId: "corr-provided"
    });

    expect(resolved.correlationId).toBe("corr-provided");
  });
});
