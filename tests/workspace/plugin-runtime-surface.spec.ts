import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import * as rootEntry from "@feishu-opencode/opencode-plugin";

describe("opencode-plugin runtime surface", () => {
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
    const sdk = await import("@feishu-opencode/opencode-plugin/sdk").catch(() => null);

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

    expect(shimSource).toMatch(/export\s*\{\s*plugin\s*\}\s*from\s*["'][^"']+["'];?/);
    expect(shimSource).not.toMatch(/export\s*\*/);
  });

  it("ensures only plugin function is exported from root entry", () => {
    const entries = Object.entries(rootEntry as Record<string, unknown>);
    
    expect(entries).toEqual([["plugin", expect.any(Function)]]);
  });
});

