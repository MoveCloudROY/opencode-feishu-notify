# Selection Card Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add `single_selection` and `multi_selection` card kinds to `send-session-card`, allowing the CLI to present named options to a Feishu user, wait for their choice, and return structured results.

**Architecture:** Extend `message-renderer.ts` with new types and render functions (symmetric with the existing authorization card pattern), then wire them into `opencode-bridge.ts` via new branches in `runSendSessionCard`. Multi-selection state is held in a closure `Set<string>` — no DB changes.

**Tech Stack:** TypeScript, Bun, Vitest, Feishu Card schema 2.0.

---

## Task 1: New types and failing tests for `renderFeishuMessageForSelectionCard`

**Files:**
- Modify: `packages/feishu-bridge/src/__tests__/message-renderer.spec.ts`
- Modify: `packages/feishu-bridge/src/services/outbound/message-renderer.ts` (types only)

**Step 1: Add type exports to message-renderer.ts**

Add these types (no implementations yet) at the end of the existing types section:

```ts
export type SelectionOption = {
  label: string;       // "A", "B", "C"
  name: string;        // "基础规划方案"
  description: string; // "适合入门级项目"
  recommended?: boolean;
};

export type SessionSelectionCardMessage = {
  kind: "single_selection" | "multi_selection";
  sessionId: string;
  openId: string;
  taskId?: string;
  title: string;
  prompt: string;
  options: SelectionOption[];
};

export type SelectionResult = {
  sessionId: string;
  selections: Array<{
    label: string;
    name: string;
    description: string;
  }>;
};
```

**Step 2: Write failing tests for `renderFeishuMessageForSelectionCard`**

Add a new `describe` block at the end of `message-renderer.spec.ts`:

```ts
import {
  // ... existing imports ...
  renderFeishuMessageForSelectionCard,
  renderSelectionCardAckResponse,
  formatSelectionResultAsText,
  formatSelectionResultAsJson,
  type SessionSelectionCardMessage,
  type SelectionResult,
} from "../services/outbound/message-renderer.js";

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
    const card = JSON.parse(rendered.request.content);
    // Find all buttons in the body (recursively via JSON string for simplicity)
    const cardStr = rendered.request.content;
    expect(cardStr).toContain('"action":"select_option"');
    // Should have 3 select_option callbacks
    const matchCount = (cardStr.match(/"action":"select_option"/g) ?? []).length;
    expect(matchCount).toBe(3);
  });

  it("recommended option button has primary_filled type", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const cardStr = rendered.request.content;
    // Option A is recommended — find its button type
    // The button for A should have primary_filled; we verify by checking card structure
    const card = JSON.parse(rendered.request.content);
    // Navigate: body.elements[0] = outer column_set, columns[0], inner column_set...
    // We search for buttons with their optionLabel in callback
    const allButtons = extractButtonsFromCard(card);
    const buttonA = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.optionLabel === "A");
    expect(buttonA?.type).toBe("primary_filled");
  });

  it("non-recommended option button has default type", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    const allButtons = extractButtonsFromCard(card);
    const buttonB = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.optionLabel === "B");
    expect(buttonB?.type).toBe("default");
  });

  it("option button callback value includes sessionId, openId, and optionLabel", () => {
    const rendered = renderFeishuMessageForSelectionCard(baseMessage);
    const card = JSON.parse(rendered.request.content);
    const allButtons = extractButtonsFromCard(card);
    const buttonA = allButtons.find((b: ButtonLike) => b?.behaviors?.[0]?.value?.optionLabel === "A");
    const val = buttonA?.behaviors?.[0]?.value;
    expect(val?.sessionId).toBe("s1");
    expect(val?.openId).toBe("ou_test");
    expect(val?.optionLabel).toBe("A");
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
```

Add these helpers at the top of the new describe block or as module-level helpers:

```ts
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
```

**Step 3: Run tests to verify they fail**

```bash
bun run test --reporter=verbose 2>&1 | grep -A3 "renderFeishuMessageForSelectionCard"
```

Expected: FAIL — `renderFeishuMessageForSelectionCard is not a function` (or import error).

