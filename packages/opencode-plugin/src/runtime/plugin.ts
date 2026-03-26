import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import { resolveRuntimeConfig } from "./config.js";
import { createWaitTool } from "./wait-tool.js";

type PluginInput = {
  config: Record<string, string>;
};

type Hooks = {
  tool?: Record<string, unknown>;
};

export async function plugin(input: PluginInput): Promise<Hooks> {
  const config = resolveRuntimeConfig({
    bridgeIngressUrl: input.config.bridgeIngressUrl,
    bridgeSharedSecret: input.config.bridgeSharedSecret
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
