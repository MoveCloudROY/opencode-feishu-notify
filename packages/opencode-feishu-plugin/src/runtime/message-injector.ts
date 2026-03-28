import { createNoopLogger, type OpenCodeLogger } from "../sdk/logger.js";

export type MessageInjectorDeps = {
  sessionPrompt?: (opts: {
    path: { id: string };
    body: { parts: Array<{ type: string; text: string }>; noReply?: boolean };
  }) => Promise<void>;
  logger?: OpenCodeLogger;
};

export const createMessageInjector = (deps: MessageInjectorDeps) => {
  const logger = deps.logger ?? createNoopLogger();

  const injectTextMessage = async (sessionId: string, text: string, noReply?: boolean): Promise<void> => {
    if (!deps.sessionPrompt) {
      logger.warn("Skipping session message injection because sessionPrompt is unavailable", {
        sessionId,
        noReply
      });
      return;
    }

    try {
      await deps.sessionPrompt({
        path: { id: sessionId },
        body: {
          parts: [{ type: "text", text }],
          noReply
        }
      });
    } catch (error) {
      logger.error("Failed to inject session message", {
        error,
        sessionId,
        noReply
      });
    }
  };

  const injectSelectionResult = async (
    sessionId: string,
    selection: Record<string, unknown>
  ): Promise<void> => {
    await injectTextMessage(sessionId, JSON.stringify(selection, null, 2), false);
  };

  const injectAuthorizationResult = async (
    sessionId: string,
    authorized: boolean,
    details?: string
  ): Promise<void> => {
    const prefix = authorized ? "Authorization granted." : "Authorization denied.";
    const formattedAuth = details ? `${prefix} Details: ${details}` : prefix;
    await injectTextMessage(sessionId, formattedAuth, false);
  };

  return {
    injectTextMessage,
    injectSelectionResult,
    injectAuthorizationResult
  };
};
