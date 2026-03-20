import { z } from "zod";

const positiveIntegerFromString = z.coerce.number().int().positive();

export const BridgeConfigEnvSchema = z.object({
  BRIDGE_SQLITE_PATH: z.string().min(1).default(".data/feishu-bridge.sqlite"),
  BRIDGE_PLUGIN_SHARED_SECRET: z.string().min(16),
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: positiveIntegerFromString.default(300),
  BRIDGE_BINDING_TTL_SECONDS: positiveIntegerFromString.default(86400),
  BRIDGE_LEDGER_TTL_SECONDS: positiveIntegerFromString.default(604800)
});

export type BridgeConfig = z.infer<typeof BridgeConfigEnvSchema>;
