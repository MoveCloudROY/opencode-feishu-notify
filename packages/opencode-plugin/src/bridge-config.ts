const BRIDGE_SHARED_SECRET_ENV_KEY = "BRIDGE_PLUGIN_SHARED_SECRET";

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
