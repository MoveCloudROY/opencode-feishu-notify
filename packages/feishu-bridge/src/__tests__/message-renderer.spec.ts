import { describe, expect, it } from "vitest";

import { EXPECTED_V1_DOMAIN_EVENT_FIXTURES } from "../../../shared/src/v1/fixtures.js";

import {
  renderFeishuMessageForEvent,
  renderFeishuMessageForSessionTestMessage,
  type SessionTestMessage
} from "../services/outbound/message-renderer.js";

const getFixtureEvent = (type: (typeof EXPECTED_V1_DOMAIN_EVENT_FIXTURES)[number]["type"]) => {
  const event = EXPECTED_V1_DOMAIN_EVENT_FIXTURES.find((item) => item.type === type);
  if (!event) {
    throw new Error(`Missing fixture event for type=${type}`);
  }

  return event;
};

describe("renderFeishuMessageForEvent", () => {
  it("renders task.completed as single-user text payload", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("task.completed"));

    expect(rendered).not.toBeNull();
    expect(rendered?.request.receiveIdType).toBe("open_id");
    expect(rendered?.request.receiveId).toBe("ou_123");
    expect(rendered?.request.msgType).toBe("text");
    expect(JSON.parse(rendered?.request.content ?? "{}")).toEqual({
      text: "Task task-completed completed. done"
    });
  });

  it("renders task.interrupted as single-user text payload", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("task.interrupted"));

    expect(rendered).not.toBeNull();
    expect(rendered?.request.receiveIdType).toBe("open_id");
    expect(rendered?.request.msgType).toBe("text");
    expect(JSON.parse(rendered?.request.content ?? "{}")).toEqual({
      text: "Task task-interrupted interrupted. Reason: cancelled"
    });
  });

  it("renders task.awaiting_human_reply as interactive card with correlation value", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("task.awaiting_human_reply"));
    const card = JSON.parse(rendered?.request.content ?? "{}");
    const button = card.elements?.[1]?.actions?.[0];

    expect(rendered).not.toBeNull();
    expect(rendered?.request.receiveIdType).toBe("open_id");
    expect(rendered?.request.msgType).toBe("interactive");
    expect(button?.value).toEqual({
      correlationId: "corr-awaiting-1",
      taskId: "task-awaiting",
      openId: "ou_123"
    });
  });

  it("skips unsupported domain events", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("task.reply_received"));
    expect(rendered).toBeNull();
  });
});

describe("renderFeishuMessageForSessionTestMessage", () => {
  const base = {
    sessionId: "session-1",
    openId: "ou_test",
    taskId: "task-1"
  };

  it("renders session-start test message as text", () => {
    const message: SessionTestMessage = {
      kind: "session_start",
      ...base
    };

    const rendered = renderFeishuMessageForSessionTestMessage(message);

    expect(rendered.previewText).toContain("Session session-1 started");
    expect(rendered.request.receiveIdType).toBe("open_id");
    expect(rendered.request.receiveId).toBe("ou_test");
    expect(rendered.request.msgType).toBe("text");
    expect(JSON.parse(rendered.request.content)).toEqual({
      text: "Session session-1 started. Task: task-1"
    });
  });

  it.each([
    ["completed", "Session session-1 status updated: completed."],
    ["success", "Session session-1 status updated: success."],
    ["interrupted", "Session session-1 status updated: interrupted."]
  ] as const)("renders %s status as text", (status, expectedText) => {
    const message: SessionTestMessage = {
      kind: "session_status",
      ...base,
      status
    };

    const rendered = renderFeishuMessageForSessionTestMessage(message);

    expect(rendered.request.msgType).toBe("text");
    expect(rendered.previewText).toBe(expectedText);
    expect(JSON.parse(rendered.request.content)).toEqual({
      text: expectedText
    });
  });

  it("renders awaiting_reply status as interactive card", () => {
    const message: SessionTestMessage = {
      kind: "session_status",
      ...base,
      status: "awaiting_reply"
    };

    const rendered = renderFeishuMessageForSessionTestMessage(message);
    const card = JSON.parse(rendered.request.content);
    const action = card.elements?.[1]?.actions?.[0];

    expect(rendered.request.msgType).toBe("interactive");
    expect(rendered.previewText).toContain("awaiting reply");
    expect(action?.tag).toBe("button");
    expect(action?.text?.content).toMatch(/reply/i);
    expect(action?.value).toEqual({
      sessionId: "session-1",
      taskId: "task-1",
      openId: "ou_test"
    });
  });

  it("renders awaiting_authorization status as interactive card with approve/reject", () => {
    const message: SessionTestMessage = {
      kind: "session_status",
      ...base,
      status: "awaiting_authorization"
    };

    const rendered = renderFeishuMessageForSessionTestMessage(message);
    const card = JSON.parse(rendered.request.content);
    const actions = card.elements?.[1]?.actions ?? [];
    const labels = actions.map((action: { text?: { content?: string } }) => action.text?.content);

    expect(rendered.request.msgType).toBe("interactive");
    expect(rendered.previewText).toContain("awaiting authorization");
    expect(labels).toEqual(expect.arrayContaining(["Approve", "Reject"]));
  });
});
