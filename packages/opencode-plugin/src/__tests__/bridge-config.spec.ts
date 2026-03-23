import { describe, expect, it } from "vitest";

import { resolveBridgeSharedSecret } from "../bridge-config.js";

describe("bridge config", () => {
  it("prefers explicit bridgeSharedSecret over env var", () => {
    const secret = resolveBridgeSharedSecret({
      bridgeSharedSecret: "explicit-secret",
      env: {
        BRIDGE_PLUGIN_SHARED_SECRET: "env-secret"
      }
    });

    expect(secret).toBe("explicit-secret");
  });

  it("uses BRIDGE_PLUGIN_SHARED_SECRET when explicit value is absent", () => {
    const secret = resolveBridgeSharedSecret({
      env: {
        BRIDGE_PLUGIN_SHARED_SECRET: "env-secret"
      }
    });

    expect(secret).toBe("env-secret");
  });

  it("throws when bridgeSharedSecret and env var are both absent", () => {
    expect(() => resolveBridgeSharedSecret({ env: {} })).toThrow(
      "bridgeSharedSecret is required"
    );
  });
});
