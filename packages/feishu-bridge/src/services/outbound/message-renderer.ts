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
