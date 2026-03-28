import { DEFAULT_BRIDGE_INGRESS_URL } from "../bridge-publisher.js";
export { DEFAULT_BRIDGE_INGRESS_URL };
export declare const resolveRuntimeConfig: (input: {
    bridgeIngressUrl?: string;
    bridgeSharedSecret?: string;
}) => {
    bridgeIngressUrl: string;
    bridgeSharedSecret: string;
};
export declare const resolveRuntimeWrapperInputs: (input: {
    context: {
        sessionID: string;
    };
    timeoutMs: number;
    nowFn: () => Date;
    correlationId?: string;
}) => {
    taskId: string;
    observedAt: string;
    expiresAt: string;
    correlationId: string;
};
