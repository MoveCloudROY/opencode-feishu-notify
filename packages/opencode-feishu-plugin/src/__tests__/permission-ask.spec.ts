import { describe, expect, it, vi } from "vitest";

import { plugin } from "../runtime/plugin.js";

describe("plugin permission.ask behavior", () => {
  it("initializes plugin hooks without throwing when permission bridge is absent", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));

    await expect(
      plugin(
        {
          config: {
            bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
            bridgeSharedSecret: "test-shared-secret-min-16-chars"
          }
        },
        {
          fetchImpl,
          setIntervalImpl: vi
            .fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>()
            .mockReturnValue(1 as unknown as ReturnType<typeof setInterval>),
          clearIntervalImpl: vi.fn()
        }
      )
    ).resolves.toBeTypeOf("object");
  });

  it("does not expose permission.ask hook in current runtime hook surface", async () => {
    const hooks = await plugin(
      {
        config: {
          bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
          bridgeSharedSecret: "test-shared-secret-min-16-chars"
        }
      },
      {
        fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 202 })),
        setIntervalImpl: vi
          .fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>()
          .mockReturnValue(1 as unknown as ReturnType<typeof setInterval>),
        clearIntervalImpl: vi.fn()
      }
    );

    expect(Object.prototype.hasOwnProperty.call(hooks, "permission")).toBe(false);
    expect((hooks as Record<string, unknown>)["permission.ask"]).toBeUndefined();
  });

  it("still exposes expected lifecycle hooks and wait tool while permission.ask remains no-op by omission", async () => {
    const hooks = await plugin(
      {
        config: {
          bridgeIngressUrl: "http://127.0.0.1:4319/plugin-ingress",
          bridgeSharedSecret: "test-shared-secret-min-16-chars"
        }
      },
      {
        fetchImpl: vi.fn().mockResolvedValue(new Response(null, { status: 202 })),
        setIntervalImpl: vi
          .fn<(fn: () => void, ms: number) => ReturnType<typeof setInterval>>()
          .mockReturnValue(1 as unknown as ReturnType<typeof setInterval>),
        clearIntervalImpl: vi.fn()
      }
    );

    expect(hooks).toHaveProperty("event");
    expect(hooks).toHaveProperty("tool");
    expect((hooks.tool as Record<string, unknown>)["feishu.awaitHumanReply"]).toBeDefined();
  });
});
