import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export function getBridgeWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "feishu-bridge" });
}
