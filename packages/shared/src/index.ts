import { z } from "zod";

export * from "./v1/contracts.js";
export * from "./v1/fixtures.js";
export * from "./v1/state-mapping.js";

export const SHARED_WORKSPACE_MARKER = "shared";

export const WorkspaceSurfaceSchema = z.object({
  source: z.enum(["opencode-feishu-plugin", "feishu-bridge"])
});

export type WorkspaceSurface = z.infer<typeof WorkspaceSurfaceSchema>;
