import { createEventAdapter } from "../sdk/event-adapter.js";
import {
  createBridgePublisher,
  computeBridgeIngressSignature
} from "../sdk/bridge-publisher.js";
import { createNoopLogger, type OpenCodeLogger } from "../sdk/logger.js";

type SessionEventInput = {
  type: string;
  properties?: Record<string, unknown>;
};

type SessionMappedType = "task.completed" | "task.interrupted";

type SessionEventOperation = {
  operation: "session_event";
  sessionId: string;
  eventType: string;
  mappedType?: SessionMappedType;
  payload: Record<string, unknown>;
};

const hasMappedType = (eventType: string): eventType is "session.idle" | "session.error" => {
  return eventType === "session.idle" || eventType === "session.error";
};

const getMappedType = (eventType: string): SessionMappedType | undefined => {
  if (eventType === "session.idle") {
    return "task.completed";
  }

  if (eventType === "session.error") {
    return "task.interrupted";
  }

  return undefined;
};

const isSupportedSessionEventType = (eventType: string): boolean => {
  return (
    eventType === "session.idle" ||
    eventType === "session.error" ||
    eventType === "session.created" ||
    eventType === "session.updated" ||
    eventType === "question.asked" ||
    eventType === "permission.asked"
  );
};

export const mapOpenCodeEventToSessionEventPayload = (
  eventType: string,
  sessionId: string,
  payload: Record<string, unknown>
): SessionEventOperation => {
  const mappedType = getMappedType(eventType);

  return {
    operation: "session_event",
    sessionId,
    eventType,
    ...(mappedType ? { mappedType } : {}),
    payload
  };
};

export type SessionEventHandlerDeps = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  getSessionId: () => string | null;
  defaultOpenId: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  logger?: OpenCodeLogger;
};

export const createSessionEventHandler = (deps: SessionEventHandlerDeps) => {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? createNoopLogger();
  const eventAdapter = createEventAdapter({ logger });
  const publisher = createBridgePublisher({
    bridgeIngressUrl: deps.bridgeIngressUrl,
    bridgeSharedSecret: deps.bridgeSharedSecret,
    fetchImpl,
    now
  });

  return {
    async handleEvent(event: SessionEventInput): Promise<void> {
      if (!isSupportedSessionEventType(event.type)) {
        logger.debug("Skipping unsupported OpenCode session event", {
          eventType: event.type
        });
        return;
      }

      const sessionId = deps.getSessionId();
      if (!sessionId) {
        logger.warn("Skipping session event because no active session id is available", {
          eventType: event.type
        });
        return;
      }

      const payload = event.properties ?? {};
      const sentAtDate = now();
      const sentAt = sentAtDate.toISOString();
      const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
      const requestId = `session-event-${sessionId}-${unixTimestampSeconds}`;
      const operation = mapOpenCodeEventToSessionEventPayload(event.type, sessionId, payload);
      const body = JSON.stringify({
        requestId,
        sentAt,
        operation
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

        if (hasMappedType(event.type)) {
          const domainEvent = eventAdapter.fromSessionLifecycleEvent({
            sessionId,
            eventType: event.type,
            openId: deps.defaultOpenId,
            observedAt: sentAt,
            payload
          });
          await publisher.publish(domainEvent);
        } else if (event.type === "question.asked" || event.type === "permission.asked") {
          const domainEvent = {
            type: event.type as "question.asked" | "permission.asked",
            taskId: sessionId,
            openId: deps.defaultOpenId,
            occurredAt: sentAt,
            payload
          };
          await publisher.publish(domainEvent);
        }
      } catch (error) {
        logger.error("Failed to handle OpenCode session lifecycle event", {
          eventType: event.type,
          sessionId,
          error
        });
      }
    }
  };
};
