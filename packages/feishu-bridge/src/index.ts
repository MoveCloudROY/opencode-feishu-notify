import { WorkspaceSurfaceSchema, type WorkspaceSurface } from "@feishu-opencode/shared";

export function getBridgeWorkspaceSurface(): WorkspaceSurface {
  return WorkspaceSurfaceSchema.parse({ source: "feishu-bridge" });
}

export * from "./config/index.js";
export * from "./feishu/index.js";
export * from "./services/outbound/index.js";
export * from "./server/plugin-ingress/index.js";
