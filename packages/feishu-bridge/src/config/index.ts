import { BridgeConfigEnvSchema, validateForStart, type BridgeConfig } from "./schema.js";

export const parseBridgeConfig = (input: Record<string, unknown>): BridgeConfig => {
  return BridgeConfigEnvSchema.parse(input);
};

export const loadBridgeConfigFromEnv = (): BridgeConfig => {
  return parseBridgeConfig(process.env);
};

export const validateConfigForStart = (config: BridgeConfig): void => {
  validateForStart(config);
};

export type { BridgeConfig, BridgeFeishuConfig } from "./schema.js";
export { FEISHU_CREDENTIAL_FIELDS } from "./schema.js";
