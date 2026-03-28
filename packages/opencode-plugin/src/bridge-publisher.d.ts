import { type V1DomainEvent } from "@feishu-opencode/shared";
import { type OpenCodeLogger } from "./logger.js";
export declare const DEFAULT_BRIDGE_INGRESS_URL = "http://127.0.0.1:4319/plugin-ingress";
export type BridgePublisherDependencies = {
    bridgeIngressUrl?: string;
    bridgeSharedSecret?: string;
    logger?: OpenCodeLogger;
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
    now?: () => Date;
    expiresInSeconds?: number;
    requestIdFactory?: () => string;
    deliveryIdFactory?: (event: V1DomainEvent) => string;
};
export type BridgePublishResult = {
    published: true;
    requestId: string;
    deliveryId: string;
} | {
    published: false;
    reason: "unsupported_event_type";
};
export declare const computeBridgeIngressSignature: (sharedSecret: string, unixTimestampSeconds: string, rawBody: string) => string;
export declare const createBridgePublisher: (deps: BridgePublisherDependencies) => {
    publish(event: V1DomainEvent): Promise<BridgePublishResult>;
};
