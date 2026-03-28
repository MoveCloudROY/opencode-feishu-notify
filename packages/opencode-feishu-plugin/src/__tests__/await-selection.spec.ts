import { describe, expect, it, vi } from "vitest";

import { createWaitTool } from "../runtime/wait-tool.js";

describe("createWaitTool await-selection surface", () => {
  it("sends signed bridge requests, records metadata, and returns JSON string", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        operation: { operation: string };
      };

      if (parsed.operation.operation === "upsert_binding") {
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }

      if (parsed.operation.operation === "record_outbound_delivery") {
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }

      if (parsed.operation.operation === "poll_resolved_reply") {
        return new Response(
          JSON.stringify({
            requestId: "poll-1",
            result: {
              status: "success",
              reply: {
                sourceEventType: "im.message.receive_v1",
                dedupeKey: "dedupe-1",
                openId: "ou_wait",
                taskId: "session-1",
                correlationId: "corr-1",
                receivedAt: "2026-03-21T08:00:02.000Z",
                replyText: "approved",
                body: { text: "approved" }
              }
            }
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({ error: "unexpected operation" }), { status: 500 });
    });

    const metadata = vi.fn();
    const waitTool = createWaitTool({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret-min-16-chars",
      fetchImpl,
      now: () => new Date("2026-03-21T08:00:00.000Z"),
      sleep: async () => {}
    });

    const result = await waitTool.execute(
      {
        openId: "ou_wait",
        prompt: "Please confirm",
        timeoutMs: 5_000,
        pollIntervalMs: 10,
        correlationId: "corr-1"
      },
      {
        sessionID: "session-1",
        metadata
      }
    );

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const firstHeaders = (fetchImpl.mock.calls[0]?.[1] as RequestInit)?.headers as Record<
      string,
      string
    >;
    expect(firstHeaders["x-feishu-plugin-signature"]).toMatch(/^sha256=.+/);

    const operations = fetchImpl.mock.calls.map(([, init]) => {
      const parsed = JSON.parse(String((init as RequestInit).body)) as {
        operation: { operation: string };
      };
      return parsed.operation.operation;
    });
    expect(operations).toEqual([
      "upsert_binding",
      "record_outbound_delivery",
      "poll_resolved_reply"
    ]);

    expect(metadata).toHaveBeenCalledWith(
      expect.objectContaining({
        correlationId: "corr-1",
        replyText: "approved"
      })
    );
    expect(JSON.parse(result)).toEqual(
      expect.objectContaining({
        correlationId: "corr-1",
        replyText: "approved"
      })
    );
  });

  it("throws useful error when poll endpoint returns non-200 status", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        operation: { operation: string };
      };

      if (parsed.operation.operation === "upsert_binding") {
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }

      if (parsed.operation.operation === "record_outbound_delivery") {
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      }

      if (parsed.operation.operation === "poll_resolved_reply") {
        return new Response(JSON.stringify({ requestId: "poll-1", result: { status: "pending" } }), {
          status: 202
        });
      }

      return new Response(null, { status: 500 });
    });

    const waitTool = createWaitTool({
      bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
      bridgeSharedSecret: "test-shared-secret-min-16-chars",
      fetchImpl,
      now: () => new Date("2026-03-21T08:00:00.000Z"),
      sleep: async () => {}
    });

    await expect(
      waitTool.execute(
        {
          openId: "ou_wait",
          prompt: "Need your reply",
          timeoutMs: 5_000,
          pollIntervalMs: 10,
          correlationId: "corr-2"
        },
        {
          sessionID: "session-2",
          metadata: vi.fn()
        }
      )
    ).rejects.toThrow("Bridge poll operation failed: status=202");
  });
});
