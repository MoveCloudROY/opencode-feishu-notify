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

  it("maps session.idle event to task.completed domain event", () => {
    const adapter = createEventAdapter();
    const domainEvent = adapter.fromSessionLifecycleEvent({
      sessionId: "session-idle-123",
      eventType: "session.idle",
      openId: "ou_456",
      observedAt: "2026-03-27T10:00:00.000Z",
      payload: { reason: "inactivity" }
    });

    expect(domainEvent).toMatchObject({
      type: "task.completed",
      taskId: "session-idle-123",
      openId: "ou_456",
      occurredAt: "2026-03-27T10:00:00.000Z",
      payload: { reason: "inactivity" }
    });
  });

  it("maps session.error event to task.interrupted domain event", () => {
    const adapter = createEventAdapter();
    const domainEvent = adapter.fromSessionLifecycleEvent({
      sessionId: "session-error-456",
      eventType: "session.error",
      openId: "ou_789",
      observedAt: "2026-03-27T11:00:00.000Z",
      payload: { error: "connection_lost" }
    });

    expect(domainEvent).toMatchObject({
      type: "task.interrupted",
      taskId: "session-error-456",
      openId: "ou_789",
      occurredAt: "2026-03-27T11:00:00.000Z",
      payload: { error: "connection_lost" }
    });
  });

  it("uses sessionId as taskId in fromSessionLifecycleEvent output", () => {
    const adapter = createEventAdapter();
    const sessionId = "unique-session-123";

    const eventIdle = adapter.fromSessionLifecycleEvent({
      sessionId,
      eventType: "session.idle",
      openId: "ou_123",
      observedAt: "2026-03-27T10:00:00.000Z"
    });

    const eventError = adapter.fromSessionLifecycleEvent({
      sessionId,
      eventType: "session.error",
      openId: "ou_123",
      observedAt: "2026-03-27T11:00:00.000Z"
    });

    expect(eventIdle.taskId).toBe(sessionId);
    expect(eventError.taskId).toBe(sessionId);
  });

  it("handles optional payload in fromSessionLifecycleEvent", () => {
    const adapter = createEventAdapter();

    const eventWithoutPayload = adapter.fromSessionLifecycleEvent({
      sessionId: "session-no-payload",
      eventType: "session.idle",
      openId: "ou_123",
      observedAt: "2026-03-27T10:00:00.000Z"
    });

    const eventWithPayload = adapter.fromSessionLifecycleEvent({
      sessionId: "session-with-payload",
      eventType: "session.error",
      openId: "ou_456",
      observedAt: "2026-03-27T11:00:00.000Z",
      payload: { details: "test" }
    });

    expect(eventWithoutPayload.payload).toEqual({});
    expect(eventWithPayload.payload).toEqual({ details: "test" });
  });
});
