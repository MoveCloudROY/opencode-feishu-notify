import { describe, expect, it } from "vitest";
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
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-feishu-plugin-signature"]).toMatch(/^sha256=/);
    expect(headers["x-feishu-plugin-timestamp"]).toMatch(/^\d+$/);
  });

  it("resolves without throwing when bridge returns non-202", async () => {
    const fakeFetch = async () => new Response("error", { status: 500 });
    await expect(
      sendRegisterPlugin({
        bridgeIngressUrl: "http://bridge.local/plugin-ingress",
        bridgeSharedSecret: "shared-secret-shared-secret",
        fetchImpl: fakeFetch as unknown as typeof fetch
      })
    ).resolves.toBeUndefined();
  });

  it("resolves without throwing when fetch throws (network error)", async () => {
    const fakeFetch = async () => {
      throw new Error("network down");
    };
    await expect(
      sendRegisterPlugin({
        bridgeIngressUrl: "http://bridge.local/plugin-ingress",
        bridgeSharedSecret: "shared-secret-shared-secret",
        fetchImpl: fakeFetch as unknown as typeof fetch
      })
    ).resolves.toBeUndefined();
  });
});
