import { describe, expect, it } from "vitest";

import {
  CORRELATION_RECORD_FIXTURES,
  EXPECTED_V1_DOMAIN_EVENT_FIXTURES,
  OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES,
  mapObservationToV1DomainEvent,
  validateCorrelationRecords
} from "../index.js";

describe("fixture-driven state mapping", () => {
  it("maps OpenCode lifecycle observations into v1 domain events", () => {
    const mappedEvents = OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES.map((observation) =>
      mapObservationToV1DomainEvent(observation)
    );

    expect(mappedEvents).toEqual(EXPECTED_V1_DOMAIN_EVENT_FIXTURES);
  });

  it("accepts a single active awaiting-human task for one user", () => {
    const records = validateCorrelationRecords(CORRELATION_RECORD_FIXTURES);

    expect(records).toHaveLength(2);
    expect(records[0]?.state).toBe("awaiting_human_reply");
    expect(records[1]?.state).toBe("reply_received");
  });

  it("rejects multiple active waiting tasks for one user", () => {
    expect(() =>
      validateCorrelationRecords([
        {
          correlationId: "corr-1",
          taskId: "task-1",
          openId: "ou_123",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:00:00.000Z",
          expiresAt: "2026-03-21T09:00:00.000Z"
        },
        {
          correlationId: "corr-2",
          taskId: "task-2",
          openId: "ou_123",
          state: "awaiting_human_reply",
          createdAt: "2026-03-21T08:05:00.000Z",
          expiresAt: "2026-03-21T09:05:00.000Z"
        }
      ])
    ).toThrowErrorMatchingInlineSnapshot(
      `[Error: Only one active awaiting-human task is allowed per user in v1. open_id=ou_123]`
    );
  });
});
