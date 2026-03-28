# Plugin Registration Ping Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** When the opencode feishu plugin loads, it sends a signed `register_plugin` ping to bridge so that bridge immediately logs a `plugin_connected` event — giving operators visible confirmation that the plugin is alive.

**Architecture:** Add a new `register_plugin` operation to the plugin-ingress discriminated union. Plugin's `plugin()` function sends this ping on startup using the same HMAC-signed transport already used by `upsert_binding`. Bridge handler logs `plugin_connected` at `info` level and returns 202. Failure is non-fatal (logged as warn, swallowed).

**Tech Stack:** TypeScript, Zod, pino (BridgeLogger), existing HMAC signing (`computeBridgeIngressSignature` / `verifyPluginIngressSignature`), Vitest.

---

### Task 1: Extend bridge schema — add `register_plugin` operation

**Files:**
- Modify: `packages/feishu-bridge/src/server/plugin-ingress/schema.ts`

**Step 1: Write the failing test**

Open `packages/feishu-bridge/src/__tests__/plugin-ingress-auth.spec.ts` and add a new `describe` block at the bottom:

```typescript
describe("register_plugin operation", () => {
  const baseConfig = {
    BRIDGE_PLUGIN_SHARED_SECRET: "shared-secret-shared-secret",
    BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
  } as const;
  const nowMs = Date.parse("2026-03-21T08:00:00.000Z");
  const timestamp = String(Math.floor(nowMs / 1000));

  it("accepts a valid register_plugin request and returns 202", async () => {
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };
    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs });
    const body = JSON.stringify({
      requestId: "req-ping-1",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: { operation: "register_plugin" }
    });
    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);
    const response = await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );
    expect(response.status).toBe(202);
  });

  it("logs plugin_connected info for register_plugin", async () => {
    const { logger, calls } = makeLogger(); // re-use the helper from the describe block above
    const repositories = {
      upsertBinding: vi.fn(),
      upsertInboundEvent: vi.fn(),
      insertOutboundDelivery: vi.fn()
    };
    const handler = createPluginIngressHandler({ config: baseConfig, repositories, now: () => nowMs, logger });
    const body = JSON.stringify({
      requestId: "req-ping-log",
      sentAt: "2026-03-21T08:00:00.000Z",
      operation: { operation: "register_plugin" }
    });
    const signature = computePluginIngressSignature(baseConfig.BRIDGE_PLUGIN_SHARED_SECRET, timestamp, body);
    await handler(
      new Request("https://example.test/plugin-ingress", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        }
      })
    );
    expect(calls.some((c) => c.level === "info" && c.obj["event"] === "plugin_connected")).toBe(true);
  });
});
```

> Note: `makeLogger()` is defined in the existing `describe("plugin ingress handler logging", ...)` block. Move it to module scope (or duplicate it) so the new describe block can access it.

**Step 2: Run test to verify it fails**

```bash
bun run test packages/feishu-bridge/src/__tests__/plugin-ingress-auth.spec.ts
```

Expected: tests FAIL with "Zod validation failed" or schema parse error.

**Step 3: Add `RegisterPluginOperationSchema` to schema.ts**

In `packages/feishu-bridge/src/server/plugin-ingress/schema.ts`, add after `PollResolvedReplyOperationSchema`:

```typescript
const RegisterPluginOperationSchema = z.object({
  operation: z.literal("register_plugin")
});
```

Then add `RegisterPluginOperationSchema` to the discriminated union inside `PluginIngressPayloadSchema`:

```typescript
export const PluginIngressPayloadSchema = z.object({
  requestId: z.string().min(1),
  sentAt: z.string().datetime(),
  operation: z.discriminatedUnion("operation", [
    InboundIngressOperationSchema,
    BindingIngressOperationSchema,
    OutboundIngressOperationSchema,
    PollResolvedReplyOperationSchema,
    RegisterPluginOperationSchema   // <-- add this
  ])
});
```

