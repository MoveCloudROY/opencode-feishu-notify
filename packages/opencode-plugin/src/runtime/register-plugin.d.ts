export type RegisterPluginDeps = {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
    fetchImpl?: typeof fetch;
    now?: () => Date;
};
export declare const sendRegisterPlugin: (deps: RegisterPluginDeps) => Promise<void>;
