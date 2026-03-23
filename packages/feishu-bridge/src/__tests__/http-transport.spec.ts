import { afterEach, describe, expect, it, vi } from "vitest";

import type { BridgeFeishuConfig } from "../config/index.js";
import { createFeishuHttpTransport } from "../feishu/http-transport.js";

const baseConfig: BridgeFeishuConfig = {
  BRIDGE_FEISHU_APP_ID: "cli_app_id",
  BRIDGE_FEISHU_APP_SECRET: "cli_app_secret",
  BRIDGE_FEISHU_APP_TOKEN: "token",
  BRIDGE_FEISHU_ENCRYPT_KEY: "encrypt_key",
  BRIDGE_FEISHU_VERIFICATION_TOKEN: "verification_token"
};

describe("createFeishuHttpTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("fetches token then sends message successfully", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ tenant_access_token: "tenant_token" }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { message_id: "om_123" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const transport = createFeishuHttpTransport(baseConfig);
    const result = await transport.sendSingleUserMessage({
      receiveIdType: "open_id",
      receiveId: "ou_123",
      msgType: "text",
      content: '{"text":"hello"}'
    });

    expect(result).toEqual({
      ok: true,
      response: {
        messageId: "om_123"
      }
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          app_id: baseConfig.BRIDGE_FEISHU_APP_ID,
          app_secret: baseConfig.BRIDGE_FEISHU_APP_SECRET
        })
      }
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer tenant_token"
        },
        body: JSON.stringify({
          receive_id: "ou_123",
          msg_type: "text",
          content: '{"text":"hello"}'
        })
      }
    );
  });

  it("returns retryable failure on 5xx send response", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ tenant_access_token: "tenant_token" }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ msg: "internal error" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const transport = createFeishuHttpTransport(baseConfig);
    const result = await transport.sendSingleUserMessage({
      receiveIdType: "open_id",
      receiveId: "ou_500",
      msgType: "text",
      content: '{"text":"hello"}'
    });

    expect(result).toEqual({
      ok: false,
      failure: {
        code: "FEISHU_TRANSPORT_FAILURE",
        message: expect.stringContaining("503"),
        statusCode: 503,
        retryable: true
      }
    });
  });

  it("returns non-retryable failure on 4xx send response", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ tenant_access_token: "tenant_token" }), { status: 200 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ msg: "invalid request" }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const transport = createFeishuHttpTransport(baseConfig);
    const result = await transport.sendSingleUserMessage({
      receiveIdType: "open_id",
      receiveId: "ou_400",
      msgType: "text",
      content: '{"text":"hello"}'
    });

    expect(result).toEqual({
      ok: false,
      failure: {
        code: "FEISHU_TRANSPORT_FAILURE",
        message: expect.stringContaining("400"),
        statusCode: 400,
        retryable: false
      }
    });
  });

  it("returns retryable failure when token fetch fails", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ msg: "auth down" }), { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const transport = createFeishuHttpTransport(baseConfig);
    const result = await transport.sendSingleUserMessage({
      receiveIdType: "open_id",
      receiveId: "ou_auth",
      msgType: "text",
      content: '{"text":"hello"}'
    });

    expect(result).toEqual({
      ok: false,
      failure: {
        code: "FEISHU_TRANSPORT_FAILURE",
        message: expect.stringContaining("500"),
        statusCode: 500,
        retryable: true
      }
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