**Step 4: Run test to verify schema tests pass (auth part)**

```bash
bun run test packages/feishu-bridge/src/__tests__/plugin-ingress-auth.spec.ts
```

Expected: "accepts a valid register_plugin request and returns 202" PASSES; "logs plugin_connected" still FAILS (handler has no branch yet).

**Step 5: Commit**

```bash
git add packages/feishu-bridge/src/server/plugin-ingress/schema.ts packages/feishu-bridge/src/__tests__/plugin-ingress-auth.spec.ts
git commit -m "feat(bridge): add register_plugin operation to plugin-ingress schema"
```

---

### Task 2: Handle `register_plugin` in bridge ingress handler

**Files:**
- Modify: `packages/feishu-bridge/src/server/plugin-ingress/handler.ts`

**Step 1: Add the handler branch**

In `handler.ts`, inside the `try` block after the `poll_resolved_reply` branch (before the final `return Response.json(..., 202)`), add:

```typescript
if (parsed.operation.operation === "register_plugin") {
  requestLog?.info({ event: "plugin_connected" }, "plugin ingress: plugin registered");
  return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
}
```

**Step 2: Run tests — all plugin-ingress-auth tests should pass**

```bash
bun run test packages/feishu-bridge/src/__tests__/plugin-ingress-auth.spec.ts
```

Expected: ALL tests in this file PASS.

**Step 3: Run full test suite to confirm no regressions**

```bash
bun run test
```

Expected: all 148+ tests pass.

**Step 4: Commit**

```bash
git add packages/feishu-bridge/src/server/plugin-ingress/handler.ts
git commit -m "feat(bridge): handle register_plugin operation and log plugin_connected"
```

---

### Task 3: Add plugin-side registration client helper

**Files:**
- Create: `packages/opencode-feishu-plugin/src/runtime/register-plugin.ts`

This module encapsulates the single HTTP call from plugin → bridge.

**Step 1: Write the failing test**

Create `packages/opencode-feishu-plugin/src/__tests__/register-plugin.spec.ts`:

```typescript
import { describe, expect, it, vi } from "vitest";
import { sendRegisterPlugin } from "../runtime/register-plugin.js";

describe("sendRegisterPlugin", () => {
  it("POSTs a signed register_plugin operation to bridge", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init: { ...init, body: String(init.body) } });
      return new Response(JSON.stringify({ accepted: true }), { status: 202 });
    };

    await sendRegisterPlugin({
      bridgeIngressUrl: "http://bridge.local/plugin-ingress",
      bridgeSharedSecret: "shared-secret-shared-secret",
      fetchImpl: fakeFetch as unknown as typeof fetch
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://bridge.local/plugin-ingress");
    const body = JSON.parse(calls[0].init.body as string) as Record<string, unknown>;
    expect(body.operation).toMatchObject({ operation: "register_plugin" });
    expect(typeof body.requestId).toBe("string");
    expect(typeof body.sentAt).toBe("string");
    // Headers must contain HMAC signature
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-feishu-plugin-signature"]).toMatch(/^sha256=/);
    expect(headers["x-feishu-plugin-timestamp"]).toMatch(/^\d+$/);
  });

  it("resolves without throwing when bridge returns non-202", async () => {
    const fakeFetch = async () => new Response("error", { status: 500 });
    // Should NOT throw — failure is non-fatal
    await expect(
      sendRegisterPlugin({
        bridgeIngressUrl: "http://bridge.local/plugin-ingress",
        bridgeSharedSecret: "shared-secret-shared-secret",
        fetchImpl: fakeFetch as unknown as typeof fetch
      })
    ).resolves.toBeUndefined();
  });

  it("resolves without throwing when fetch throws (network error)", async () => {
    const fakeFetch = async () => { throw new Error("network down"); };
    await expect(
      sendRegisterPlugin({
        bridgeIngressUrl: "http://bridge.local/plugin-ingress",
        bridgeSharedSecret: "shared-secret-shared-secret",
        fetchImpl: fakeFetch as unknown as typeof fetch
      })
    ).resolves.toBeUndefined();
  });
});
```

