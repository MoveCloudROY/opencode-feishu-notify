import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export * from "../../../opencode-plugin/src/sdk/index.js";

export function getPluginWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "opencode-feishu-plugin" });
}
