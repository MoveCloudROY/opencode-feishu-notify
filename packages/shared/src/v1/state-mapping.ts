import { z } from "zod";

import {
  CorrelationRecordSchema,
  V1DomainEventSchema,
  assertSingleActiveAwaitingHumanTask
} from "./contracts.js";

const OPEN_CODE_LIFECYCLE_STATUSES = [
  "completed",
  "interrupted",
  "awaiting_human_reply",
  "reply_received"
] as const;

export const OpenCodeLifecycleStatusSchema = z.enum(OPEN_CODE_LIFECYCLE_STATUSES);

export const OpenCodeLifecycleObservationSchema = z.object({
  taskId: z.string().min(1),
  openId: z.string().min(1),
  status: OpenCodeLifecycleStatusSchema,
  observedAt: z.string().datetime(),
  correlationId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).default({})
});

export type OpenCodeLifecycleStatus = z.infer<typeof OpenCodeLifecycleStatusSchema>;
export type OpenCodeLifecycleObservation = z.infer<
  typeof OpenCodeLifecycleObservationSchema
>;

export const mapObservationToV1DomainEvent = (
  observationInput: OpenCodeLifecycleObservation
) => {
  const observation = OpenCodeLifecycleObservationSchema.parse(observationInput);

  return V1DomainEventSchema.parse({
    type: `task.${observation.status}`,
    taskId: observation.taskId,
    openId: observation.openId,
    occurredAt: observation.observedAt,
    correlationId: observation.correlationId,
    payload: observation.payload
  });
};

export const validateCorrelationRecords = (
  recordsInput: readonly z.input<typeof CorrelationRecordSchema>[]
) => {
  const records = recordsInput.map((record) => CorrelationRecordSchema.parse(record));
  assertSingleActiveAwaitingHumanTask(records);
  return records;
};
