import type { V1DomainEvent } from "@feishu-opencode/shared";

import type { OutboundDeliveryLedgerEntry } from "../../db/contracts.js";
import type { BridgeLogger } from "../../logger.js";
import type { OutboundDeliveryDependencies, OutboundDeliveryService } from "./delivery-service.js";
import { createOutboundDeliveryService } from "./delivery-service.js";

export type OutboundDispatcherLedger = {
  listPendingOutboundDeliveries: (nowIso: string) => OutboundDeliveryLedgerEntry[];
  markOutboundDeliveryProcessing: (deliveryId: string) => void;
};

export type OutboundDispatcherDependencies = OutboundDeliveryDependencies & {
  dispatchLedger: OutboundDispatcherLedger;
  /** Pre-built delivery service; if omitted, one is created from the other deps. */
  deliveryService?: OutboundDeliveryService;
  pollIntervalMs?: number;
};

const ledgerEntryToV1DomainEvent = (entry: OutboundDeliveryLedgerEntry): V1DomainEvent | null => {
  const occurredAt =
    typeof entry.payload["occurredAt"] === "string" ? entry.payload["occurredAt"] : entry.createdAt;

  return {
    type: entry.eventType as V1DomainEvent["type"],
    taskId: entry.taskId,
    openId: entry.openId,
    correlationId: entry.correlationId,
    occurredAt,
    payload: entry.payload
  };
};

const DEFAULT_POLL_INTERVAL_MS = 3_000;

export type OutboundDispatcher = {
  /** Starts the poll loop. Returns a cleanup function that stops it. */
  start: () => () => void;
};

export const createOutboundDispatcher = (deps: OutboundDispatcherDependencies): OutboundDispatcher => {
  const deliveryService = deps.deliveryService ?? createOutboundDeliveryService(deps);
  const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const log = deps.logger;

  const poll = async (): Promise<void> => {
    const now = (deps.now ?? (() => new Date()))();
    const nowIso = now.toISOString();

    let pending: OutboundDeliveryLedgerEntry[];
    try {
      pending = deps.dispatchLedger.listPendingOutboundDeliveries(nowIso);
    } catch (err) {
      log?.warn({ event: "dispatcher_ledger_read_error", error: String(err) }, "outbound dispatcher: failed to read pending deliveries");
      return;
    }

    if (pending.length === 0) {
      return;
    }

    log?.debug({ event: "dispatcher_poll", count: pending.length }, `outbound dispatcher: found ${pending.length} pending deliveries`);

    for (const entry of pending) {
      try {
        deps.dispatchLedger.markOutboundDeliveryProcessing(entry.deliveryId);
      } catch (err) {
        log?.warn({ event: "dispatcher_mark_processing_error", deliveryId: entry.deliveryId, error: String(err) }, "outbound dispatcher: failed to mark delivery as processing");
        continue;
      }

      const event = ledgerEntryToV1DomainEvent(entry);
      if (!event) {
        continue;
      }

      try {
        const result = await deliveryService.deliver(event);
        if (result.status === "skipped") {
          log?.debug({ event: "dispatcher_delivery_skipped", deliveryId: entry.deliveryId, eventType: entry.eventType }, "outbound dispatcher: delivery skipped (unsupported event type)");
        }
      } catch (err) {
        log?.warn({ event: "dispatcher_delivery_error", deliveryId: entry.deliveryId, taskId: entry.taskId, error: String(err) }, "outbound dispatcher: unexpected error during delivery");
      }
    }
  };

  return {
    start(): () => void {
      let stopped = false;
      let handle: ReturnType<typeof setTimeout> | null = null;

      const schedule = (): void => {
        if (stopped) return;
        handle = setTimeout(() => {
          void poll().finally(() => {
            if (!stopped) {
              schedule();
            }
          });
        }, pollIntervalMs);
      };

      // Run immediately on start, then schedule recurring polls
      void poll().finally(() => {
        if (!stopped) {
          schedule();
        }
      });

      return (): void => {
        stopped = true;
        if (handle !== null) {
          clearTimeout(handle);
          handle = null;
        }
      };
    }
  };
};