**Step 4: Commit failing tests + types**

```bash
git add packages/feishu-bridge/src/__tests__/message-renderer.spec.ts \
        packages/feishu-bridge/src/services/outbound/message-renderer.ts
git commit -m "test(renderer): add failing tests for renderFeishuMessageForSelectionCard"
```

---

## Task 2: Implement `renderFeishuMessageForSelectionCard`

**Files:**
- Modify: `packages/feishu-bridge/src/services/outbound/message-renderer.ts`

**Step 1: Add the render function**

Add this function before the final `renderFeishuMessageForSessionCard` export:

```ts
const renderSelectionCardContent = (message: SessionSelectionCardMessage, currentSelections?: Set<string>): string => {
  const callbackBase = {
    sessionId: message.sessionId,
    openId: message.openId,
    ...(message.taskId && { taskId: message.taskId }),
  };

  const isMulti = message.kind === "multi_selection";

  // Build option elements: markdown label line + div description + button
  const optionElements = message.options.flatMap((opt) => {
    const isSelected = currentSelections?.has(opt.label) ?? false;
    const recommendedSuffix = opt.recommended ? " （推荐⭐）" : "";
    return [
      {
        tag: "markdown",
        content: `- **${opt.label}**${recommendedSuffix}：${opt.name}`,
        text_align: "left",
        text_size: "normal_v2",
      },
      {
        tag: "div",
        text: {
          tag: "plain_text",
          content: opt.description,
          text_size: "notation",
          text_color: "grey",
        },
        icon: { tag: "standard_icon", token: "emoji_outlined", color: "light_grey" },
        margin: "0px 0px 0px 20px",
      },
      {
        tag: "button",
        text: { tag: "plain_text", content: opt.name },
        type: isMulti && isSelected ? "primary_filled" : (opt.recommended ? "primary_filled" : "default"),
        width: "fill",
        size: "medium",
        behaviors: [{ type: "callback", value: { action: "select_option", optionLabel: opt.label, ...callbackBase } }],
        margin: "4px 0px 4px 8px",
      },
    ];
  });

  // Confirm button for multi-selection (only shown when there are current selections)
  const confirmButton = (isMulti && currentSelections && currentSelections.size > 0) ? [
    {
      tag: "button",
      text: { tag: "plain_text", content: "确认提交" },
      type: "primary",
      width: "fill",
      behaviors: [{ type: "callback", value: { action: "confirm_selection", ...callbackBase } }],
      margin: "8px 0px 4px 8px",
    },
  ] : (isMulti ? [
    {
      tag: "button",
      text: { tag: "plain_text", content: "确认提交" },
      type: "primary",
      width: "fill",
      behaviors: [{ type: "callback", value: { action: "confirm_selection", ...callbackBase } }],
      margin: "8px 0px 4px 8px",
    },
  ] : []);

  return JSON.stringify({
    schema: "2.0",
    config: { update_multi: true },
    header: {
      template: "blue",
      title: { tag: "plain_text", content: `Session ${message.sessionId}` },
      padding: "12px 8px 12px 8px",
    },
    body: {
      direction: "vertical",
      elements: [
        {
          tag: "column_set",
          flex_mode: "stretch",
          horizontal_spacing: "12px",
          horizontal_align: "left",
          columns: [
            {
              tag: "column",
              width: "weighted",
              weight: 1,
              vertical_spacing: "8px",
              elements: [
                {
                  tag: "markdown",
                  content: `**<font color='blue'>🎯${message.title}</font>**`,
                  text_align: "left",
                  text_size: "normal_v2",
                },
                {
                  tag: "div",
                  text: {
                    tag: "plain_text",
                    content: message.prompt,
                    text_size: "notation",
                    text_color: "grey",
                  },
                  icon: { tag: "standard_icon", token: "emoji_outlined", color: "light_grey" },
                },
                {
                  tag: "column_set",
                  flex_mode: "stretch",
                  horizontal_spacing: "8px",
                  columns: [
                    { tag: "column", width: "auto", elements: [] },
                    {
                      tag: "column",
                      width: "auto",
                      vertical_spacing: "8px",
                      elements: [
                        ...optionElements,
                        ...confirmButton,
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "form",
          elements: [
            {
              tag: "input",
              placeholder: { tag: "plain_text", content: "输入自定义方案..." },
              default_value: "",
              width: "fill",
              name: "custom_answer",
            },
            {
              tag: "column_set",
              horizontal_spacing: "8px",
              columns: [
                {
                  tag: "column",
                  width: "auto",
                  elements: [
                    {
                      tag: "button",
                      text: { tag: "plain_text", content: "自定义方案" },
                      type: "default",
                      width: "fill",
                      behaviors: [{ type: "callback", value: { action: "submit_custom", ...callbackBase } }],
                      form_action_type: "submit",
                      name: "submit_custom",
                      margin: "4px 0px 4px 0px",
                    },
                  ],
                },
              ],
              margin: "8px 0px 0px 0px",
            },
          ],
          direction: "vertical",
          name: "custom_form",
          padding: "12px 12px 12px 0px",
          margin: "0px 0px 0px 12px",
        },
      ],
    },
  });
};

export const renderFeishuMessageForSelectionCard = (
  message: SessionSelectionCardMessage,
  currentSelections?: Set<string>
): SessionRenderedFeishuMessage => {
  const previewText = `Session ${message.sessionId} selection required.`;
  return {
    previewText,
    request: {
      receiveIdType: "open_id",
      receiveId: message.openId,
      msgType: "interactive",
      content: renderSelectionCardContent(message, currentSelections),
    },
  };
};
```

