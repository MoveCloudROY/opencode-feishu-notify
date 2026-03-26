import { FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME } from "../tools/await-human-reply.js";
import { resolveRuntimeConfig } from "./config.js";
import { sendRegisterPlugin } from "./register-plugin.js";
import { createWaitTool } from "./wait-tool.js";

type PluginInput = {
  config: Record<string, string>;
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
