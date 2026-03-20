import type { InboundEventLedgerEntry } from "../../db/contracts.js";
import {
  computeInboundDedupeKey,
  normalizeInboundEventFromLongConnectionPayload,
  type NormalizedInboundReply
} from "../../services/inbound/index.js";
import type { LongConnectionInboundEnvelope } from "./runtime.js";

type AsyncTask = () => void | Promise<void>;

const defaultScheduleAsync = (task: AsyncTask): void => {
  queueMicrotask(() => {
    void task();
  });
};

const thirtyMinutesInMs = 30 * 60 * 1000;

const defaultExpiresAt = (receivedAt: string): string => {
  const receivedTimestamp = Date.parse(receivedAt);
  return new Date(receivedTimestamp + thirtyMinutesInMs).toISOString();
};

export type LongConnectionReceiverDependencies = {
  persistInboundEvent: (entry: InboundEventLedgerEntry) => boolean | Promise<boolean>;
  enqueueNormalizedReply: (payload: NormalizedInboundReply) => void | Promise<void>;
  resolveHumanReply?: (payload: NormalizedInboundReply) => unknown | Promise<unknown>;
  now?: () => number;
  maxAckDelayMs?: number;
  expiresAt?: (receivedAt: string) => string;
  scheduleAsync?: (task: AsyncTask) => void;
};

export type LongConnectionReceiverOutcome = {
  status: "accepted" | "duplicate" | "malformed";
  ackLatencyMs: number;
  ackWithinDeadline: boolean;
  dedupeKey?: string;
  reason?: string;
};

export type LongConnectionReceiver = {
  handleEnvelope: (envelope: LongConnectionInboundEnvelope) => Promise<LongConnectionReceiverOutcome>;
};

const ackAndMeasure = async (
  ack: () => void | Promise<void>,
  startedAtMs: number,
  now: () => number,
  maxAckDelayMs: number
): Promise<{ ackLatencyMs: number; ackWithinDeadline: boolean }> => {
  await ack();
  const ackLatencyMs = Math.max(0, now() - startedAtMs);
  return {
    ackLatencyMs,
    ackWithinDeadline: ackLatencyMs <= maxAckDelayMs
  };
};

export const createLongConnectionReceiver = (
  deps: LongConnectionReceiverDependencies
): LongConnectionReceiver => {
  const now = deps.now ?? Date.now;
  const maxAckDelayMs = deps.maxAckDelayMs ?? 3000;
  const expiresAt = deps.expiresAt ?? defaultExpiresAt;
  const scheduleAsync = deps.scheduleAsync ?? defaultScheduleAsync;

  return {
    handleEnvelope: async (envelope) => {
      const startedAtMs = now();

      const normalizedResult = normalizeInboundEventFromLongConnectionPayload(
        envelope.payload,
        envelope.receivedAt
      );

      if (!normalizedResult.ok) {
        const ackResult = await ackAndMeasure(envelope.ack, startedAtMs, now, maxAckDelayMs);
        return {
          status: "malformed",
          reason: normalizedResult.reason,
          ...ackResult
        };
      }

      const dedupeKey = computeInboundDedupeKey(normalizedResult.inboundEvent);
      const inserted = await deps.persistInboundEvent({
        ingressId: envelope.ingressId,
        dedupeKey,
        eventType: normalizedResult.inboundEvent.eventType,
        openId: normalizedResult.inboundEvent.openId,
        receivedAt: normalizedResult.inboundEvent.receivedAt,
        messageId: normalizedResult.inboundEvent.messageId,
        actionTag: normalizedResult.inboundEvent.actionTag,
        signature: envelope.signature,
        payload: normalizedResult.inboundEvent.body,
        expiresAt: expiresAt(normalizedResult.inboundEvent.receivedAt),
        createdAt: normalizedResult.inboundEvent.receivedAt
      });

      const ackResult = await ackAndMeasure(envelope.ack, startedAtMs, now, maxAckDelayMs);

      if (!inserted) {
        return {
          status: "duplicate",
          dedupeKey,
          ...ackResult
        };
      }

      scheduleAsync(async () => {
        const normalizedReply = {
          ...normalizedResult.normalizedReply,
          dedupeKey
        };

        await deps.resolveHumanReply?.(normalizedReply);
        await deps.enqueueNormalizedReply(normalizedReply);
      });

      return {
        status: "accepted",
        dedupeKey,
        ...ackResult
      };
    }
  };
};