**Step 2: Run tests**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|renderFeishuMessageForSelectionCard)"
```

Expected: all `renderFeishuMessageForSelectionCard` tests PASS.

**Step 3: Commit**

```bash
git add packages/feishu-bridge/src/services/outbound/message-renderer.ts
git commit -m "feat(renderer): implement renderFeishuMessageForSelectionCard"
```

---

## Task 3: Failing tests + implementation for `renderSelectionCardAckResponse`

**Files:**
- Modify: `packages/feishu-bridge/src/__tests__/message-renderer.spec.ts`
- Modify: `packages/feishu-bridge/src/services/outbound/message-renderer.ts`

**Step 1: Write failing tests**

Add a new describe block in `message-renderer.spec.ts`:

```ts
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
```

**Step 2: Run to verify failure**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(renderSelectionCardAckResponse)"
```

Expected: FAIL — `renderSelectionCardAckResponse is not a function`.

**Step 3: Implement `renderSelectionCardAckResponse`**

Add to `message-renderer.ts`:

```ts
export const renderSelectionCardAckResponse = (
  message: SessionSelectionCardMessage,
  selectedLabels: string[],
  customText?: string
): CardActionAckResponse => {
  const selectedSet = new Set(selectedLabels);

  let tagsMarkdown: string;
  if (customText) {
    const truncated = customText.length > 20 ? `${customText.slice(0, 20)}…` : customText;
    tagsMarkdown = `<text_tag color='blue'>自定义：${truncated}</text_tag>`;
    // Show all options as neutral
    message.options.forEach((opt) => {
      tagsMarkdown += `  <text_tag color='neutral'>${opt.name}</text_tag>`;
    });
  } else {
    tagsMarkdown = message.options
      .map((opt) => {
        const color = selectedSet.has(opt.label) ? "blue" : "neutral";
        return `<text_tag color='${color}'>${opt.name}</text_tag>`;
      })
      .join("  ");
  }

  const toastContent = "已提交选择";

  return {
    toast: { type: "success", content: toastContent, i18n: { zh_cn: toastContent } },
    card: {
      type: "raw",
      data: {
        schema: "2.0",
        config: { update_multi: true },
        header: {
          template: "green",
          icon: { tag: "standard_icon", token: "check-colorful" },
          title: { tag: "plain_text", content: `Session ${message.sessionId}` },
        },
        body: {
          direction: "vertical",
          padding: "12px 12px 12px 12px",
          elements: [
            {
              tag: "markdown",
              content: `**<font color='blue'>🎯${message.title}</font>**`,
              text_align: "left",
              text_size: "normal_v2",
            },
            { tag: "markdown", content: tagsMarkdown },
          ],
        },
      },
    },
  };
};
```

