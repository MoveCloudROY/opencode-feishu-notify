import type { V1DomainEvent } from "@feishu-opencode/shared";

export type FeishuSingleUserMessageRequest = {
  receiveIdType: "open_id";
  receiveId: string;
  msgType: "text" | "interactive";
  content: string;
};

export type FeishuSingleUserMessageResponse = {
  messageId: string;
};

export type FeishuTransportFailure = {
  message: string;
  statusCode?: number;
  code?: string;
  retryable: boolean;
};

export type FeishuSendMessageResult =
  | {
      ok: true;
      response: FeishuSingleUserMessageResponse;
    }
  | {
      ok: false;
      failure: FeishuTransportFailure;
    };

export type FeishuMessageTransport = {
  sendSingleUserMessage: (
    request: FeishuSingleUserMessageRequest
  ) => Promise<FeishuSendMessageResult>;
};

export type RenderedFeishuMessage = {
  request: FeishuSingleUserMessageRequest;
  previewText: string;
  event: V1DomainEvent;
};
