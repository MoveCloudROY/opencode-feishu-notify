import { describe, expect, it } from "vitest";

import { ALL_V1_DOMAIN_EVENT_FIXTURES } from "../../../shared/src/v1/fixtures.js";

import {
  renderFeishuMessageForEvent,
  renderFeishuMessageForSessionTestMessage,
  renderFeishuMessageForSessionCard,
  renderAuthorizationCardAckResponse,
  renderFeishuMessageForSelectionCard,
  renderSelectionCardAckResponse,
  formatSelectionResultAsText,
  formatSelectionResultAsJson,
  type SessionTestMessage,
  type SessionCardMessage,
  type SelectionOption,
  type SessionSelectionCardMessage,
  type SelectionResult,
} from "../services/outbound/message-renderer.js";
const getFixtureEvent = (type: (typeof ALL_V1_DOMAIN_EVENT_FIXTURES)[number]["type"]) => {
  const event = ALL_V1_DOMAIN_EVENT_FIXTURES.find((item) => item.type === type);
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

  it("renders question.asked as text message with prompt", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("question.asked"));

    expect(rendered).not.toBeNull();
    expect(rendered?.request.receiveIdType).toBe("open_id");
    expect(rendered?.request.receiveId).toBe("ou_123");
    expect(rendered?.request.msgType).toBe("text");
    const content = JSON.parse(rendered?.request.content ?? "{}") as { text: string };
    expect(content.text).toContain("task-question");
    expect(content.text).toContain("Which option?");
  });

  it("renders permission.asked as text message with operation", () => {
    const rendered = renderFeishuMessageForEvent(getFixtureEvent("permission.asked"));

    expect(rendered).not.toBeNull();
    expect(rendered?.request.receiveIdType).toBe("open_id");
    expect(rendered?.request.receiveId).toBe("ou_123");
    expect(rendered?.request.msgType).toBe("text");
    const content = JSON.parse(rendered?.request.content ?? "{}") as { text: string };
    expect(content.text).toContain("task-permission");
    expect(content.text).toContain("fs:write");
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

describe("renderFeishuMessageForSessionCard", () => {
  it("renders authorization card with correct msgType", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    expect(rendered.request.msgType).toBe("interactive");
    expect(rendered.request.receiveId).toBe("ou_test");
    expect(rendered.request.receiveIdType).toBe("open_id");
  });

  it("authorization card header title contains session id", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    const card = JSON.parse(rendered.request.content);
    expect(card.header.title.content).toBe("Session:s1");
  });

  it("authorization card body contains required operation text", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    const card = JSON.parse(rendered.request.content);
    const markdown = card.body.elements[0]?.columns?.[0]?.elements?.[0]?.content;
    expect(markdown).toBe("Run npm install");
  });

  it("authorization card has three buttons: accept_once, accept_always, reject", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    const card = JSON.parse(rendered.request.content);
    const buttons = [card.body.elements[1], card.body.elements[2], card.body.elements[3]];
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.behaviors?.[0]?.value?.action).toBe("accept_once");
    expect(buttons[1]?.behaviors?.[0]?.value?.action).toBe("accept_always");
    expect(buttons[2]?.behaviors?.[0]?.value?.action).toBe("reject");
  });

  it("authorization card callback values include sessionId and openId", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    const card = JSON.parse(rendered.request.content);
    const buttons = [card.body.elements[1], card.body.elements[2], card.body.elements[3]];
    buttons.forEach((button: { behaviors?: Array<{ value?: Record<string, unknown> }> }) => {
      const value = button.behaviors?.[0]?.value;
      expect(value?.sessionId).toBe("s1");
      expect(value?.openId).toBe("ou_test");
    });
  });

  it("authorization card callback includes taskId when provided", () => {
    const message = {
      kind: "authorization" as const,
      sessionId: "s1",
      openId: "ou_test",
      taskId: "t1",
      requiredOperation: "Run npm install"
    };
    const rendered = renderFeishuMessageForSessionCard(message);
    const card = JSON.parse(rendered.request.content);
    const buttons = [card.body.elements[1], card.body.elements[2], card.body.elements[3]];
    buttons.forEach((button: { behaviors?: Array<{ value?: Record<string, unknown> }> }) => {
      const value = button.behaviors?.[0]?.value;
      expect(value?.taskId).toBe("t1");
    });
  });

  it("throws for unsupported card kind", () => {
    const message = {
      kind: "unknown",
      sessionId: "s1",
      openId: "ou_test",
      requiredOperation: "Run npm install"
    } as unknown;
    expect(() => renderFeishuMessageForSessionCard(message as SessionCardMessage)).toThrow(
      /Unsupported session card kind/
    );
  });
});