**Step 4: Run tests**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|renderSelectionCardAckResponse)"
```

Expected: all `renderSelectionCardAckResponse` tests PASS.

**Step 5: Commit**

```bash
git add packages/feishu-bridge/src/__tests__/message-renderer.spec.ts \
        packages/feishu-bridge/src/services/outbound/message-renderer.ts
git commit -m "feat(renderer): implement renderSelectionCardAckResponse"
```

---

## Task 4: Failing tests + implementation for `formatSelectionResultAsText` and `formatSelectionResultAsJson`

**Files:**
- Modify: `packages/feishu-bridge/src/__tests__/message-renderer.spec.ts`
- Modify: `packages/feishu-bridge/src/services/outbound/message-renderer.ts`

**Step 1: Write failing tests**

```ts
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
```

**Step 2: Run to verify failure**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(formatSelection)"
```

**Step 3: Implement both format functions**

```ts
export const formatSelectionResultAsText = (result: SelectionResult): string => {
  const parts = result.selections.map((s) => `${s.label}（${s.name}）`);
  return `Selection result for session ${result.sessionId}: ${parts.join(",")}\n`;
};

export const formatSelectionResultAsJson = (result: SelectionResult): string => {
  return JSON.stringify(result);
};
```

**Step 4: Run tests**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|formatSelection)"
```

Expected: all PASS.

**Step 5: Commit**

```bash
git add packages/feishu-bridge/src/__tests__/message-renderer.spec.ts \
        packages/feishu-bridge/src/services/outbound/message-renderer.ts
