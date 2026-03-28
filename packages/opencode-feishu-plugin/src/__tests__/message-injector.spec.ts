import { describe, expect, it, vi } from "vitest";

import { createMessageInjector } from "../runtime/message-injector.js";

describe("message injector", () => {
  it("injectTextMessage calls sessionPrompt with expected prompt payload", async () => {
    const sessionPrompt = vi.fn().mockResolvedValue(undefined);
    const injector = createMessageInjector({ sessionPrompt, logger: createLoggerMock() });

    await injector.injectTextMessage("session-1", "hello from bridge", true);

    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "session-1" },
      body: {
        parts: [{ type: "text", text: "hello from bridge" }],
        noReply: true
      }
    });
  });

  it("injectTextMessage logs warning and does not throw when sessionPrompt is missing", async () => {
    const logger = createLoggerMock();
    const injector = createMessageInjector({ logger });

    await expect(injector.injectTextMessage("session-2", "fallback", false)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      "Skipping session message injection because sessionPrompt is unavailable",
      expect.objectContaining({ sessionId: "session-2", noReply: false })
    );
  });

  it("injectTextMessage swallows sessionPrompt errors and logs them", async () => {
    const logger = createLoggerMock();
    const sessionPrompt = vi.fn().mockRejectedValue(new Error("prompt unavailable"));
    const injector = createMessageInjector({ sessionPrompt, logger });

    await expect(injector.injectTextMessage("session-3", "will fail", false)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to inject session message",
      expect.objectContaining({ sessionId: "session-3", noReply: false })
    );
  });

  it("injectSelectionResult sends JSON stringified selection payload", async () => {
    const sessionPrompt = vi.fn().mockResolvedValue(undefined);
    const injector = createMessageInjector({ sessionPrompt, logger: createLoggerMock() });

    await injector.injectSelectionResult("session-4", {
      selected: ["a", "b"],
      submittedBy: "ou_1"
    });

    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "session-4" },
      body: {
        parts: [
          {
            type: "text",
            text: JSON.stringify({ selected: ["a", "b"], submittedBy: "ou_1" }, null, 2)
          }
        ],
        noReply: false
      }
    });
  });

  it("injectAuthorizationResult sends granted message for authorized=true", async () => {
    const sessionPrompt = vi.fn().mockResolvedValue(undefined);
    const injector = createMessageInjector({ sessionPrompt, logger: createLoggerMock() });

    await injector.injectAuthorizationResult("session-5", true);

    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "session-5" },
      body: {
        parts: [{ type: "text", text: "Authorization granted." }],
        noReply: false
      }
    });
  });

  it("injectAuthorizationResult sends denied message for authorized=false", async () => {
    const sessionPrompt = vi.fn().mockResolvedValue(undefined);
    const injector = createMessageInjector({ sessionPrompt, logger: createLoggerMock() });

    await injector.injectAuthorizationResult("session-6", false);

    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "session-6" },
      body: {
        parts: [{ type: "text", text: "Authorization denied." }],
        noReply: false
      }
    });
  });

  it("injectAuthorizationResult appends details when provided", async () => {
    const sessionPrompt = vi.fn().mockResolvedValue(undefined);
    const injector = createMessageInjector({ sessionPrompt, logger: createLoggerMock() });

    await injector.injectAuthorizationResult("session-7", false, "Denied by policy rule P1");

    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "session-7" },
      body: {
        parts: [{ type: "text", text: "Authorization denied. Details: Denied by policy rule P1" }],
        noReply: false
      }
    });
  });
});

const createLoggerMock = () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
});
