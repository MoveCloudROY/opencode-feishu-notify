import type { BridgeFeishuConfig } from "../config/index.js";
import type {
  FeishuMessageTransport,
  FeishuSendMessageResult,
  FeishuSingleUserMessageRequest,
  FeishuTransportFailure
} from "./message-api.js";

const TENANT_TOKEN_URL = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const SEND_MESSAGE_URL = "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id";
const FAILURE_CODE = "FEISHU_TRANSPORT_FAILURE";

type FeishuFailureResult = Extract<FeishuSendMessageResult, { ok: false }>;

type FeishuTokenResponse = {
  tenant_access_token?: string;
  msg?: string;
  message?: string;
};

type FeishuSendResponse = {
  data?: {
    message_id?: string;
  };
  msg?: string;
  message?: string;
};

const parseJson = async <T>(response: Response): Promise<T | undefined> => {
  try {
    return (await response.json()) as T;
  } catch {
    return undefined;
  }
};

const buildTransportFailure = (
  message: string,
  options: { statusCode?: number; retryable: boolean }
): FeishuTransportFailure => {
  return {
    message,
    statusCode: options.statusCode,
    code: FAILURE_CODE,
    retryable: options.retryable
  };
};

const toFailureResult = (failure: FeishuTransportFailure): FeishuFailureResult => {
  return {
    ok: false,
    failure
  };
};

const buildHttpFailureResult = async (response: Response, context: string): Promise<FeishuFailureResult> => {
  const payload = await parseJson<{ msg?: string; message?: string }>(response);
  const payloadMessage = payload?.msg ?? payload?.message;
  const message = payloadMessage
    ? `${context} failed with status ${response.status}: ${payloadMessage}`
    : `${context} failed with status ${response.status}`;

  return toFailureResult(
    buildTransportFailure(message, {
      statusCode: response.status,
      retryable: response.status >= 500
    })
  );
};

const buildNetworkFailureResult = (error: unknown, context: string): FeishuFailureResult => {
  const detail = error instanceof Error ? error.message : String(error);
  return toFailureResult(
    buildTransportFailure(`${context} network error: ${detail}`, {
      retryable: true
    })
  );
};

const fetchTenantAccessToken = async (
  config: BridgeFeishuConfig
): Promise<{ ok: true; token: string } | FeishuFailureResult> => {
  let response: Response;

  try {
    response = await fetch(TENANT_TOKEN_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        app_id: config.BRIDGE_FEISHU_APP_ID,
        app_secret: config.BRIDGE_FEISHU_APP_SECRET
      })
    });
  } catch (error) {
    return buildNetworkFailureResult(error, "tenant access token request");
  }

  if (!response.ok) {
    return buildHttpFailureResult(response, "tenant access token request");
  }

  const payload = await parseJson<FeishuTokenResponse>(response);
  const token = payload?.tenant_access_token?.trim();
  if (!token) {
    return toFailureResult(
      buildTransportFailure("tenant access token response missing tenant_access_token", {
        statusCode: response.status,
        retryable: false
      })
    );
  }

  return {
    ok: true,
    token
  };
};

const sendFeishuMessage = async (
  token: string,
  request: FeishuSingleUserMessageRequest
): Promise<FeishuSendMessageResult> => {
  let response: Response;

  try {
    response = await fetch(SEND_MESSAGE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        receive_id: request.receiveId,
        msg_type: request.msgType,
        content: request.content
      })
    });
  } catch (error) {
    return buildNetworkFailureResult(error, "send message request");
  }

  if (!response.ok) {
    return buildHttpFailureResult(response, "send message request");
  }

  const payload = await parseJson<FeishuSendResponse>(response);
  const messageId = payload?.data?.message_id?.trim();
  if (!messageId) {
    return toFailureResult(
      buildTransportFailure("send message response missing data.message_id", {
        statusCode: response.status,
        retryable: false
      })
    );
  }

  return {
    ok: true,
    response: {
      messageId
    }
  };
};

export const createFeishuHttpTransport = (config: BridgeFeishuConfig): FeishuMessageTransport => {
  return {
    async sendSingleUserMessage(request) {
      if (request.receiveIdType !== "open_id") {
        return toFailureResult(
          buildTransportFailure(`unsupported receiveIdType: ${request.receiveIdType}`, {
            retryable: false
          })
        );
      }

      const tokenResult = await fetchTenantAccessToken(config);
      if (!tokenResult.ok) {
        return tokenResult;
      }

      return sendFeishuMessage(tokenResult.token, request);
    }
  };
};