**Step 2: Run test to verify it fails**

```bash
bun run test packages/opencode-feishu-plugin/src/__tests__/register-plugin.spec.ts
```

Expected: FAIL — `register-plugin.ts` does not exist.

**Step 3: Implement `register-plugin.ts`**

Create `packages/opencode-feishu-plugin/src/runtime/register-plugin.ts`:

```typescript
import { computeBridgeIngressSignature } from "../bridge-publisher.js";

export type RegisterPluginDeps = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

export const sendRegisterPlugin = async (deps: RegisterPluginDeps): Promise<void> => {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());
  const sentAtDate = now();
  const sentAt = sentAtDate.toISOString();
  const unixTimestampSeconds = String(Math.floor(sentAtDate.getTime() / 1000));
  const requestId = `plugin-register-${unixTimestampSeconds}`;

  const body = JSON.stringify({
    requestId,
    sentAt,
    operation: { operation: "register_plugin" }
  });

  const signature = computeBridgeIngressSignature(
    deps.bridgeSharedSecret,
    unixTimestampSeconds,
    body
  );

  try {
    await fetchImpl(deps.bridgeIngressUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-feishu-plugin-timestamp": unixTimestampSeconds,
        "x-feishu-plugin-signature": signature
      },
      body
    });
  } catch {
    // Non-fatal: bridge may not be running yet
  }
};
```

**Step 4: Run test to verify it passes**

```bash
bun run test packages/opencode-feishu-plugin/src/__tests__/register-plugin.spec.ts
```

Expected: ALL 3 tests PASS.

**Step 5: Commit**

```bash
git add packages/opencode-feishu-plugin/src/runtime/register-plugin.ts packages/opencode-feishu-plugin/src/__tests__/register-plugin.spec.ts
git commit -m "feat(plugin): add sendRegisterPlugin helper with non-fatal error handling"
```

---

### Task 4: Call `sendRegisterPlugin` from `plugin()` entry function

**Files:**
- Modify: `packages/opencode-feishu-plugin/src/runtime/plugin.ts`
- Modify: `packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts`

The existing `plugin-entry.spec.ts` test "returns only tool hook and registers exactly feishu.awaitHumanReply" must still pass. We need to verify the test uses a fake/no-op fetch so the real bridge isn't called.

**Step 1: Check the existing plugin-entry spec**

