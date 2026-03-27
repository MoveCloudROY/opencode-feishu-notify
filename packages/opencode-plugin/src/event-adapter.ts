import { z } from "zod";

import {
  mapObservationToV1DomainEvent,
  type OpenCodeLifecycleObservation,
  type OpenCodeLifecycleStatus,
  type V1DomainEvent
} from "@feishu-opencode/shared";

import { createNoopLogger, type OpenCodeLogger } from "./logger.js";

const SUPPORTED_OUTBOUND_HOOK_STATUSES = ["completed", "interrupted"] as const;

const OpenCodeHookEventSchema = z.object({
  status: z.string().min(1),
  taskId: z.string().min(1),
  openId: z.string().min(1),
  observedAt: z.string().datetime(),
  correlationId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).default({})
});

export type OpenCodeHookEvent = z.infer<typeof OpenCodeHookEventSchema>;

export type EventAdapterDependencies = {
  logger?: OpenCodeLogger;
};

const isSupportedOutboundHookStatus = (
  status: string
): status is (typeof SUPPORTED_OUTBOUND_HOOK_STATUSES)[number] => {
  return SUPPORTED_OUTBOUND_HOOK_STATUSES.includes(
    status as (typeof SUPPORTED_OUTBOUND_HOOK_STATUSES)[number]
  );
};

export const createEventAdapter = (deps: EventAdapterDependencies = {}) => {
  const logger = deps.logger ?? createNoopLogger();

  return {
    fromHookEvent(eventInput: OpenCodeHookEvent): V1DomainEvent | null {
      const event = OpenCodeHookEventSchema.parse(eventInput);

      if (isSupportedOutboundHookStatus(event.status)) {
        const observation: OpenCodeLifecycleObservation = {
          taskId: event.taskId,
          openId: event.openId,
          status: event.status,
          observedAt: event.observedAt,
          correlationId: event.correlationId,
          payload: event.payload
        };

        return mapObservationToV1DomainEvent(observation);
      }

      if (event.status === "awaiting_human_reply") {
        logger.debug("Ignoring awaiting_human_reply hook event until wait-flow boundary support", {
          taskId: event.taskId,
          openId: event.openId
        });
        return null;
      }

      logger.debug("Ignoring unsupported OpenCode hook event", {
        status: event.status,
        taskId: event.taskId,
        openId: event.openId
      });
      return null;
    },

    fromAwaitingHumanReplyBoundary(
      observationInput: Omit<OpenCodeLifecycleObservation, "status"> & {
        status?: OpenCodeLifecycleStatus;
      }
    ): V1DomainEvent {
      const observation: OpenCodeLifecycleObservation = {
        ...observationInput,
        status: "awaiting_human_reply"
      };

      return mapObservationToV1DomainEvent(observation);
    },

    fromSessionLifecycleEvent(input: {
      sessionId: string;
      eventType: "session.idle" | "session.error";
      openId: string;
      observedAt: string;
      payload?: Record<string, unknown>;
    }): V1DomainEvent {
      const statusMap = {
        "session.idle": "completed" as const,
        "session.error": "interrupted" as const
      };

      const status = statusMap[input.eventType];

      const observation: OpenCodeLifecycleObservation = {
        taskId: input.sessionId,
        openId: input.openId,
        status,
        observedAt: input.observedAt,
        payload: input.payload ?? {}
      };

      return mapObservationToV1DomainEvent(observation);
    }
  };
};
