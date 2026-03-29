import type { V1DomainEvent } from "@feishu-opencode/shared";

import type { OutboundDeliveryLedgerEntry } from "../../db/contracts.js";
import type { FeishuMessageTransport, FeishuTransportFailure } from "../../feishu/message-api.js";
import type { BridgeLogger } from "../../logger.js";
import { renderFeishuMessageForEvent } from "./message-renderer.js";

const RETRY_DELAYS_SECONDS = [30, 120, 300, 900] as const;

type OutboundLedgerRecorder = {
  recordOutboundDeliveryAttempt: (entry: OutboundDeliveryLedgerEntry) => void;
};

export type OutboundDeliveryDependencies = {
  transport: FeishuMessageTransport;
  ledger: OutboundLedgerRecorder;
  now?: () => Date;
  expiresInSeconds?: number;
  deliveryIdFactory?: (event: V1DomainEvent) => string;
  logger?: BridgeLogger;
};

export type OutboundDeliveryResult =
  | {
      status: "skipped";
      reason: "unsupported_event_type";
    }
  | {
      status: "failed";
      retryable: boolean;
      deliveryId: string;
      attemptCount: number;
      nextRetryAt?: string;
      error: string;
    }
  | {
      status: "delivered";
      deliveryId: string;
      attemptCount: number;
      messageId: string;
    };

export type OutboundDeliveryService = {
  deliver(event: import("@feishu-opencode/shared").V1DomainEvent): Promise<OutboundDeliveryResult>;
};


const computeRetryAt = (now: Date, attemptCount: number): string => {
  const index = Math.max(0, Math.min(attemptCount - 1, RETRY_DELAYS_SECONDS.length - 1));
  const delaySeconds = RETRY_DELAYS_SECONDS[index] ?? RETRY_DELAYS_SECONDS[RETRY_DELAYS_SECONDS.length - 1];
  return new Date(now.getTime() + delaySeconds * 1000).toISOString();
};

const buildFailureErrorMessage = (failure: FeishuTransportFailure): string => {
  const codePart = failure.code ? ` code=${failure.code}` : "";
  const statusPart = typeof failure.statusCode === "number" ? ` status=${failure.statusCode}` : "";
  return `feishu_send_failed:${failure.message}${statusPart}${codePart}`;
};

export const createOutboundDeliveryService = (deps: OutboundDeliveryDependencies) => {
  const now = deps.now ?? (() => new Date());
  const expiresInSeconds = deps.expiresInSeconds ?? 60 * 60;
  let deliveryCounter = 0;
  const log = deps.logger;

  return {
    async deliver(event: V1DomainEvent): Promise<OutboundDeliveryResult> {
      const rendered = renderFeishuMessageForEvent(event);
      if (!rendered) {
        log?.debug({ event: "delivery_skipped", reason: "unsupported_event_type", eventType: event.type }, "outbound: event skipped");
        return {
          status: "skipped",
          reason: "unsupported_event_type"
        };
      }

      const attemptCount = 1;
      const currentTime = now();
      const createdAt = currentTime.toISOString();
      const expiresAt = new Date(currentTime.getTime() + expiresInSeconds * 1000).toISOString();
      const deliveryId =
        deps.deliveryIdFactory?.(event) ?? `bridge-delivery-${event.taskId}-${++deliveryCounter}`;
      const dedupeKey = `event:${event.type}:${event.taskId}:${event.occurredAt}`;

      const baseEntry: OutboundDeliveryLedgerEntry = {
        deliveryId,
        dedupeKey,
        eventType: event.type,
        taskId: event.taskId,
        openId: event.openId,
        correlationId: event.correlationId,
        state: "processing",
        attemptCount,
        payload: {
          previewText: rendered.previewText,
          request: rendered.request,
          occurredAt: event.occurredAt
        },
        createdAt,
        expiresAt
      };

      const transportResult = await deps.transport.sendSingleUserMessage(rendered.request);
      if (transportResult.ok) {
        deps.ledger.recordOutboundDeliveryAttempt({
          ...baseEntry,
          state: "delivered",
          providerMessageId: transportResult.response.messageId,
          payload: {
            ...baseEntry.payload,
            response: {
              messageId: transportResult.response.messageId
            }
          }
        });

        log?.info({ event: "delivery_delivered", deliveryId, openId: event.openId, taskId: event.taskId, messageId: transportResult.response.messageId }, "outbound: message delivered");
        return {
          status: "delivered",
          deliveryId,
          attemptCount,
          messageId: transportResult.response.messageId
        };
      }

      const error = buildFailureErrorMessage(transportResult.failure);
      const nextRetryAt = transportResult.failure.retryable
        ? computeRetryAt(currentTime, attemptCount)
        : undefined;

      deps.ledger.recordOutboundDeliveryAttempt({
        ...baseEntry,
        state: "failed",
        nextRetryAt,
        lastError: error,
        payload: {
          ...baseEntry.payload,
          failure: transportResult.failure
        }
      });

      log?.warn({ event: "delivery_failed", deliveryId, openId: event.openId, taskId: event.taskId, retryable: transportResult.failure.retryable, error }, "outbound: message delivery failed");
      return {
        status: "failed",
        retryable: transportResult.failure.retryable,
        deliveryId,
        attemptCount,
        ...(nextRetryAt ? { nextRetryAt } : {}),
        error
      };
    }
  };
};
