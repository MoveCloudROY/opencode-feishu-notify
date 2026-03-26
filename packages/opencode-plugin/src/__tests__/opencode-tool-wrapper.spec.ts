import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  AwaitHumanReplyExpiredError,
  AwaitHumanReplyRejectedError,
  AwaitHumanReplyTimeoutError
} from "../tools/await-human-reply.js";

const mockHelperExecute = vi.fn();

vi.mock("../tools/runtime-wait-contract.js", () => {
  return {
    createRuntimeWaitContractTool: vi.fn(() => ({
      execute: mockHelperExecute
    }))
  };
});

import { createWaitTool } from "../runtime/wait-tool.js";
import { createRuntimeWaitContractTool } from "../tools/runtime-wait-contract.js";

describe("createWaitTool OpenCode wrapper contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHelperExecute.mockReset();
  });

  it("returns JSON string and emits metadata for success outcome", async () => {
    const now = new Date("2026-03-26T10:30:45.123Z");
    const timeoutMs = 5_000;
    const sessionID = "sess-12345";
    const metadata = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>();
    const sleep = vi.fn(async (_ms: number) => {});

    const reply = {
      status: "success",
      reply: {
        actionTag: "approve",
        correlationId: "corr-from-bridge"
      }
    };
    mockHelperExecute.mockResolvedValueOnce(reply);

    const tool = createWaitTool({
      bridgeIngressUrl: "https://bridge.example/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret",
      fetchImpl,
      now: () => now,
      sleep
    });

    const result = await tool.execute(
      {
        openId: "ou_123",
        prompt: "Approve deploy?",
        timeoutMs,
        pollIntervalMs: 500
      },
      {
        sessionID,
        metadata
      }
    );

    const expectedCorrelationId = createHash("sha256")
      .update(`${sessionID}:${now.toISOString()}`)
      .digest("hex")
      .slice(0, 36);

    expect(createRuntimeWaitContractTool).toHaveBeenCalledWith({
      bridgeIngressUrl: "https://bridge.example/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret",
      fetchImpl,
      now: expect.any(Function),
      sleep
    });

    expect(mockHelperExecute).toHaveBeenCalledWith({
      taskId: sessionID,
      openId: "ou_123",
      correlationId: expectedCorrelationId,
      prompt: "Approve deploy?",
      observedAt: "2026-03-26T10:30:45.123Z",
      expiresAt: "2026-03-26T10:30:50.123Z",
      timeoutMs,
      pollIntervalMs: 500
    });

    expect(result).toBe(JSON.stringify(reply));
    expect(typeof result).toBe("string");
    expect(metadata).toHaveBeenCalledTimes(1);
    expect(metadata).toHaveBeenCalledWith(reply);
  });

  it("propagates expired outcome errors from helper layer", async () => {
    const expired = new AwaitHumanReplyExpiredError("Awaiting-human-reply expired: binding_expired");
    mockHelperExecute.mockRejectedValueOnce(expired);
    const metadata = vi.fn();

    const tool = createWaitTool({
      bridgeIngressUrl: "https://bridge.example/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret",
      now: () => new Date("2026-03-26T10:30:45.123Z")
    });

    await expect(
      tool.execute(
        {
          openId: "ou_123",
          prompt: "Approve deploy?",
          timeoutMs: 5_000,
          pollIntervalMs: 500
        },
        { sessionID: "sess-12345", metadata }
      )
    ).rejects.toBe(expired);

    expect(metadata).not.toHaveBeenCalled();
  });

  it("propagates timeout outcome errors from helper layer", async () => {
    const timeout = new AwaitHumanReplyTimeoutError();
    mockHelperExecute.mockRejectedValueOnce(timeout);
    const metadata = vi.fn();

    const tool = createWaitTool({
      bridgeIngressUrl: "https://bridge.example/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret",
      now: () => new Date("2026-03-26T10:30:45.123Z")
    });

    await expect(
      tool.execute(
        {
          openId: "ou_123",
          prompt: "Approve deploy?",
          timeoutMs: 5_000,
          pollIntervalMs: 500
        },
        { sessionID: "sess-12345", metadata }
      )
    ).rejects.toBe(timeout);

    expect(metadata).not.toHaveBeenCalled();
  });

  it("propagates terminal rejected outcome errors from helper layer", async () => {
    const rejected = new AwaitHumanReplyRejectedError("stale_no_active_binding");
    mockHelperExecute.mockRejectedValueOnce(rejected);
    const metadata = vi.fn();

    const tool = createWaitTool({
      bridgeIngressUrl: "https://bridge.example/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret",
      now: () => new Date("2026-03-26T10:30:45.123Z")
    });

    await expect(
      tool.execute(
        {
          openId: "ou_123",
          prompt: "Approve deploy?",
          timeoutMs: 5_000,
          pollIntervalMs: 500
        },
        { sessionID: "sess-12345", metadata }
      )
    ).rejects.toBe(rejected);

    expect(metadata).not.toHaveBeenCalled();
  });
});
