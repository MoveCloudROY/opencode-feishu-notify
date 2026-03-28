import { describe, expect, it } from "vitest";

import {
  CorrelationRecordSchema,
  V1DomainEventSchema
} from "@feishu-opencode/shared";

describe("session interaction and lifecycle contracts", () => {
  it("parses task.completed and task.interrupted lifecycle events", () => {
    const completed = V1DomainEventSchema.parse({
      type: "task.completed",
      taskId: "task-100",
      openId: "ou_completed",
      occurredAt: "2026-03-21T08:00:00.000Z",
      payload: { summary: "done" }
    });

    const interrupted = V1DomainEventSchema.parse({
      type: "task.interrupted",
      taskId: "task-101",
      openId: "ou_interrupted",
      occurredAt: "2026-03-21T08:01:00.000Z",
      payload: { reason: "cancelled" }
    });

    expect(completed.type).toBe("task.completed");
    expect(interrupted.type).toBe("task.interrupted");
  });

  it("defaults payload to an empty object when omitted", () => {
    const parsed = V1DomainEventSchema.parse({
      type: "task.completed",
      taskId: "task-102",
      openId: "ou_payload",
      occurredAt: "2026-03-21T08:02:00.000Z"
    });

    expect(parsed.payload).toEqual({});
  });

  it("accepts missing correlationId but rejects an empty string", () => {
    const withoutCorrelation = V1DomainEventSchema.parse({
      type: "task.interrupted",
      taskId: "task-103",
      openId: "ou_correlation",
      occurredAt: "2026-03-21T08:03:00.000Z",
      payload: {}
    });

    expect(withoutCorrelation.correlationId).toBeUndefined();
    expect(() =>
      V1DomainEventSchema.parse({
        type: "task.completed",
        taskId: "task-104",
        openId: "ou_correlation",
        occurredAt: "2026-03-21T08:04:00.000Z",
        correlationId: "",
        payload: {}
      })
    ).toThrow();
  });

  it("allows valid lifecycle record states and rejects unknown transition states", () => {
    const awaiting = CorrelationRecordSchema.parse({
      correlationId: "corr-await",
      taskId: "task-await",
      openId: "ou_state",
      state: "awaiting_human_reply",
      createdAt: "2026-03-21T08:05:00.000Z",
      expiresAt: "2026-03-21T09:05:00.000Z"
    });
    const replied = CorrelationRecordSchema.parse({
      correlationId: "corr-replied",
      taskId: "task-replied",
      openId: "ou_state",
      state: "reply_received",
      createdAt: "2026-03-21T08:06:00.000Z",
      expiresAt: "2026-03-21T09:06:00.000Z"
    });
    const expired = CorrelationRecordSchema.parse({
      correlationId: "corr-expired",
      taskId: "task-expired",
      openId: "ou_state",
      state: "expired",
      createdAt: "2026-03-21T08:07:00.000Z",
      expiresAt: "2026-03-21T09:07:00.000Z"
    });

    expect(awaiting.state).toBe("awaiting_human_reply");
    expect(replied.state).toBe("reply_received");
    expect(expired.state).toBe("expired");

    expect(() =>
      CorrelationRecordSchema.parse({
        correlationId: "corr-invalid",
        taskId: "task-invalid",
        openId: "ou_state",
        state: "resolved",
        createdAt: "2026-03-21T08:08:00.000Z",
        expiresAt: "2026-03-21T09:08:00.000Z"
      })
    ).toThrow();
  });
});
