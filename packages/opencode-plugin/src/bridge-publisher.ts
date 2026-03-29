import { createHmac } from "node:crypto";

import { type V1DomainEvent } from "@feishu-opencode/shared";

import { resolveBridgeSharedSecret } from "./bridge-config.js";
import { createNoopLogger, type OpenCodeLogger } from "./logger.js";

const SUPPORTED_OUTBOUND_EVENT_TYPES = [
  "task.completed",
  "task.interrupted",
  "task.awaiting_human_reply",
  "question.asked",
  "permission.asked"
] as const;
const SIGNATURE_PREFIX = "sha256=";
export const DEFAULT_BRIDGE_INGRESS_URL = "http://127.0.0.1:4319/plugin-ingress";

const isSupportedOutboundEventType = (
  eventType: V1DomainEvent["type"]
): eventType is (typeof SUPPORTED_OUTBOUND_EVENT_TYPES)[number] => {
  return SUPPORTED_OUTBOUND_EVENT_TYPES.includes(
    eventType as (typeof SUPPORTED_OUTBOUND_EVENT_TYPES)[number]
  );
};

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

export type BridgePublishResult =
  | {
      published: true;
      requestId: string;
      deliveryId: string;
    }
  | {
      published: false;
      reason: "unsupported_event_type";
    };

export const computeBridgeIngressSignature = (
  sharedSecret: string,
  unixTimestampSeconds: string,
  rawBody: string
): string => {
  const digest = createHmac("sha256", sharedSecret)
    .update(`${unixTimestampSeconds}.${rawBody}`)
    .digest("hex");

  return `${SIGNATURE_PREFIX}${digest}`;
};

export const createBridgePublisher = (deps: BridgePublisherDependencies) => {
  const logger = deps.logger ?? createNoopLogger();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const bridgeIngressUrl = deps.bridgeIngressUrl ?? DEFAULT_BRIDGE_INGRESS_URL;
  const bridgeSharedSecret = resolveBridgeSharedSecret({
    bridgeSharedSecret: deps.bridgeSharedSecret,
    env: deps.env ?? process.env
  });
  const expiresInSeconds = deps.expiresInSeconds ?? 30 * 60;
  let requestCounter = 0;
  let deliveryCounter = 0;

  return {
    async publish(event: V1DomainEvent): Promise<BridgePublishResult> {
      if (!isSupportedOutboundEventType(event.type)) {
        logger.debug("Skipping unsupported outbound domain event type", {
          eventType: event.type,
          taskId: event.taskId
        });

        return {
          published: false,
          reason: "unsupported_event_type"
        };
      }

      const sentAtDate = now();
      const sentAt = sentAtDate.toISOString();
      const expiresAt = new Date(sentAtDate.getTime() + expiresInSeconds * 1000).toISOString();
      const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
      const requestId = deps.requestIdFactory?.() ?? `plugin-request-${++requestCounter}`;
      const deliveryId =
        deps.deliveryIdFactory?.(event) ??
        `plugin-delivery-${event.taskId}-${++deliveryCounter}`;

      const payload = {
        requestId,
        sentAt,
        operation: {
          operation: "record_outbound_delivery" as const,
          outboundDelivery: {
            deliveryId,
            dedupeKey: `event:${event.type}:${event.taskId}:${event.occurredAt}`,
            eventType: event.type,
            taskId: event.taskId,
            openId: event.openId,
            correlationId: event.correlationId,
            state: "pending" as const,
            attemptCount: 0,
            payload: event.payload,
            createdAt: event.occurredAt,
            expiresAt
          }
        }
      };

      const body = JSON.stringify(payload);
      const signature = computeBridgeIngressSignature(
        bridgeSharedSecret,
        unixTimestampSeconds,
        body
      );

      const response = await fetchImpl(bridgeIngressUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": unixTimestampSeconds,
          "x-feishu-plugin-signature": signature
        },
        body
      });

      if (response.status !== 202) {
        const responseBody = await response.text();
        logger.error("Bridge ingress rejected outbound domain event", {
          requestId,
          status: response.status,
          body: responseBody
        });
        throw new Error(`Bridge ingress rejected outbound event: status=${response.status}`);
      }

      logger.info("Published outbound domain event to bridge ingress", {
        requestId,
        deliveryId,
        eventType: event.type,
        taskId: event.taskId
      });

      return {
        published: true,
        requestId,
        deliveryId
      };
    }
  };
};