describe("renderAuthorizationCardAckResponse", () => {
  const baseMessage: SessionCardMessage = {
    kind: "authorization",
    sessionId: "s1",
    openId: "ou_test",
    requiredOperation: "Run npm install"
  };

  const getTagsMarkdown = (ack: ReturnType<typeof renderAuthorizationCardAckResponse>): string => {
    const data = ack.card?.data as { body?: { elements?: unknown[] } };
    const elements = data?.body?.elements ?? [];
    // Last element is the markdown tags row (index 1, after column_set at index 0)
    const tagsRow = elements[1] as { content?: string };
    return tagsRow?.content ?? "";
  };

  it("approve_once: 本次接受 tag is blue, others are neutral", () => {
    const markdown = getTagsMarkdown(renderAuthorizationCardAckResponse(baseMessage, "approve_once"));
    expect(markdown).toContain("color='blue'>本次接受");
    expect(markdown).toContain("color='neutral'>永久接受");
    expect(markdown).toContain("color='neutral'>拒绝");
  });

  it("approve_always: 永久接受 tag is blue, others are neutral", () => {
    const markdown = getTagsMarkdown(renderAuthorizationCardAckResponse(baseMessage, "approve_always"));
    expect(markdown).toContain("color='neutral'>本次接受");
    expect(markdown).toContain("color='blue'>永久接受");
    expect(markdown).toContain("color='neutral'>拒绝");
  });

  it("reject: 拒绝 tag is red, others are neutral", () => {
    const markdown = getTagsMarkdown(renderAuthorizationCardAckResponse(baseMessage, "reject"));
    expect(markdown).toContain("color='neutral'>本次接受");
    expect(markdown).toContain("color='neutral'>永久接受");
    expect(markdown).toContain("color='red'>拒绝");
  });

  it("approve_once: header is green with check icon", () => {
    const ack = renderAuthorizationCardAckResponse(baseMessage, "approve_once");
    const data = ack.card?.data as { header?: { template?: string; icon?: { token?: string } } };
    expect(data.header?.template).toBe("green");
    expect(data.header?.icon?.token).toBe("check-colorful");
  });

  it("reject: header is red with close icon", () => {
    const ack = renderAuthorizationCardAckResponse(baseMessage, "reject");
    const data = ack.card?.data as { header?: { template?: string; icon?: { token?: string } } };
    expect(data.header?.template).toBe("red");
    expect(data.header?.icon?.token).toBe("close-colorful");
  });

  it("toast content reflects decision", () => {
    expect(renderAuthorizationCardAckResponse(baseMessage, "approve_once").toast?.content).toBe("已接受");
    expect(renderAuthorizationCardAckResponse(baseMessage, "approve_always").toast?.content).toBe("已接受");
    expect(renderAuthorizationCardAckResponse(baseMessage, "reject").toast?.content).toBe("已拒绝");
  });
});

type ButtonLike = {
  type?: string;
  behaviors?: Array<{ value?: Record<string, unknown> }>;
};

// Recursively extract all elements with tag="button" from a card object
function extractButtonsFromCard(obj: unknown): ButtonLike[] {
  if (!obj || typeof obj !== "object") return [];
  if (Array.isArray(obj)) return obj.flatMap(extractButtonsFromCard);
  const record = obj as Record<string, unknown>;
  if (record["tag"] === "button") return [record as ButtonLike];
  return Object.values(record).flatMap(extractButtonsFromCard);
}

describe("renderFeishuMessageForSelectionCard", () => {
  const baseOptions: SelectionOption[] = [
    { label: "A", name: "基础规划方案", description: "适合入门级项目", recommended: true },
    { label: "B", name: "进阶规划方案", description: "适合中等复杂度项目" },
    { label: "C", name: "高级规划方案", description: "适合大型复杂项目" },
  ];

  const baseMessage: SessionSelectionCardMessage = {
    kind: "single_selection",
    sessionId: "s1",
    openId: "ou_test",
    title: "规划方案选择",
    prompt: "请选择合适的规划方案",
    options: baseOptions,
  };

  it("returns interactive msgType with open_id receiveIdType", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    expect(rendered.request.msgType).toBe("interactive");
    expect(rendered.request.receiveIdType).toBe("open_id");
    expect(rendered.request.receiveId).toBe("ou_test");
  });

  it("card header contains title and is blue", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    expect(card.schema).toBe("2.0");
    expect(card.header.template).toBe("blue");
    expect(card.header.title.content).toContain("s1");
  });

  it("card body contains one button per option with select_option action", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const cardStr = rendered.request.content;
    expect(cardStr).toContain('"action":"select_option"');
    const matchCount = (cardStr.match(/"action":"select_option"/g) ?? []).length;
    expect(matchCount).toBe(3);
  });

  it("recommended option button has primary_filled type", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    const allButtons = extractButtonsFromCard(card);
    const buttonA = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.["optionLabel"] === "A");
    expect(buttonA?.type).toBe("primary_filled");
  });

  it("non-recommended option button has default type", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    const allButtons = extractButtonsFromCard(card);
    const buttonB = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.["optionLabel"] === "B");
    expect(buttonB?.type).toBe("default");
  });

  it("option button callback value includes sessionId, openId, and optionLabel", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    const allButtons = extractButtonsFromCard(card);
    const buttonA = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.["optionLabel"] === "A");
    const val = buttonA?.behaviors?.[0]?.value;
    expect(val?.["sessionId"]).toBe("s1");
    expect(val?.["openId"]).toBe("ou_test");
    expect(val?.["optionLabel"]).toBe("A");
  });

  it("card body contains a form with custom input and submit_custom callback", () => {
    const cardStr = renderFeishuMessageForSelectionCard(baseMessage).request.content;
    expect(cardStr).toContain('"submit_custom"');
    expect(cardStr).toContain('"custom_answer"');
  });

  it("multi_selection card contains confirm_selection callback", () => {
    const msg: SessionSelectionCardMessage = { ...baseMessage, kind: "multi_selection" };
    const cardStr = renderFeishuMessageForSelectionCard(msg).request.content;
    expect(cardStr).toContain('"confirm_selection"');
  });

  it("single_selection card does NOT contain confirm_selection callback", () => {
    const cardStr = renderFeishuMessageForSelectionCard(baseMessage).request.content;
    expect(cardStr).not.toContain('"confirm_selection"');
  });
});

