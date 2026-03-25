# Selection Card Feature Design

**Date**: 2026-03-25  
**Status**: Approved  
**Scope**: `packages/feishu-bridge`

---

## Overview

Add a new Feishu card type — the "selection card" — that lets a CLI caller present a list of named options to a Feishu user, wait for their choice, and receive back the full structured result (label + name). Two variants are supported: single-selection and multi-selection.

---

## 1. CLI Interface

### New `--kind` values

`send-session-card` gains two new kinds alongside the existing `authorization`:

```
--kind single_selection   # user must pick exactly one option (or custom)
--kind multi_selection    # user may pick multiple options, then confirm
```

### Required arguments (selection kinds)

| Flag | Description |
|---|---|
| `--title` | Card header title text |
| `--prompt` | Sub-header description shown below title |
| `--option` | Repeatable; format: `<label>:<name>:<description>[:<recommended>]` |

`<recommended>` — any non-empty 4th field marks the option as recommended (⭐ suffix rendered).

### Optional arguments

| Flag | Description |
|---|---|
| `--output json` | Emit structured JSON to stdout instead of plain text |
| `--wait` | Block until user submits a selection (default: fire-and-forget) |

### Example invocation

```bash
bun run opencode-bridge -- send-session-card \
  --kind single_selection \
  --session-id my-session \
  --title "规划方案选择" \
  --prompt "请选择合适的规划方案" \
  --option "A:基础规划方案:适合入门级项目:recommended" \
  --option "B:进阶规划方案:适合中等复杂度项目" \
  --option "C:高级规划方案:适合大型复杂项目" \
  --open-id ou_xxx \
  --wait \
  --output json
```

---

## 2. Output Formats

### Plain text (default)

Single/multi selection:
```
Selection result for session <id>: A（基础规划方案）,C（高级规划方案）
```

Custom input:
```
Selection result for session <id>: custom（用户输入的内容）
```

### JSON (`--output json`)

```json
{
  "sessionId": "my-session",
  "selections": [
    { "label": "A", "name": "基础规划方案", "description": "适合入门级项目" }
  ]
}
```

Custom input:
```json
{
  "sessionId": "my-session",
  "selections": [
    { "label": "custom", "name": "custom", "description": "<user input text>" }
  ]
}
```

---

## 3. Card Structure

The card uses Feishu card schema 2.0 (`config.update_multi: true`).

### Initial card (send)

```
Header: blue, title = --title value

Body:
  column_set
    column
      markdown: **<font color='blue'>🎯{title}</font>**
      div (icon + prompt text, grey)
      column_set (inner)
        [for each option]
          markdown: - **{label}** （推荐⭐）: {name}
          div: {description} (grey, indented)
          button: "{name}" → callback { action: "select_option", optionLabel: "{label}", sessionId, openId }
            type: "primary_filled" if recommended, else "default"
      markdown: - **自定义**
  form
    input (name: "custom_answer", placeholder: "输入自定义...")
    column_set
      button: "自定义方案" → callback { action: "submit_custom", sessionId, openId }
        form_action_type: "submit"
```

For **multi-selection**, after each `select_option` click the card refreshes (via ACK) showing the current selection state:
- Selected options: button `type: "primary_filled"`
- Unselected options: button `type: "default"`
- A "确认提交" confirm button appears at the bottom once ≥1 option selected

### ACK card (post-submission)

All option buttons replaced with `text_tag` capsules:
- Selected option: `color='blue'`
- Unselected option: `color='neutral'`
- Custom input: shown as `color='blue'` text tag with truncated user text

Header changes to green (selection made) or neutral.

---

## 4. Inbound Callback Handling

Callback values sent from card buttons:

```ts
// Option button
{ action: "select_option", optionLabel: string, sessionId: string, openId: string }

// Multi-selection confirm
{ action: "confirm_selection", sessionId: string, openId: string }

// Custom submit (form)
{ action: "submit_custom", sessionId: string, openId: string }
// custom text arrives via form field "custom_answer" in the event payload
```

