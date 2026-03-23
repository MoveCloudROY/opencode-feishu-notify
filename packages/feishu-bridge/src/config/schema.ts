import { z } from "zod";

const positiveIntegerFromString = z.coerce.number().int().positive();

export const FEISHU_CREDENTIAL_FIELDS = [
  "BRIDGE_FEISHU_APP_ID",
  "BRIDGE_FEISHU_APP_SECRET",
  "BRIDGE_FEISHU_APP_TOKEN",
  "BRIDGE_FEISHU_ENCRYPT_KEY",
  "BRIDGE_FEISHU_VERIFICATION_TOKEN"
] as const;

type FeishuCredentialField = (typeof FEISHU_CREDENTIAL_FIELDS)[number];

export const BridgeConfigEnvSchema = z.object({
  BRIDGE_SQLITE_PATH: z.string().min(1).default(".data/feishu-bridge.sqlite"),
  BRIDGE_PLUGIN_SHARED_SECRET: z.string().min(16),
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: positiveIntegerFromString.default(300),
  BRIDGE_BINDING_TTL_SECONDS: positiveIntegerFromString.default(86400),
  BRIDGE_LEDGER_TTL_SECONDS: positiveIntegerFromString.default(604800),
  BRIDGE_FEISHU_APP_ID: z.string().min(1).optional(),
  BRIDGE_FEISHU_APP_SECRET: z.string().min(1).optional(),
  BRIDGE_FEISHU_APP_TOKEN: z.string().min(1).optional(),
  BRIDGE_FEISHU_ENCRYPT_KEY: z.string().min(1).optional(),
  BRIDGE_FEISHU_VERIFICATION_TOKEN: z.string().min(1).optional()
});

export type BridgeConfig = z.infer<typeof BridgeConfigEnvSchema>;

export type BridgeFeishuConfig = {
  [field in FeishuCredentialField]: string;
};

export const validateForStart = (config: BridgeConfig): BridgeFeishuConfig => {
  const missingFields = FEISHU_CREDENTIAL_FIELDS.filter((field) => !config[field]?.trim());

  if (missingFields.length > 0) {
    throw new Error(
      `Missing required Feishu credentials for start command: ${missingFields.join(", ")}`
    );
  }

  return {
    BRIDGE_FEISHU_APP_ID: config.BRIDGE_FEISHU_APP_ID!,
    BRIDGE_FEISHU_APP_SECRET: config.BRIDGE_FEISHU_APP_SECRET!,
    BRIDGE_FEISHU_APP_TOKEN: config.BRIDGE_FEISHU_APP_TOKEN!,
    BRIDGE_FEISHU_ENCRYPT_KEY: config.BRIDGE_FEISHU_ENCRYPT_KEY!,
    BRIDGE_FEISHU_VERIFICATION_TOKEN: config.BRIDGE_FEISHU_VERIFICATION_TOKEN!
  };
};
