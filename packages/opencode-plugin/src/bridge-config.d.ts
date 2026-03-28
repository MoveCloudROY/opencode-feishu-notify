export type BridgeSecretResolutionOptions = {
    bridgeSharedSecret?: string;
    env?: NodeJS.ProcessEnv;
};
export declare const resolveBridgeSharedSecret: (options: BridgeSecretResolutionOptions) => string;