describe("renderSelectionCardAckResponse", () => {
  const baseOptions: SelectionOption[] = [
    { label: "A", name: "基础规划方案", description: "适合入门级项目", recommended: true },
    { label: "B", name: "进阶规划方案", description: "适合中等复杂度项目" },
  ];

  const baseMessage: SessionSelectionCardMessage = {
    kind: "single_selection",
    sessionId: "s1",
    openId: "ou_test",
    title: "规划方案选择",
    prompt: "请选择",
    options: baseOptions,
  };

  const getAckCardStr = (selections: string[], custom?: string) =>
    JSON.stringify(renderSelectionCardAckResponse(baseMessage, selections, custom).card?.data);

  it("selected option tag is blue, unselected is neutral", () => {
    const cardStr = getAckCardStr(["A"]);
    expect(cardStr).toContain("color='blue'");
    expect(cardStr).toContain("color='neutral'");
  });

  it("selected option tag content contains option name", () => {
    const cardStr = getAckCardStr(["A"]);
    expect(cardStr).toContain("基础规划方案");
  });

  it("multiple selections: both selected options are blue", () => {
    const cardStr = getAckCardStr(["A", "B"]);
    const blueCount = (cardStr.match(/color='blue'/g) ?? []).length;
    expect(blueCount).toBeGreaterThanOrEqual(2);
  });

  it("custom submission: shows custom tag in blue", () => {
    const cardStr = getAckCardStr([], "用户输入的内容");
    expect(cardStr).toContain("color='blue'");
    expect(cardStr).toContain("用户输入的内容");
  });

  it("header is green after selection", () => {
    const ack = renderSelectionCardAckResponse(baseMessage, ["A"]);
    const data = ack.card?.data as { header?: { template?: string } };
    expect(data.header?.template).toBe("green");
  });

  it("toast content is shown", () => {
    const ack = renderSelectionCardAckResponse(baseMessage, ["A"]);
    expect(ack.toast?.content).toBeTruthy();
  });
});

describe("formatSelectionResult", () => {
  it("formatSelectionResultAsText: single selection", () => {
    const result: SelectionResult = {
      sessionId: "s1",
      selections: [{ label: "A", name: "基础规划方案", description: "适合入门级项目" }],
    };
    const text = formatSelectionResultAsText(result);
    expect(text).toContain("s1");
    expect(text).toContain("A");
    expect(text).toContain("基础规划方案");
  });

  it("formatSelectionResultAsText: multi selection comma separated", () => {
    const result: SelectionResult = {
      sessionId: "s1",
      selections: [
        { label: "A", name: "基础规划方案", description: "适合入门级项目" },
        { label: "C", name: "高级规划方案", description: "适合大型复杂项目" },
      ],
    };
    const text = formatSelectionResultAsText(result);
    expect(text).toContain("A（基础规划方案）");
    expect(text).toContain("C（高级规划方案）");
    expect(text).toContain(",");
  });

  it("formatSelectionResultAsText: custom input", () => {
    const result: SelectionResult = {
      sessionId: "s1",
      selections: [{ label: "custom", name: "custom", description: "用户输入的内容" }],
    };
    const text = formatSelectionResultAsText(result);
    expect(text).toContain("custom");
    expect(text).toContain("用户输入的内容");
  });

  it("formatSelectionResultAsJson: returns valid JSON with sessionId and selections array", () => {
    const result: SelectionResult = {
      sessionId: "s1",
      selections: [{ label: "A", name: "基础规划方案", description: "适合入门级项目" }],
    };
    const json = JSON.parse(formatSelectionResultAsJson(result));
    expect(json.sessionId).toBe("s1");
    expect(json.selections).toHaveLength(1);
    expect(json.selections[0].label).toBe("A");
    expect(json.selections[0].name).toBe("基础规划方案");
    expect(json.selections[0].description).toBe("适合入门级项目");
  });

  it("formatSelectionResultAsJson: custom input has label=custom", () => {
    const result: SelectionResult = {
      sessionId: "s1",
      selections: [{ label: "custom", name: "custom", description: "用户输入的内容" }],
    };
    const json = JSON.parse(formatSelectionResultAsJson(result));
    expect(json.selections[0].label).toBe("custom");
    expect(json.selections[0].description).toBe("用户输入的内容");
  });
});
