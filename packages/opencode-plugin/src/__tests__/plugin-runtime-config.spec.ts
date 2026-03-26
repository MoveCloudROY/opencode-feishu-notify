import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// These imports will fail because the modules don't exist yet (intentional RED state)
import {
  resolveRuntimeConfig,
  resolveRuntimeWrapperInputs,
  DEFAULT_BRIDGE_INGRESS_URL
} from "../runtime/config.js";

describe("resolveRuntimeConfig", () => {
  let previousEnv: string | undefined;

  beforeEach(() => {
    previousEnv = process.env.BRIDGE_PLUGIN_SHARED_SECRET;
  });

  afterEach(() => {
    if (previousEnv === undefined) {
      delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;
    } else {
      process.env.BRIDGE_PLUGIN_SHARED_SECRET = previousEnv;
    }
  });

  it("falls back to DEFAULT_BRIDGE_INGRESS_URL when bridgeIngressUrl not provided", () => {
    const config = resolveRuntimeConfig({
      bridgeSharedSecret: "test-secret"
    });

    expect(config.bridgeIngressUrl).toBe(DEFAULT_BRIDGE_INGRESS_URL);
  });

  it("uses explicit bridgeIngressUrl override over default", () => {
    const customUrl = "https://custom.bridge.local/plugin-ingress";

    const config = resolveRuntimeConfig({
      bridgeIngressUrl: customUrl,
      bridgeSharedSecret: "test-secret"
    });

    expect(config.bridgeIngressUrl).toBe(customUrl);
  });

  it("falls back to BRIDGE_PLUGIN_SHARED_SECRET env var when bridgeSharedSecret omitted", () => {
    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-secret";

    const config = resolveRuntimeConfig({
      // No explicit bridgeSharedSecret
    });

    expect(config.bridgeSharedSecret).toBe("env-secret");
  });

  it("prefers explicit bridgeSharedSecret over env var", () => {
    process.env.BRIDGE_PLUGIN_SHARED_SECRET = "env-secret";

    const config = resolveRuntimeConfig({
      bridgeSharedSecret: "explicit-secret"
    });

    expect(config.bridgeSharedSecret).toBe("explicit-secret");
  });

  it("throws when neither explicit secret nor env var is set", () => {
    delete process.env.BRIDGE_PLUGIN_SHARED_SECRET;

    expect(() => {
      resolveRuntimeConfig({
        // No explicit secret and no env var
      });
    }).toThrow(
      /bridgeSharedSecret is required|BRIDGE_PLUGIN_SHARED_SECRET/
    );
  });
});

describe("resolveRuntimeWrapperInputs", () => {
  const mockNow = new Date("2026-03-26T10:30:45.123Z");
  const nowFn = () => mockNow;
  const sessionID = "sess-12345-abcde";
  const timeoutMs = 5 * 60 * 1000; // 5 minutes

  it("derives taskId from context.sessionID", () => {
    const result = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    expect(result.taskId).toBe(sessionID);
  });

  it("generates observedAt from now()", () => {
    const result = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    expect(result.observedAt).toBe(mockNow.toISOString());
  });

  it("computes expiresAt as observedAt + timeoutMs", () => {
    const result = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    const expectedExpiry = new Date(mockNow.getTime() + timeoutMs).toISOString();
    expect(result.expiresAt).toBe(expectedExpiry);
  });

  it("generates correlationId deterministically when not provided by caller", () => {
    // First call without correlationId
    const result1 = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    // Second call with same context (but different time) should generate a new ID
    const laterNow = new Date("2026-03-26T10:35:00.000Z");
    const result2 = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn: () => laterNow
    });

    // Both should have non-empty correlationIds
    expect(result1.correlationId).toBeTruthy();
    expect(result1.correlationId).toMatch(/^[a-f0-9\-]+$/); // UUID-like format

    expect(result2.correlationId).toBeTruthy();
    expect(result2.correlationId).toMatch(/^[a-f0-9\-]+$/);

    // Should be deterministic based on input (same session + same time = same ID)
    const result3 = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    expect(result3.correlationId).toBe(result1.correlationId);
  });

  it("preserves explicit correlationId when provided by caller", () => {
    const explicitCorrelationId = "custom-correlation-xyz";

    const result = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn,
      correlationId: explicitCorrelationId
    });

    expect(result.correlationId).toBe(explicitCorrelationId);
  });

  it("returns all required wrapper fields", () => {
    const result = resolveRuntimeWrapperInputs({
      context: { sessionID },
      timeoutMs,
      nowFn
    });

    // Verify all required fields are present
    expect(result).toHaveProperty("taskId");
    expect(result).toHaveProperty("observedAt");
    expect(result).toHaveProperty("expiresAt");
    expect(result).toHaveProperty("correlationId");

    // Verify types
    expect(typeof result.taskId).toBe("string");
    expect(typeof result.observedAt).toBe("string");
    expect(typeof result.expiresAt).toBe("string");
    expect(typeof result.correlationId).toBe("string");
  });
});
