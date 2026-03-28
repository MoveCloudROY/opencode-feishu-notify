import { z } from "zod";

import type { V1DomainEvent } from "@feishu-opencode/shared";

import { createEventAdapter } from "../sdk/event-adapter.js";

export const FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME = "feishu.awaitHumanReply" as const;

const AwaitHumanReplyInputSchema = z.object({
  taskId: z.string().min(1),
  openId: z.string().min(1),
  correlationId: z.string().min(1),
  prompt: z.string().min(1),
  observedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  timeoutMs: z.number().int().positive().default(5 * 60 * 1000),
  pollIntervalMs: z.number().int().positive().default(1_000)
});

const AwaitHumanReplyResolvedSchema = z.object({
  sourceEventType: z.union([
    z.literal("im.message.receive_v1"),
    z.literal("card.action.trigger")
  ]),
  dedupeKey: z.string().min(1),
  openId: z.string().min(1),
  taskId: z.string().min(1),
  correlationId: z.string().min(1),
  receivedAt: z.string().datetime(),
  messageId: z.string().min(1).optional(),
  actionTag: z.string().min(1).optional(),
  replyText: z.string().min(1).optional(),
  body: z.record(z.string(), z.unknown()).default({})
});

export type AwaitHumanReplyInput = z.infer<typeof AwaitHumanReplyInputSchema>;
export type AwaitHumanReplyResolved = z.infer<typeof AwaitHumanReplyResolvedSchema>;

export type AwaitHumanReplyPollResult =
  | {
      status: "pending";
    }
  | {
      status: "success";
      reply: AwaitHumanReplyResolved;
    }
  | {
      status: "expired";
      reason: "binding_expired" | "binding_not_active";
    }
  | {
      status: "rejected";
      reason:
        | "duplicate_reply"
        | "stale_no_active_binding"
        | "stale_binding_expired"
        | "stale_correlation_mismatch"
        | "ambiguous_multiple_active_bindings"
        | "ambiguous_anchor_mapping";
      continueWaiting: boolean;
    };

export type AwaitHumanReplyBridgeClient = {
  upsertAwaitingBinding: (input: {
    correlationId: string;
    taskId: string;
    openId: string;
    createdAt: string;
    expiresAt: string;
  }) => Promise<void>;
  publishAwaitingHumanReplyEvent: (event: V1DomainEvent) => Promise<void>;
  pollReply: (input: {
    openId: string;
    correlationId: string;
    nowIso: string;
  }) => Promise<AwaitHumanReplyPollResult>;
};

export type AwaitHumanReplyDependencies = {
  bridgeClient: AwaitHumanReplyBridgeClient;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

const min = (a: number, b: number): number => (a < b ? a : b);

export class AwaitHumanReplyTimeoutError extends Error {
  public constructor(message = "Timed out while waiting for a human reply") {
    super(message);
    this.name = "AwaitHumanReplyTimeoutError";
  }
}

export class AwaitHumanReplyExpiredError extends Error {
  public constructor(message = "Awaiting-human-reply binding expired") {
    super(message);
    this.name = "AwaitHumanReplyExpiredError";
  }
}

export class AwaitHumanReplyRejectedError extends Error {
  public constructor(public readonly reason: RejectedPoll["reason"]) {
    super(`Human reply rejected: ${reason}`);
    this.name = "AwaitHumanReplyRejectedError";
  }
}

type RejectedPoll = Extract<AwaitHumanReplyPollResult, { status: "rejected" }>;

export const createAwaitHumanReplyTool = (deps: AwaitHumanReplyDependencies) => {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;
  const eventAdapter = createEventAdapter();

  return {
    name: FEISHU_AWAIT_HUMAN_REPLY_TOOL_NAME,

    async execute(inputRaw: AwaitHumanReplyInput): Promise<AwaitHumanReplyResolved> {
      const input = AwaitHumanReplyInputSchema.parse(inputRaw);

      await deps.bridgeClient.upsertAwaitingBinding({
        correlationId: input.correlationId,
        taskId: input.taskId,
        openId: input.openId,
        createdAt: input.observedAt,
        expiresAt: input.expiresAt
      });

      const awaitingEvent = eventAdapter.fromAwaitingHumanReplyBoundary({
        taskId: input.taskId,
        openId: input.openId,
        correlationId: input.correlationId,
        observedAt: input.observedAt,
        payload: {
          prompt: input.prompt
        }
      });

      await deps.bridgeClient.publishAwaitingHumanReplyEvent(awaitingEvent);

      const startedAtMs = now().getTime();
      const timeoutAtMs = startedAtMs + input.timeoutMs;

      while (true) {
        const nowDate = now();
        const remainingMs = timeoutAtMs - nowDate.getTime();
        if (remainingMs <= 0) {
          throw new AwaitHumanReplyTimeoutError();
        }

        const polled = await deps.bridgeClient.pollReply({
          openId: input.openId,
          correlationId: input.correlationId,
          nowIso: nowDate.toISOString()
        });

        if (polled.status === "success") {
          return AwaitHumanReplyResolvedSchema.parse(polled.reply);
        }

        if (polled.status === "expired") {
          throw new AwaitHumanReplyExpiredError(`Awaiting-human-reply expired: ${polled.reason}`);
        }

        if (polled.status === "rejected") {
          if (!polled.continueWaiting) {
            throw new AwaitHumanReplyRejectedError(polled.reason);
          }
        }

        await sleep(min(input.pollIntervalMs, remainingMs));
      }
    }
  };
};

export const isRetryableAwaitHumanReplyRejection = (
  rejected: RejectedPoll
): boolean => {
  return rejected.continueWaiting;
};
