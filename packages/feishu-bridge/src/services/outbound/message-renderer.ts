import type { V1DomainEvent } from "@feishu-opencode/shared";

import type {
  FeishuSingleUserMessageRequest,
  RenderedFeishuMessage
} from "../../feishu/message-api.js";

export type SessionTestStatus =
  | "completed"
  | "success"
  | "interrupted"
  | "awaiting_reply"
  | "awaiting_authorization";

export type SessionTestMessage =
  | {
      kind: "session_start";
      sessionId: string;
      openId: string;
      taskId?: string;
    }
  | {
      kind: "session_status";
      sessionId: string;
      openId: string;
      taskId?: string;
      status: SessionTestStatus;
    };

export type SessionCardMessage = {
  kind: "authorization";
  sessionId: string;
  openId: string;
  taskId?: string;
  requiredOperation: string;
};

export type SessionRenderedFeishuMessage = {
  previewText: string;
  request: FeishuSingleUserMessageRequest;
};

const stringifyTextContent = (text: string): string => {
  return JSON.stringify({ text });
};

const safeString = (value: unknown): string | undefined => {
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }

  return undefined;
};

const renderCompletedText = (event: V1DomainEvent): string => {
  const summary = safeString(event.payload.summary);
  const base = `Task ${event.taskId} completed.`;
  return summary ? `${base} ${summary}` : base;
};

const renderInterruptedText = (event: V1DomainEvent): string => {
  const reason = safeString(event.payload.reason);
  const base = `Task ${event.taskId} interrupted.`;
  return reason ? `${base} Reason: ${reason}` : base;
};

const renderAwaitingCardContent = (event: V1DomainEvent): string => {
  const prompt = safeString(event.payload.prompt) ?? "Task is waiting for your reply.";
  const correlation = {
    correlationId: event.correlationId ?? "",
    taskId: event.taskId,
    openId: event.openId
  };

  return JSON.stringify({
    config: {
      wide_screen_mode: true
    },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `Task ${event.taskId} needs your input`
      }
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "plain_text",
          content: prompt
        }
      },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: {
              tag: "plain_text",
              content: "Reply"
            },
            type: "primary",
            value: correlation
          }
        ]
      }
    ]
  });
};

const renderSessionAwaitingReplyCardContent = (message: Extract<SessionTestMessage, { kind: "session_status" }>): string => {
  return JSON.stringify({
    config: {
      wide_screen_mode: true
    },
    header: {
      template: "blue",
      title: {
        tag: "plain_text",
        content: `Session ${message.sessionId} needs your reply`
      }
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "plain_text",
          content: `Session ${message.sessionId} is awaiting your reply.`
        }
      },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: {
              tag: "plain_text",
              content: "Reply"
            },
            type: "primary",
            value: {
              sessionId: message.sessionId,
              taskId: message.taskId,
              openId: message.openId
            }
          }
        ]
      }
    ]
  });
};

const renderSessionAwaitingAuthorizationCardContent = (message: Extract<SessionTestMessage, { kind: "session_status" }>): string => {
  return JSON.stringify({
    config: {
      wide_screen_mode: true
    },
    header: {
      template: "orange",
      title: {
        tag: "plain_text",
        content: `Session ${message.sessionId} needs authorization`
      }
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "plain_text",
          content: `Session ${message.sessionId} is awaiting authorization.`
        }
      },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            text: {
              tag: "plain_text",
              content: "Approve"
            },
            type: "primary",
            value: {
              sessionId: message.sessionId,
              taskId: message.taskId,
              openId: message.openId,
              decision: "approve"
            }
          },
          {
            tag: "button",
            text: {
              tag: "plain_text",
              content: "Reject"
            },
            type: "danger",
            value: {
              sessionId: message.sessionId,
              taskId: message.taskId,
              openId: message.openId,
              decision: "reject"
            }
          }
        ]
      }
    ]
  });
};

