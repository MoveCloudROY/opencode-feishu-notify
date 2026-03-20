import { z } from "zod";

export const SHARED_WORKSPACE_MARKER = "shared";

export const WorkspaceSurfaceSchema = z.object({
  source: z.enum(["opencode-plugin", "feishu-bridge"])
});

export type WorkspaceSurface = z.infer<typeof WorkspaceSurfaceSchema>;
