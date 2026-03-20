import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export function getPluginWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "opencode-plugin" });
}
