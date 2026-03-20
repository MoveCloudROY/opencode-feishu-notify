import { describe, expect, it } from "vitest";

import { EXPECTED_V1_DOMAIN_EVENT_FIXTURES } from "../../../shared/src/v1/fixtures.js";

import { renderFeishuMessageForEvent } from "../services/outbound/message-renderer.js";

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
