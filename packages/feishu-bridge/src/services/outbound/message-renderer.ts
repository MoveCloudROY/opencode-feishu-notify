import type { V1DomainEvent } from "@feishu-opencode/shared";

import type { RenderedFeishuMessage } from "../../feishu/message-api.js";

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
