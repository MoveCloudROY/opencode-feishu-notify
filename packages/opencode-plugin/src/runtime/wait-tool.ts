import { z } from "zod";

import { createRuntimeWaitContractTool } from "../tools/runtime-wait-contract.js";
import { resolveRuntimeWrapperInputs } from "./config.js";

const WaitToolArgsSchema = z.object({
  openId: z.string().min(1).describe("Feishu open_id of the user to notify"),
  prompt: z.string().min(1).describe("Message prompt to show in Feishu"),
  timeoutMs: z.number().int().positive().default(5 * 60 * 1000).describe("Timeout in ms"),
  pollIntervalMs: z.number().int().positive().default(1_000).describe("Poll interval in ms"),
  correlationId: z.string().optional().describe("Optional correlation ID (auto-generated if omitted)")
});

export type WaitToolArgs = z.infer<typeof WaitToolArgsSchema>;

export type WaitToolDependencies = {
  bridgeIngressUrl: string;
  bridgeSharedSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

type WaitToolContext = {
  sessionID: string;
  metadata: (data: unknown) => void;
};

export const createWaitTool = (deps: WaitToolDependencies) => {
  return {
    description: "Wait for a human to reply in Feishu before continuing",
    args: WaitToolArgsSchema.shape,
    async execute(args: WaitToolArgs, context: WaitToolContext): Promise<string> {
      const now = deps.now ?? (() => new Date());
      const { taskId, observedAt, expiresAt, correlationId } = resolveRuntimeWrapperInputs({
        context,
        timeoutMs: args.timeoutMs,
        nowFn: now,
        correlationId: args.correlationId
      });

      const helperTool = createRuntimeWaitContractTool({
        bridgeIngressUrl: deps.bridgeIngressUrl,
        bridgeSharedSecret: deps.bridgeSharedSecret,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
        sleep: deps.sleep
      });

      const reply = await helperTool.execute({
        taskId,
        openId: args.openId,
        correlationId,
        prompt: args.prompt,
        observedAt,
        expiresAt,
        timeoutMs: args.timeoutMs,
        pollIntervalMs: args.pollIntervalMs
      });

      context.metadata(reply);
      return JSON.stringify(reply);
    }
  };
};
