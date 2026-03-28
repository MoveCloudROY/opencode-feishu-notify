import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import * as rootEntry from "@feishu-opencode/opencode-feishu-plugin";

describe("opencode-feishu-plugin runtime surface", () => {
  it("exposes a plugin function from root entry", () => {
    expect(typeof (rootEntry as Record<string, unknown>).plugin).toBe("function");
  });

  it("does not expose helper factories from root entry", () => {
    const rootKeys = Object.keys(rootEntry as Record<string, unknown>);

    expect(rootKeys).not.toContain("createBridgePublisher");
    expect(rootKeys).not.toContain("createEventAdapter");
    expect(rootKeys).not.toContain("createRuntimeWaitContractTool");
  });

  it("exposes helper factories from sdk subpath", async () => {
    const sdk = await import("@feishu-opencode/opencode-feishu-plugin/sdk").catch(() => null);

    expect(sdk).not.toBeNull();
    expect(typeof sdk?.createBridgePublisher).toBe("function");
    expect(typeof sdk?.createEventAdapter).toBe("function");
    expect(typeof sdk?.createRuntimeWaitContractTool).toBe("function");
  });

  it("includes a local .opencode plugin shim exporting plugin", () => {
    const shimPath = resolve(process.cwd(), ".opencode/plugins/feishu-opencode-plugin.ts");
    expect(existsSync(shimPath)).toBe(true);
    expect(shimPath).toMatch(/\.opencode[\\\/]plugins[\\\/]/);

    const shimSource = existsSync(shimPath) ? readFileSync(shimPath, "utf8") : "";

    expect(shimSource.trim()).toBe(
      'export { plugin } from "../../packages/opencode-feishu-plugin/src/index.js";'
    );
    expect(shimSource).not.toMatch(/export\s*\*/);
  });

  it("ensures only plugin function is exported from root entry", () => {
    const entries = Object.entries(rootEntry as Record<string, unknown>);
    
    expect(entries).toEqual([["plugin", expect.any(Function)]]);
  });

  it("plugin returns object with tool hook containing feishu.awaitHumanReply", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: Record<string, unknown>,
      _deps?: Record<string, unknown>
    ) => Promise<Record<string, unknown>>;
    
    const ctx = {
      config: {
        bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
        bridgeSharedSecret: "test-shared-secret-min-16-chars"
      }
    };

    const result = await plugin(ctx);
    
    expect(result).toHaveProperty("tool");
    expect(typeof result.tool).toBe("object");
    expect(result.tool).toHaveProperty(["feishu.awaitHumanReply"]);
  });

  it("plugin returns object with event hook function", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: Record<string, unknown>,
      _deps?: Record<string, unknown>
    ) => Promise<Record<string, unknown>>;
    
    const ctx = {
      config: {
        bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
        bridgeSharedSecret: "test-shared-secret-min-16-chars"
      }
    };

    const result = await plugin(ctx);
    
    expect(result).toHaveProperty("event");
    expect(typeof result.event).toBe("function");
  });

  it("plugin returns object with tool.execute.after hook function", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (
      ctx: Record<string, unknown>,
      _deps?: Record<string, unknown>
    ) => Promise<Record<string, unknown>>;
    
    const ctx = {
      config: {
        bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
        bridgeSharedSecret: "test-shared-secret-min-16-chars"
      }
    };

    const result = await plugin(ctx);
    
    expect(Object.prototype.hasOwnProperty.call(result, "tool.execute.after")).toBe(true);
    expect(typeof result["tool.execute.after"]).toBe("function");
  });

});
