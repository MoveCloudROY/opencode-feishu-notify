import { createHash } from "node:crypto";

import { DEFAULT_BRIDGE_INGRESS_URL } from "./sdk/bridge-publisher.js";

const BRIDGE_SHARED_SECRET_ENV_KEY = "BRIDGE_PLUGIN_SHARED_SECRET";
export const BRIDGE_FEISHU_OPEN_ID = "BRIDGE_FEISHU_OPEN_ID";

export type BridgeSecretResolutionOptions = {
  bridgeSharedSecret?: string;
  env?: NodeJS.ProcessEnv;
};

const normalizeSecret = (secret: string | undefined): string | null => {
  if (!secret) {
    return null;
  }

  const trimmed = secret.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const resolveBridgeSharedSecret = (options: BridgeSecretResolutionOptions): string => {
  const explicitSecret = normalizeSecret(options.bridgeSharedSecret);
  if (explicitSecret) {
    return explicitSecret;
  }

  const envSecret = normalizeSecret(options.env?.[BRIDGE_SHARED_SECRET_ENV_KEY]);
  if (envSecret) {
    return envSecret;
  }

  throw new Error(
    "bridgeSharedSecret is required: pass bridgeSharedSecret or set BRIDGE_PLUGIN_SHARED_SECRET"
  );
};

export type PluginConfigInput = {
  bridgeIngressUrl?: string;
  bridgeSharedSecret?: string;
  feishuOpenId?: string;
  openId?: string;
  env?: NodeJS.ProcessEnv;
};

export const resolvePluginConfig = (input: PluginConfigInput): {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  feishuOpenId?: string;
} => {
  const env = input.env ?? process.env;

  return {
    bridgeIngressUrl: input.bridgeIngressUrl ?? DEFAULT_BRIDGE_INGRESS_URL,
    bridgeSharedSecret: resolveBridgeSharedSecret({
      bridgeSharedSecret: input.bridgeSharedSecret,
      env
    }),
    feishuOpenId: input.feishuOpenId ?? input.openId ?? env[BRIDGE_FEISHU_OPEN_ID]
  };
};

export const resolveRuntimeWrapperInputs = (input: {
  context: { sessionID: string };
  timeoutMs: number;
  nowFn: () => Date;
  correlationId?: string;
}): {
  taskId: string;
  observedAt: string;
  expiresAt: string;
  correlationId: string;
} => {
  const observedDate = input.nowFn();
  const taskId = input.context.sessionID;
  const observedAt = observedDate.toISOString();
  const expiresAt = new Date(observedDate.getTime() + input.timeoutMs).toISOString();
  const correlationId =
    input.correlationId ??
    createHash("sha256")
      .update(`${taskId}:${observedAt}`)
      .digest("hex")
      .slice(0, 36);

  return {
    taskId,
    observedAt,
    expiresAt,
    correlationId
  };
};
