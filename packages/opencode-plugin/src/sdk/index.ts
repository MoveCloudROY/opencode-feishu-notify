import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export function getPluginWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "opencode-plugin" });
}

export * from "../logger.js";
export * from "../event-adapter.js";
export * from "../bridge-publisher.js";
export * from "../bridge-config.js";
export * from "../tools/index.js";