git commit -m "feat(renderer): implement formatSelectionResultAsText and formatSelectionResultAsJson"
```

---

## Task 5: CLI failing tests for selection card argument parsing and validation

**Files:**
- Modify: `packages/feishu-bridge/src/__tests__/cli.spec.ts`

**Step 1: Write failing tests**

Add a new `describe` block after the existing `send-session-card` tests:

```ts
describe("send-session-card selection kinds", () => {
  const setFeishuEnv = () => {
    process.env = {
      BRIDGE_PLUGIN_SHARED_SECRET: "bridge-shared-secret-min-16",
      BRIDGE_SQLITE_PATH: ":memory:",
      BRIDGE_FEISHU_APP_ID: "app-id",
      BRIDGE_FEISHU_APP_SECRET: "app-secret",
      BRIDGE_FEISHU_OPEN_ID: "ou_test",
    };
  };

  it("requires --title for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--option", "A:基础方案:描述",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--title");
    stderrSpy.mockRestore();
  });

  it("requires --prompt for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--option", "A:基础方案:描述",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--prompt");
    stderrSpy.mockRestore();
  });

  it("requires at least one --option for single_selection", async () => {
    setFeishuEnv();
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
    ]);
    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("--option");
    stderrSpy.mockRestore();
  });

  it("single_selection send without --wait fires card and exits 0", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const result = await runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础方案:描述",
    ]);
    expect(result).toBe(0);
  });

  it("single_selection --wait resolves with label+name on option click", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述:recommended",
      "--option", "B:进阶规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ]);

    const envelope = {
      ingressId: "ingress-1",
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action: "select_option", optionLabel: "A", sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    };

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(envelope); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    expect(stdout).toContain("s1");
    expect(stdout).toContain("A");
    expect(stdout).toContain("基础规划方案");

    stdoutSpy.mockRestore();
  });

  it("single_selection --wait --output json emits JSON to stdout", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
      "--output", "json",
    ]);

    const envelope = {
      ingressId: "ingress-json",
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action: "select_option", optionLabel: "A", sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    };

    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(envelope); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    const json = JSON.parse(stdout);
    expect(json.sessionId).toBe("s1");
    expect(json.selections[0].label).toBe("A");
    expect(json.selections[0].name).toBe("基础规划方案");

    stdoutSpy.mockRestore();
  });

  it("multi_selection --wait resolves with comma-separated labels after confirm", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const cliPromise = runCli([
      "send-session-card", "--kind", "multi_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础规划方案:描述",
      "--option", "B:进阶规划方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ]);

    const makeEnvelope = (action: string, optionLabel?: string) => ({
      ingressId: `ingress-${action}-${optionLabel ?? ""}`,
      receivedAt: new Date().toISOString(),
      signature: "sig",
      payload: {
        header: { event_type: "card.action.trigger" },
        event: {
          action: { value: { action, ...(optionLabel && { optionLabel }), sessionId: "s1", openId: "ou_test" } },
        },
      },
      ack: () => {},
    });

    // Wait for runtime to start, then send: select A, select B, then confirm
    for (let i = 0; i < 20; i++) {
      try { await runtime.emit(makeEnvelope("select_option", "A")); break; } catch { await new Promise((r) => setTimeout(r, 1)); }
    }
    await runtime.emit(makeEnvelope("select_option", "B"));
    await runtime.emit(makeEnvelope("confirm_selection"));

    const result = await cliPromise;
    const stdout = collectWrites(stdoutSpy.mock.calls);
    expect(result).toBe(0);
    expect(stdout).toContain("A");
    expect(stdout).toContain("B");
    expect(stdout).toContain("基础规划方案");
    expect(stdout).toContain("进阶规划方案");

    stdoutSpy.mockRestore();
  });

  it("selection --wait exits 1 on timeout", async () => {
    setFeishuEnv();
    vi.spyOn(await import("../db/repositories.js"), "createSqliteBridgeRepositories")
      .mockReturnValue({ upsertTestSession: vi.fn(), getTestSession: vi.fn(() => null) } as never);
    vi.spyOn(await import("../feishu/http-transport.js"), "createFeishuHttpTransport")
      .mockReturnValue({ sendSingleUserMessage: vi.fn(async () => ({ ok: true as const, response: { messageId: "m1" } })) });
    vi.spyOn(await import("../services/outbound/message-renderer.js"), "renderFeishuMessageForSelectionCard")
      .mockReturnValue({
        previewText: "preview",
        request: { receiveIdType: "open_id", receiveId: "ou_test", msgType: "interactive", content: "{}" },
      });

    const runtime = new InMemoryLongConnectionRuntime();
    vi.spyOn(await import("../runtime/long-connection/feishu-runtime.js"), "createFeishuLongConnectionRuntime")
      .mockReturnValue(runtime);

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const result = await runSendSessionCard([
      "--kind", "single_selection",
      "--session-id", "s1",
      "--title", "选择方案",
      "--prompt", "请选择",
      "--option", "A:基础方案:描述",
      "--open-id", "ou_test",
      "--wait",
    ], { waitTimeoutMs: 50 });

    const stderr = collectWrites(stderrSpy.mock.calls);
    expect(result).toBe(1);
    expect(stderr).toContain("Timed out");
    stderrSpy.mockRestore();
  });
});
```

**Step 2: Run to verify all fail**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(send-session-card selection)"
```

Expected: all FAIL.

**Step 3: Commit failing tests**

```bash
git add packages/feishu-bridge/src/__tests__/cli.spec.ts
git commit -m "test(cli): add failing tests for selection card CLI wiring"
```

---

## Task 6: Implement selection card CLI wiring in `opencode-bridge.ts`

**Files:**
- Modify: `packages/feishu-bridge/src/cli/opencode-bridge.ts`

**Step 1: Extend `VALID_SESSION_CARD_KINDS`**

Change:
```ts
const VALID_SESSION_CARD_KINDS = ["authorization"] as const;
```
To:
```ts
const VALID_SESSION_CARD_KINDS = ["authorization", "single_selection", "multi_selection"] as const;
```

**Step 2: Update `usageText` to document new kinds and new flags**

In the `usageText` string, update the `send-session-card` line and add new flags:

```
  send-session-card               Send a session-scoped card (--kind authorization|single_selection|multi_selection)
```

