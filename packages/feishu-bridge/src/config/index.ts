import { BridgeConfigEnvSchema, validateForStart, type BridgeConfig, type BridgeFeishuConfig } from "./schema.js";

export const parseBridgeConfig = (input: Record<string, unknown>): BridgeConfig => {
  return BridgeConfigEnvSchema.parse(input);
};

export const loadBridgeConfigFromEnv = (): BridgeConfig => {
  return parseBridgeConfig(process.env);
};

export const validateConfigForStart = (config: BridgeConfig): BridgeFeishuConfig => {
  return validateForStart(config);
};

export type { BridgeConfig, BridgeFeishuConfig } from "./schema.js";
export { FEISHU_CREDENTIAL_FIELDS } from "./schema.js";
