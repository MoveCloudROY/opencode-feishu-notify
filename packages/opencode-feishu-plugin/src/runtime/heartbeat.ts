import {
  computeBridgeIngressSignature
} from "../sdk/bridge-publisher.js";
import { createNoopLogger, type OpenCodeLogger } from "../sdk/logger.js";

const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;

export type HeartbeatDeps = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  intervalMs?: number;
  getSessionId: () => string | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  setIntervalImpl?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl?: (id: ReturnType<typeof setInterval>) => void;
  logger?: OpenCodeLogger;
};

export const createHeartbeat = (deps: HeartbeatDeps) => {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const setIntervalImpl = deps.setIntervalImpl ?? setInterval;
  const clearIntervalImpl = deps.clearIntervalImpl ?? clearInterval;
  const logger = deps.logger ?? createNoopLogger();
  const intervalMs = deps.intervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;

  let intervalId: ReturnType<typeof setInterval> | null = null;
  let running = false;
  let startedAt: Date | null = null;

  const sendHeartbeat = async (): Promise<void> => {
    const sessionId = deps.getSessionId();
    if (!sessionId || !startedAt) {
      return;
    }

    const sentAtDate = now();
    const sentAt = sentAtDate.toISOString();
    const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
    const uptimeSeconds = Math.max(0, Math.floor((sentAtDate.getTime() - startedAt.getTime()) / 1000));
    const requestId = crypto.randomUUID();

    const body = JSON.stringify({
      requestId,
      sentAt,
      operation: {
        operation: "heartbeat",
        sessionId,
        uptimeSeconds
      }
    });

    const signature = computeBridgeIngressSignature(
      deps.bridgeSharedSecret,
      unixTimestampSeconds,
      body
    );

    try {
      await fetchImpl(deps.bridgeIngressUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": unixTimestampSeconds,
          "x-feishu-plugin-signature": signature
        },
        body
      });
    } catch (error) {
      logger.error("Failed to send plugin heartbeat", {
        error,
        sessionId
      });
    }
  };

  return {
    start() {
      if (running) {
        return;
      }

      startedAt = now();
      intervalId = setIntervalImpl(() => {
        void sendHeartbeat();
      }, intervalMs);
      running = true;
    },
    stop() {
      if (!running || !intervalId) {
        return;
      }

      clearIntervalImpl(intervalId);
      intervalId = null;
      running = false;
    },
    isRunning() {
      return running;
    }
  };
};
