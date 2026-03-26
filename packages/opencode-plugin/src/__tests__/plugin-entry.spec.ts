import { describe, expect, it } from "vitest";

import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import * as rootEntry from "../index.js";

type PluginInput = {
  config: Record<string, string>;
};

type Hooks = {
  tool?: Record<string, unknown>;
  event?: unknown;
  config?: unknown;
  "chat.params"?: unknown;
  "tool.execute.before"?: unknown;
  "tool.execute.after"?: unknown;
  "experimental.chat.messages.transform"?: unknown;
  "experimental.chat.system.transform"?: unknown;
};

const createPluginInput = (): PluginInput => ({
  config: {
    bridgeIngressUrl: "https://bridge.local/plugin-ingress",
    bridgeSharedSecret: "test-shared-secret"
  }
});

describe("plugin entry runtime contract", () => {
  it("exports one named plugin function from root entry", () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin;
    expect(plugin).toBeTypeOf("function");
  });

  it("returns only tool hook and registers exactly feishu.awaitHumanReply", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (input: PluginInput) => Promise<Hooks>;
    const hooks = await plugin(createPluginInput());

    expect(Object.keys(hooks)).toEqual(["tool"]);
    expect(hooks.tool).toBeTypeOf("object");
    expect(Object.keys(hooks.tool ?? {})).toEqual([FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME]);
  });

  it("does not expose forbidden v1 hooks", async () => {
    const plugin = (rootEntry as Record<string, unknown>).plugin as (input: PluginInput) => Promise<Hooks>;
    const hooks = await plugin(createPluginInput());

    expect(hooks.event).toBeUndefined();
    expect(hooks.config).toBeUndefined();
    expect(hooks["chat.params"]).toBeUndefined();
    expect(hooks["tool.execute.before"]).toBeUndefined();
    expect(hooks["tool.execute.after"]).toBeUndefined();
    expect(hooks["experimental.chat.messages.transform"]).toBeUndefined();
    expect(hooks["experimental.chat.system.transform"]).toBeUndefined();
  });
});