const renderSessionCardAuthorizationCardContent = (message: SessionCardMessage): string => {
  const callbackBase = {
    sessionId: message.sessionId,
    openId: message.openId,
    ...(message.taskId && { taskId: message.taskId }),
    ...(message.requiredOperation && { requiredOperation: message.requiredOperation })
  };

  return JSON.stringify({
    schema: "2.0",
    config: { update_multi: true },
    header: {
      template: "blue",
      icon: { tag: "standard_icon", token: "lock-colorful" },
      title: { tag: "plain_text", content: `Session:${message.sessionId}` }
    },
    body: {
      direction: "vertical",
      padding: "12px 12px 12px 12px",
      elements: [
        {
          tag: "column_set",
          flex_mode: "none",
          horizontal_spacing: "8px",
          horizontal_align: "left",
          columns: [
            {
              tag: "column",
              elements: [
                {
                  tag: "markdown",
                  content: message.requiredOperation,
                  text_align: "left",
                  text_size: "normal"
                }
              ],
              width: "weighted",
              weight: 1
            }
          ]
        },
        {
          tag: "button",
          text: { tag: "plain_text", content: "本次接受" },
          type: "primary",
          behaviors: [{ type: "callback", value: { action: "accept_once", ...callbackBase } }]
        },
        {
          tag: "button",
          text: { tag: "plain_text", content: "永久接受" },
          type: "primary",
          behaviors: [{ type: "callback", value: { action: "accept_always", ...callbackBase } }]
        },
        {
          tag: "button",
          text: { tag: "plain_text", content: "拒绝" },
          type: "danger",
          behaviors: [{ type: "callback", value: { action: "reject", ...callbackBase } }]
        }
      ]
    }
  });
};

export type CardActionAckResponse = {
  toast?: { type: string; content: string; i18n?: Record<string, string> };
  card?: { type: "raw"; data: unknown };
};

export type SelectionOption = {
  label: string;       // "A", "B", "C"
  name: string;        // "基础规划方案"
  description: string; // "适合入门级项目"
  recommended?: boolean;
};

export type SessionSelectionCardMessage = {
  kind: "single_selection" | "multi_selection";
  sessionId: string;
  openId: string;
  taskId?: string;
  title: string;
  prompt: string;
  options: SelectionOption[];
};

export type SelectionResult = {
  sessionId: string;
  selections: Array<{
    label: string;
    name: string;
    description: string;
  }>;
};

export const renderAuthorizationCardAckResponse = (
  message: SessionCardMessage,
  decision: "approve_once" | "approve_always" | "reject"
): CardActionAckResponse => {
  const isApproved = decision !== "reject";
  const toastContent = isApproved ? "已接受" : "已拒绝";
  const toastType = isApproved ? "success" : "info";

  // Build text_tag colors: clicked button keeps its color, others go neutral.
  const acceptOnceColor = decision === "approve_once" ? "blue" : "neutral";
  const acceptAlwaysColor = decision === "approve_always" ? "blue" : "neutral";
  const rejectColor = decision === "reject" ? "red" : "neutral";

  const tagsMarkdown =
    `<text_tag color='${acceptOnceColor}'>本次接受</text_tag>  ` +
    `<text_tag color='${acceptAlwaysColor}'>永久接受</text_tag>  ` +
    `<text_tag color='${rejectColor}'>拒绝</text_tag>`;

  return {
    toast: {
      type: toastType,
      content: toastContent,
      i18n: { zh_cn: toastContent }
    },
    card: {
      type: "raw",
      data: {
        schema: "2.0",
        config: { update_multi: true },
        header: {
          template: isApproved ? "green" : "red",
          icon: { tag: "standard_icon", token: isApproved ? "check-colorful" : "close-colorful" },
          title: { tag: "plain_text", content: `Session:${message.sessionId}` }
        },
        body: {
          direction: "vertical",
          padding: "12px 12px 12px 12px",
          elements: [
            {
              tag: "column_set",
              flex_mode: "none",
              horizontal_spacing: "8px",
              horizontal_align: "left",
              columns: [
                {
                  tag: "column",
                  elements: [
                    {
                      tag: "markdown",
                      content: message.requiredOperation,
                      text_align: "left",
                      text_size: "normal"
                    }
                  ],
                  width: "weighted",
                  weight: 1
                }
              ]
            },
            {
              tag: "markdown",
              content: tagsMarkdown
            }
          ]
        }
      }
    }
  };
};

