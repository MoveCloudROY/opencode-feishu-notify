import { BridgeConfigEnvSchema, type BridgeConfig } from "./schema.js";

export const parseBridgeConfig = (input: Record<string, unknown>): BridgeConfig => {
  return BridgeConfigEnvSchema.parse(input);
};

export const loadBridgeConfigFromEnv = (): BridgeConfig => {
  return parseBridgeConfig(process.env);
};

export type { BridgeConfig } from "./schema.js";