The current test at `packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts` calls `plugin(createPluginInput())` directly. If we add a `fetch` call in `plugin()`, the test will make a real HTTP request to `https://bridge.local/plugin-ingress` (which will fail silently due to our non-fatal design — but it's still a real I/O call in tests, which is bad).

We need to inject a fake fetch. The cleanest approach is to extend `PluginInput` to optionally accept a `_fetchImpl` for testing.

**Step 2: Write the new test**

In `packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts`, add a new test to verify the registration ping is sent during plugin startup:

```typescript
import { vi } from "vitest";

it("sends a register_plugin ping to bridge on startup", async () => {
  const fetchCalls: string[] = [];
  const fakeFetch = async (url: string) => {
    fetchCalls.push(url);
    return new Response(JSON.stringify({ accepted: true }), { status: 202 });
  };

  const plugin = (rootEntry as Record<string, unknown>).plugin as (
    input: PluginInput & { _fetchImpl?: typeof fetch }
  ) => Promise<Hooks>;

  await plugin({
    ...createPluginInput(),
    _fetchImpl: fakeFetch as unknown as typeof fetch
  });

  expect(fetchCalls).toHaveLength(1);
  expect(fetchCalls[0]).toBe("https://bridge.local/plugin-ingress");
});
```

**Step 3: Run test to verify it fails**

```bash
bun run test packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts
```

Expected: new test FAILS — `plugin()` currently sends no HTTP requests.

**Step 4: Update `plugin.ts` to call `sendRegisterPlugin`**

Replace the contents of `packages/opencode-feishu-plugin/src/runtime/plugin.ts` with:

```typescript
import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import { resolveRuntimeConfig } from "./config.js";
import { createWaitTool } from "./wait-tool.js";
import { sendRegisterPlugin } from "./register-plugin.js";

type PluginInput = {
  config: Record<string, string>;
  /** @internal test-only escape hatch to inject a fake fetch */
  _fetchImpl?: typeof fetch;
};

type Hooks = {
  tool?: Record<string, unknown>;
};

export async function plugin(input: PluginInput): Promise<Hooks> {
  const config = resolveRuntimeConfig({
    bridgeIngressUrl: input.config.bridgeIngressUrl,
    bridgeSharedSecret: input.config.bridgeSharedSecret
  });

  // Non-fatal registration ping so bridge can log plugin_connected immediately
  await sendRegisterPlugin({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret,
    fetchImpl: input._fetchImpl
  });

  const waitTool = createWaitTool({
    bridgeIngressUrl: config.bridgeIngressUrl,
    bridgeSharedSecret: config.bridgeSharedSecret
  });

  return {
    tool: {
      [FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME]: waitTool
    }
  };
}
```

**Step 5: Run the plugin-entry tests**

```bash
bun run test packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts
```

Expected: ALL tests PASS (including the existing "returns only tool hook" test, which uses `_fetchImpl` falling back to `undefined` → real fetch → swallowed network error).

> If the test "returns only tool hook" now fails because the real fetch throws, check that `sendRegisterPlugin` properly swallows network errors (Task 3 Step 3 does this). If the test environment has no network, the `try/catch` in `sendRegisterPlugin` absorbs the error.

**Step 6: Run full test suite**

```bash
bun run test
```

Expected: ALL tests pass.

**Step 7: Commit**

```bash
git add packages/opencode-feishu-plugin/src/runtime/plugin.ts packages/opencode-feishu-plugin/src/__tests__/plugin-entry.spec.ts
git commit -m "feat(plugin): send register_plugin ping to bridge on startup"
```

---

### Task 5: Update docs and README

**Files:**
- Modify: `README.md`
- Modify: `docs/features/bridge-cli.md`

**Step 1: Add a note to README.md**

In the "Step 4: Verify" section (or the structured logging section), add a short note:

> **Plugin connection log**: When opencode loads the feishu plugin, it automatically sends a `register_plugin` ping to bridge. With `--print-logs`, you will see a `plugin_connected` info log line immediately on plugin startup — before any tool is called.

**Step 2: Update `docs/features/bridge-cli.md`**

In the structured logging section, add an entry describing the `plugin_connected` event:

| Event | Level | When |
|---|---|---|
| `plugin_connected` | info | Plugin sent a `register_plugin` ping on startup |

**Step 3: Commit**

```bash
git add README.md docs/features/bridge-cli.md
git commit -m "docs: document plugin_connected log event for registration ping"
```

---

### Task 6: Run full test suite and typecheck — final verification

**Step 1: Run all tests**

```bash
bun run test
```

Expected: ALL tests pass (148 or more).

**Step 2: Run typecheck**

```bash
bun run typecheck
```

Expected: zero errors.

**Step 3: Manual smoke-test instructions**

To verify end-to-end with a running bridge:

```bash
# Terminal 1: start bridge with --print-logs
bun run opencode-bridge -- start --print-logs

# Terminal 2: in an opencode project with feishu plugin configured, start opencode
# opencode will call plugin() → sendRegisterPlugin() → bridge receives register_plugin
# Terminal 1 should immediately show:
#   INFO  plugin ingress: plugin registered  { op: "register_plugin", event: "plugin_connected", requestId: "..." }
```

No commit needed for this task — it's verification only.