Add to the Options section:
```
  --title              Card title (selection cards only)
  --prompt             Card prompt text (selection cards only)
  --option             Option in format label:name:description[:recommended] (repeatable, selection cards only)
  --output             Output format: json (selection cards with --wait only)
```

**Step 3: Add `parseMultiArg` helper**

After the existing `parseArgs` function, add:

```ts
const parseMultiArg = (argv: string[], flag: string): string[] => {
  const key = flag.replace(/^--/, "");
  const results: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${key}` && i + 1 < argv.length && !argv[i + 1]?.startsWith("--")) {
      results.push(argv[i + 1] as string);
      i++;
    }
  }

  return results;
};
```

**Step 4: Add `parseSelectionOption` helper**

```ts
type ParsedSelectionOption = {
  label: string;
  name: string;
  description: string;
  recommended: boolean;
};

const parseSelectionOption = (raw: string): ParsedSelectionOption | null => {
  const parts = raw.split(":");
  if (parts.length < 3) return null;
  const [label, name, description, recommended] = parts;
  if (!label || !name || !description) return null;
  return {
    label,
    name,
    description,
    recommended: Boolean(recommended),
  };
};
```

**Step 5: Add `runSelectionCard` function**

Add this new function before `runSendSessionCard`:

```ts
const runSelectionCard = async (
  argv: string[],
  kind: "single_selection" | "multi_selection",
  options: BuildSendCommandDepsOptions = {}
): Promise<number> => {
  const args = parseArgs(argv);
  const rawOptions = parseMultiArg(argv, "--option");

  const sessionId = requireArg(args, "--session-id");
  if (!sessionId) return 1;

  const title = requireArg(args, "--title");
  if (!title) return 1;

  const prompt = requireArg(args, "--prompt");
  if (!prompt) return 1;

  if (rawOptions.length === 0) {
    process.stderr.write("Missing required argument: --option (at least one required)\n");
    return 1;
  }

  const parsedOptions = rawOptions.map(parseSelectionOption);
  if (parsedOptions.some((o) => o === null)) {
    process.stderr.write("Invalid --option format. Expected: label:name:description[:recommended]\n");
    return 1;
  }

  const selectionOptions = parsedOptions as ParsedSelectionOption[];
  const shouldWait = "wait" in args;
  const outputFormat = args["output"] ?? "text";

  const config = loadValidatedConfigForSendCommand();
  if (!config) return 1;

  const openId = resolveTargetOpenId(args, config);
  if (!openId) return 1;

  const taskId = args["task-id"];

  const { renderFeishuMessageForSelectionCard, renderSelectionCardAckResponse,
          formatSelectionResultAsText, formatSelectionResultAsJson } =
    await import("../services/outbound/message-renderer.js");

  const deps = await buildSendCommandDeps(config, options);

  try {
    const existingSession = deps.repositories.getTestSession(sessionId);
    const nowIso = new Date().toISOString();
    const nextSession = buildSessionRecord({
      existing: existingSession,
      sessionId,
      openId,
      taskId,
      state: "awaiting_authorization",
      nowIso,
    });
    deps.repositories.upsertTestSession(nextSession);

    const cardMessage = {
      kind,
      sessionId,
      openId,
      taskId: nextSession.taskId,
      title,
      prompt,
      options: selectionOptions,
    };

    if (!shouldWait) {
      const rendered = renderFeishuMessageForSelectionCard(cardMessage);
      const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
      if (!sendResult.ok) {
        process.stderr.write(`Failed to send selection card: ${sendResult.failure.message}\n`);
        return 1;
      }
      persistSentMessageId({ repositories: deps.repositories, session: nextSession, messageId: sendResult.response.messageId });
      process.stdout.write(`Session ${sessionId} selection card sent.\n`);
      return 0;
    }

    // --wait mode
    const waitTimeoutMs = options.waitTimeoutMs ?? DEFAULT_WAIT_FOR_AUTH_TIMEOUT_MS;
    const runtime = options.createRuntime?.(deps.feishuConfig) ?? await createDefaultRuntime(deps.feishuConfig);
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let resolveResult: ((result: { labels: string[]; customText?: string } | "timeout") => void) | null = null;
    const selectedLabels = new Set<string>();

    const resultPromise = new Promise<{ labels: string[]; customText?: string } | "timeout">((resolve) => {
      resolveResult = resolve;
      timeoutHandle = setTimeout(() => resolve("timeout"), waitTimeoutMs);
    });

    attachLongConnectionReceiver(runtime, async (envelope) => {
      const payload = envelope.payload as Record<string, unknown> | null | undefined;
      const header = payload?.header as Record<string, unknown> | null | undefined;
      const event = payload?.event as Record<string, unknown> | null | undefined;
      const action = event?.action as Record<string, unknown> | null | undefined;
      const value = action?.value as Record<string, unknown> | null | undefined;

      if (header?.event_type !== "card.action.trigger") return;
      if (value?.sessionId !== sessionId) return;

      const rawAction = value?.action;

      if (rawAction === "select_option") {
        const optionLabel = value?.optionLabel as string | undefined;
        if (!optionLabel) return;

        if (kind === "single_selection") {
          // Single: resolve immediately
          if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
          const foundOption = selectionOptions.find((o) => o.label === optionLabel);
          const cardAck = renderSelectionCardAckResponse(cardMessage, [optionLabel]);
          Promise.resolve().then(() => resolveResult?.({ labels: [optionLabel] }));
          return { data: cardAck };
        } else {
          // Multi: toggle and refresh card
          if (selectedLabels.has(optionLabel)) {
            selectedLabels.delete(optionLabel);
          } else {
            selectedLabels.add(optionLabel);
          }
          // Return updated card (intermediate state)
          const refreshedCard = renderFeishuMessageForSelectionCard(cardMessage, selectedLabels);
          return {
            data: {
              toast: { type: "info", content: `已选: ${[...selectedLabels].join(",")}`, i18n: { zh_cn: `已选: ${[...selectedLabels].join(",")}` } },
              card: { type: "raw" as const, data: JSON.parse(refreshedCard.request.content) },
            },
          };
        }
      }

      if (rawAction === "confirm_selection" && kind === "multi_selection") {
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        const labels = [...selectedLabels];
        const cardAck = renderSelectionCardAckResponse(cardMessage, labels);
        Promise.resolve().then(() => resolveResult?.({ labels }));
        return { data: cardAck };
      }

      if (rawAction === "submit_custom") {
        // Custom text comes from form field in event
        const formValues = event?.form_value as Record<string, unknown> | undefined;
        const customText = (formValues?.custom_answer as string) ?? (value?.custom_answer as string) ?? "";
        if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
        const cardAck = renderSelectionCardAckResponse(cardMessage, [], customText || undefined);
        Promise.resolve().then(() => resolveResult?.({ labels: [], customText: customText || undefined }));
        return { data: cardAck };
      }
    });

    await runtime.start();
    const rendered = renderFeishuMessageForSelectionCard(cardMessage);
    const sendResult = await deps.transport.sendSingleUserMessage(rendered.request);
    if (!sendResult.ok) {
      process.stderr.write(`Failed to send selection card: ${sendResult.failure.message}\n`);
      if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
      await runtime.stop();
      return 1;
    }
    persistSentMessageId({ repositories: deps.repositories, session: nextSession, messageId: sendResult.response.messageId });

    const selectionResult = await resultPromise;
    if (timeoutHandle) { clearTimeout(timeoutHandle); timeoutHandle = null; }
    await runtime.stop();

    if (selectionResult === "timeout") {
      process.stderr.write(`Timed out waiting for selection for session ${sessionId}\n`);
      return 1;
    }

    // Build full SelectionResult with names
    const resolvedSelections = selectionResult.customText
      ? [{ label: "custom", name: "custom", description: selectionResult.customText }]
      : selectionResult.labels.map((lbl) => {
          const opt = selectionOptions.find((o) => o.label === lbl);
          return { label: lbl, name: opt?.name ?? lbl, description: opt?.description ?? "" };
        });

    const fullResult = { sessionId, selections: resolvedSelections };

    if (outputFormat === "json") {
      process.stdout.write(formatSelectionResultAsJson(fullResult) + "\n");
    } else {
      process.stdout.write(formatSelectionResultAsText(fullResult));
    }

    return 0;
  } finally {
    deps.storage.close();
  }
};
```

**Step 6: Integrate into `runSendSessionCard`**

In `runSendSessionCard`, after the `VALID_SESSION_CARD_KINDS` check, add branches for the new kinds before the existing `authorization` logic:

```ts
// After kind validation...
if (kind === "single_selection" || kind === "multi_selection") {
  return runSelectionCard(argv, kind, options);
}
```

The easiest place is right after the `VALID_SESSION_CARD_KINDS` check and config/openId resolution. Since `runSelectionCard` handles its own argument parsing, pass `argv` directly (the same `argv` that was passed to `runSendSessionCard`).

> **Note:** `runSendSessionCard` receives `argv` as its first parameter. Pass that same `argv` to `runSelectionCard`. The `options` parameter (deps injection) passes through unchanged.

**Step 7: Run all tests**

```bash
bun run test 2>&1 | tail -20
```

Expected: all tests pass.

**Step 8: Run typecheck**

```bash
bun run typecheck
```

Expected: no errors.

**Step 9: Commit**

```bash
git add packages/feishu-bridge/src/cli/opencode-bridge.ts
git commit -m "feat(cli): implement selection card (single_selection, multi_selection) for send-session-card"
```

---

## Task 7: Update usageText and help test

**Files:**
- Modify: `packages/feishu-bridge/src/cli/opencode-bridge.ts`
- Modify: `packages/feishu-bridge/src/__tests__/cli.spec.ts`

**Step 1: Verify help text covers new kinds**

The `usageText` should already be updated from Task 6. Check:

```bash
bun run opencode-bridge -- --help 2>&1 | grep -E "(single_selection|multi_selection|--title|--option)"
```

If missing, add to `usageText` in `opencode-bridge.ts`.

**Step 2: Add help text assertion to existing test**

In the test `"prints help with session testing subcommands"`, add:

```ts
expect(stdout).toContain("single_selection");
expect(stdout).toContain("multi_selection");
```

**Step 3: Run tests**

```bash
bun run test --reporter=verbose 2>&1 | grep -E "(PASS|FAIL|prints help)"
```

**Step 4: Commit**

```bash
git add packages/feishu-bridge/src/__tests__/cli.spec.ts \
        packages/feishu-bridge/src/cli/opencode-bridge.ts
