import { describe, expect, it } from "vitest";

import { getBridgeWorkspaceSurface } from "@feishu-opencode/feishu-bridge";
import { getPluginWorkspaceSurface } from "@feishu-opencode/opencode-feishu-plugin/sdk";
import { SHARED_WORKSPACE_MARKER } from "@feishu-opencode/shared";

describe("workspace bootstrap", () => {
  it("resolves cross-package imports", () => {
    expect(SHARED_WORKSPACE_MARKER).toBe("shared");
    expect(getPluginWorkspaceSurface()).toEqual({ source: "opencode-feishu-plugin" });
    expect(getBridgeWorkspaceSurface()).toEqual({ source: "feishu-bridge" });
  });

  it("fails when a package export is missing", async () => {
    const brokenSpecifier = "@feishu-opencode/shared/internal";
    await expect(import(brokenSpecifier)).rejects.toThrow();
  });
});
