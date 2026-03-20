import { describe, expect, it, vi } from "vitest";

import { OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES } from "@feishu-opencode/shared";

import { createEventAdapter } from "../event-adapter.js";

describe("event adapter", () => {
  it("maps completed hook events into canonical domain events", () => {
    const completedFixture = OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES.find(
      (fixture) => fixture.status === "completed"
    );

    expect(completedFixture).toBeDefined();

    const adapter = createEventAdapter();
    const domainEvent = adapter.fromHookEvent({
      status: "completed",
      taskId: completedFixture!.taskId,
      openId: completedFixture!.openId,
      observedAt: completedFixture!.observedAt,
      payload: completedFixture!.payload
    });

    expect(domainEvent).toMatchObject({
      type: "task.completed",
      taskId: completedFixture!.taskId,
      openId: completedFixture!.openId,
      occurredAt: completedFixture!.observedAt,
      payload: completedFixture!.payload
    });
  });

  it("maps interrupted hook events into canonical domain events", () => {
    const interruptedFixture = OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES.find(
      (fixture) => fixture.status === "interrupted"
    );

    expect(interruptedFixture).toBeDefined();

    const adapter = createEventAdapter();
    const domainEvent = adapter.fromHookEvent({
      status: "interrupted",
      taskId: interruptedFixture!.taskId,
      openId: interruptedFixture!.openId,
      observedAt: interruptedFixture!.observedAt,
      payload: interruptedFixture!.payload
    });

    expect(domainEvent).toMatchObject({
      type: "task.interrupted",
      taskId: interruptedFixture!.taskId,
      openId: interruptedFixture!.openId,
      occurredAt: interruptedFixture!.observedAt,
      payload: interruptedFixture!.payload
    });
  });

  it("ignores awaiting_human_reply hook events until wait-flow boundary wiring", () => {
    const debug = vi.fn();
    const adapter = createEventAdapter({
      logger: {
        debug,
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });

    const event = adapter.fromHookEvent({
      status: "awaiting_human_reply",
      taskId: "task-awaiting",
      openId: "ou_123",
      observedAt: "2026-03-21T08:00:00.000Z",
      correlationId: "corr-awaiting-1",
      payload: { prompt: "Need confirmation" }
    });

    expect(event).toBeNull();
    expect(debug).toHaveBeenCalledTimes(1);
  });

  it("ignores unsupported hook event statuses safely", () => {
    const debug = vi.fn();
    const adapter = createEventAdapter({
      logger: {
        debug,
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    });

    const event = adapter.fromHookEvent({
      status: "unknown_status",
      taskId: "task-unknown",
      openId: "ou_123",
      observedAt: "2026-03-21T08:00:00.000Z",
      payload: {}
    });

    expect(event).toBeNull();
    expect(debug).toHaveBeenCalledTimes(1);
  });

  it("emits awaiting_human_reply only from explicit wait-flow boundary input", () => {
    const adapter = createEventAdapter();

    const event = adapter.fromAwaitingHumanReplyBoundary({
      taskId: "task-awaiting",
      openId: "ou_123",
      observedAt: "2026-03-21T08:00:00.000Z",
      correlationId: "corr-awaiting-1",
      payload: { prompt: "Need confirmation" }
    });

    expect(event).toMatchObject({
      type: "task.awaiting_human_reply",
      taskId: "task-awaiting",
      openId: "ou_123",
      correlationId: "corr-awaiting-1"
    });
  });
});
