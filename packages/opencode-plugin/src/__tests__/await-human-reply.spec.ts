import { describe, expect, it, vi } from "vitest";

import {
  AwaitHumanReplyExpiredError,
  AwaitHumanReplyTimeoutError,
  createAwaitHumanReplyTool,
  type AwaitHumanReplyPollResult
} from "../tools/await-human-reply.js";

describe("feishu.awaitHumanReply tool", () => {
  it("creates binding, emits awaiting event, and keeps waiting through retryable rejections", async () => {
    const upsertAwaitingBinding = vi.fn(async () => {});
    const publishAwaitingHumanReplyEvent = vi.fn(async (_event: unknown) => {});

    const pollSequence: AwaitHumanReplyPollResult[] = [
      {
        status: "rejected",
        reason: "ambiguous_anchor_mapping",
        continueWaiting: true
      },
      {
        status: "pending"
      },
      {
        status: "success",
        reply: {
          sourceEventType: "card.action.trigger",
          dedupeKey: "action:ou_123:approve",
          openId: "ou_123",
          taskId: "task-1",
          correlationId: "corr-1",
          receivedAt: "2026-03-21T08:00:03.000Z",
          actionTag: "approve",
          replyText: "Ship it",
          body: { action: "approve" }
        }
      }
    ];

    const pollReply = vi.fn<
      (input: { openId: string; correlationId: string; nowIso: string }) => Promise<AwaitHumanReplyPollResult>
    >(async () => {
      return pollSequence.shift() ?? { status: "pending" };
    });

    let nowMs = Date.parse("2026-03-21T08:00:00.000Z");
    const tool = createAwaitHumanReplyTool({
      bridgeClient: {
        upsertAwaitingBinding,
        publishAwaitingHumanReplyEvent,
        pollReply
      },
      now: () => new Date(nowMs),
      sleep: async (ms) => {
        nowMs += ms;
      }
    });

    const reply = await tool.execute({
      taskId: "task-1",
      openId: "ou_123",
      correlationId: "corr-1",
      prompt: "Approve deploy?",
      observedAt: "2026-03-21T08:00:00.000Z",
      expiresAt: "2026-03-21T08:05:00.000Z",
      timeoutMs: 5_000,
      pollIntervalMs: 1_000
    });

    expect(reply).toMatchObject({
      sourceEventType: "card.action.trigger",
      correlationId: "corr-1",
      taskId: "task-1",
      actionTag: "approve"
    });

    expect(upsertAwaitingBinding).toHaveBeenCalledTimes(1);
    expect(publishAwaitingHumanReplyEvent).toHaveBeenCalledTimes(1);
    expect(publishAwaitingHumanReplyEvent.mock.calls[0]?.[0]).toMatchObject({
      type: "task.awaiting_human_reply",
      taskId: "task-1",
      openId: "ou_123",
      correlationId: "corr-1"
    });
    expect(pollReply).toHaveBeenCalledTimes(3);
  });

  it("throws when bridge marks wait as expired", async () => {
    const tool = createAwaitHumanReplyTool({
      bridgeClient: {
        upsertAwaitingBinding: async () => {},
        publishAwaitingHumanReplyEvent: async () => {},
        pollReply: async () => ({
          status: "expired",
          reason: "binding_expired"
        })
      },
      now: () => new Date("2026-03-21T08:00:00.000Z"),
      sleep: async () => {}
    });

    await expect(
      tool.execute({
        taskId: "task-1",
        openId: "ou_123",
        correlationId: "corr-1",
        prompt: "Approve deploy?",
        observedAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T08:00:10.000Z",
        timeoutMs: 10_000,
        pollIntervalMs: 1_000
      })
    ).rejects.toBeInstanceOf(AwaitHumanReplyExpiredError);
  });

  it("times out if no valid reply arrives", async () => {
    let nowMs = Date.parse("2026-03-21T08:00:00.000Z");
    const tool = createAwaitHumanReplyTool({
      bridgeClient: {
        upsertAwaitingBinding: async () => {},
        publishAwaitingHumanReplyEvent: async () => {},
        pollReply: async () => ({
          status: "rejected",
          reason: "stale_no_active_binding",
          continueWaiting: true
        })
      },
      now: () => new Date(nowMs),
      sleep: async (ms) => {
        nowMs += ms;
      }
    });

    await expect(
      tool.execute({
        taskId: "task-1",
        openId: "ou_123",
        correlationId: "corr-1",
        prompt: "Approve deploy?",
        observedAt: "2026-03-21T08:00:00.000Z",
        expiresAt: "2026-03-21T08:05:00.000Z",
        timeoutMs: 2_000,
        pollIntervalMs: 1_000
      })
    ).rejects.toBeInstanceOf(AwaitHumanReplyTimeoutError);
  });

});