### Single-selection flow

1. User clicks option → `select_option` received → resolve immediately → send ACK with final card
2. User clicks custom submit → `submit_custom` received → resolve with custom text → send ACK

### Multi-selection flow

1. User clicks option → `select_option` received → toggle option in `Set<string>` → ACK with refreshed card (show current selection state + confirm button)
2. User clicks "确认提交" → `confirm_selection` received → resolve with all selected labels → send ACK with final card
3. User submits custom → `submit_custom` received → resolve with custom text → send ACK

Race condition fix (same as authorization): defer `resolve()` to microtask so ACK frame is sent before `runtime.stop()`.

---

## 5. Type Definitions (message-renderer.ts)

```ts
export type SelectionOption = {
  label: string;       // short identifier: "A", "B", "C"
  name: string;        // display name: "基础规划方案"
  description: string; // detail text: "适合入门级项目"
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

New exported functions:
- `renderFeishuMessageForSelectionCard(message: SessionSelectionCardMessage): SessionRenderedFeishuMessage`
- `renderSelectionCardAckResponse(message, selections, currentSelections?): CardActionAckResponse`
  - `currentSelections` used for multi-selection intermediate refresh
- `formatSelectionResultAsText(result: SelectionResult): string`
- `formatSelectionResultAsJson(result: SelectionResult): string`

---

## 6. Architecture Impact

### Files changed

| File | Change |
|---|---|
| `src/services/outbound/message-renderer.ts` | Add `SelectionOption`, `SessionSelectionCardMessage`, `SelectionResult` types; add 4 new render/format functions |
| `src/cli/opencode-bridge.ts` | Extend `VALID_SESSION_CARD_KINDS`; add `--title`, `--prompt`, `--option`, `--output` arg parsing; add `runSelectionCard()` internal handler |
| `src/__tests__/message-renderer.spec.ts` | New test suite for selection card rendering and formatting |
| `src/__tests__/cli.spec.ts` | New tests for selection card CLI wiring and --wait flow |

### No DB changes

Selection state is held in-process (closure variable) for the duration of the `--wait` call. No new tables or migrations.

### Symmetry with authorization card

| Concern | Authorization | Selection |
|---|---|---|
| CLI kind | `authorization` | `single_selection` / `multi_selection` |
| Send renderer | `renderFeishuMessageForSessionCard` | `renderFeishuMessageForSelectionCard` |
| ACK renderer | `renderAuthorizationCardAckResponse` | `renderSelectionCardAckResponse` |
| Inbound action | `accept_once / accept_always / reject` | `select_option / confirm_selection / submit_custom` |
| Output | plain text | plain text + `--output json` |

---

## 7. TDD Plan Summary

Tests are written before implementation, organized into two suites:

**`message-renderer.spec.ts` additions:**
1. `renderFeishuMessageForSelectionCard` — single_selection card structure
2. `renderFeishuMessageForSelectionCard` — multi_selection card structure  
3. `renderFeishuMessageForSelectionCard` — recommended option renders `primary_filled` button
4. `renderSelectionCardAckResponse` — selected options show blue text_tag
5. `renderSelectionCardAckResponse` — intermediate state (multi) shows button state
6. `formatSelectionResultAsText` — single selection format
7. `formatSelectionResultAsText` — multi selection format
8. `formatSelectionResultAsText` — custom selection format
9. `formatSelectionResultAsJson` — JSON output structure

**`cli.spec.ts` additions:**
1. requires `--title` for selection kinds
2. requires `--prompt` for selection kinds
3. requires at least one `--option` for selection kinds
4. `send-session-card --kind single_selection --wait` resolves with label+name on click
5. `send-session-card --kind multi_selection --wait` accumulates selections and resolves on confirm
6. `--output json` emits JSON to stdout
7. custom input resolves with `custom:` prefix in text, `custom` label in JSON
8. timeout behavior for selection card