git commit -m "docs(cli): add single_selection and multi_selection to usage text and help test"
```

---

## Task 8: Update feature docs and README

**Files:**
- Modify: `docs/features/bridge-cli.md` (or create if not exists)
- Modify: `README.md`

**Step 1: Update README**

In the section describing `send-session-card`, add:

```
- `--kind single_selection` / `--kind multi_selection`: Send a selection card with named options
  - `--title`: Card header title
  - `--prompt`: Sub-title prompt text
  - `--option label:name:description[:recommended]`: Repeatable; at least one required
  - `--output json`: Emit JSON result to stdout (with --wait)
  - `--wait`: Block until user submits selection (30s timeout)
  - Output format: `Selection result for session <id>: A（基础规划方案）,...`
  - JSON output: `{ "sessionId": "...", "selections": [{ "label": "A", "name": "...", "description": "..." }] }`
```

**Step 2: Check docs:check passes**

```bash
bun run docs:check
```

**Step 3: Commit**

```bash
git add README.md docs/
git commit -m "docs(bridge-cli): document selection card kinds, --title, --prompt, --option, --output flags"
```

---

## Final verification

```bash
bun run test && bun run typecheck && bun run build:bridge
```

All must exit 0.

---

**Plan complete and saved to `docs/plans/2026-03-25-selection-card-design.md`.**

Two execution options:

**1. Subagent-Driven (this session)** — I dispatch a fresh subagent per task, review between tasks

**2. Parallel Session (separate)** — Open a new session pointing at this plan with `executing-plans` skill

**Which approach?**