const isSupportedEvent = (
  event: V1DomainEvent
): event is V1DomainEvent & {
  type: "task.completed" | "task.interrupted" | "task.awaiting_human_reply";
} => {
  return (
    event.type === "task.completed" ||
    event.type === "task.interrupted" ||
    event.type === "task.awaiting_human_reply"
  );
};

export const renderFeishuMessageForEvent = (event: V1DomainEvent): RenderedFeishuMessage | null => {
  if (!isSupportedEvent(event)) {
    return null;
  }

  if (event.type === "task.completed") {
    const text = renderCompletedText(event);
    return {
      event,
      previewText: text,
      request: {
        receiveIdType: "open_id",
        receiveId: event.openId,
        msgType: "text",
        content: stringifyTextContent(text)
      }
    };
  }

  if (event.type === "task.interrupted") {
    const text = renderInterruptedText(event);
    return {
      event,
      previewText: text,
      request: {
        receiveIdType: "open_id",
        receiveId: event.openId,
        msgType: "text",
        content: stringifyTextContent(text)
      }
    };
  }

  return {
    event,
    previewText: `Task ${event.taskId} awaiting reply.`,
    request: {
      receiveIdType: "open_id",
      receiveId: event.openId,
      msgType: "interactive",
      content: renderAwaitingCardContent(event)
    }
  };
};

export const renderFeishuMessageForSessionTestMessage = (
  message: SessionTestMessage
): SessionRenderedFeishuMessage => {
  if (message.kind === "session_start") {
    const text = message.taskId
      ? `Session ${message.sessionId} started. Task: ${message.taskId}`
      : `Session ${message.sessionId} started.`;

    return {
      previewText: text,
      request: {
        receiveIdType: "open_id",
        receiveId: message.openId,
        msgType: "text",
        content: stringifyTextContent(text)
      }
    };
  }

  if (message.status === "awaiting_reply") {
    const previewText = `Session ${message.sessionId} awaiting reply.`;
    return {
      previewText,
      request: {
        receiveIdType: "open_id",
        receiveId: message.openId,
        msgType: "interactive",
        content: renderSessionAwaitingReplyCardContent(message)
      }
    };
  }

  if (message.status === "awaiting_authorization") {
    const previewText = `Session ${message.sessionId} awaiting authorization.`;
    return {
      previewText,
      request: {
        receiveIdType: "open_id",
        receiveId: message.openId,
        msgType: "interactive",
        content: renderSessionAwaitingAuthorizationCardContent(message)
      }
    };
  }

  const previewText = `Session ${message.sessionId} status updated: ${message.status}.`;
  return {
    previewText,
    request: {
      receiveIdType: "open_id",
      receiveId: message.openId,
      msgType: "text",
      content: stringifyTextContent(previewText)
    }
  };
};

export const renderFeishuMessageForSessionCard = (
  message: SessionCardMessage
): SessionRenderedFeishuMessage => {
  if (message.kind === "authorization") {
    const previewText = `Session ${message.sessionId} authorization required.`;
    return {
      previewText,
      request: {
        receiveIdType: "open_id",
        receiveId: message.openId,
        msgType: "interactive",
        content: renderSessionCardAuthorizationCardContent(message)
      }
    };
  }

  const _exhaustive: never = message.kind;
  throw new Error(`Unsupported session card kind: ${_exhaustive}`);
};
