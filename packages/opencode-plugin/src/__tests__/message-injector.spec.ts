import { describe, expect, it, vi } from "vitest";

import { createMessageInjector, type MessageInjectorDeps } from "../runtime/message-injector.js";

type SessionPrompt = NonNullable<MessageInjectorDeps["sessionPrompt"]>;

describe("createMessageInjector", () => {
  it("injectTextMessage sends sessionPrompt payload with text part", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => undefined);
    const injector = createMessageInjector({ sessionPrompt });

    await injector.injectTextMessage("ses-1", "hello bridge");

    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "ses-1" },
      body: {
        parts: [{ type: "text", text: "hello bridge" }],
        noReply: undefined
      }
    });
  });

  it("injectTextMessage passes noReply=true when requested", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => undefined);
    const injector = createMessageInjector({ sessionPrompt });

    await injector.injectTextMessage("ses-2", "silent", true);

    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "ses-2" },
      body: {
        parts: [{ type: "text", text: "silent" }],
        noReply: true
      }
    });
  });

  it("injectSelectionResult serializes selection as pretty JSON", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => undefined);
    const injector = createMessageInjector({ sessionPrompt });
    const selection = {
      id: "choice-1",
      labels: ["A", "B"],
      metadata: { source: "card" }
    };

    await injector.injectSelectionResult("ses-selection", selection);

    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "ses-selection" },
      body: {
        parts: [{ type: "text", text: JSON.stringify(selection, null, 2) }],
        noReply: false
      }
    });
  });

  it("injectAuthorizationResult formats granted message", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => undefined);
    const injector = createMessageInjector({ sessionPrompt });

    await injector.injectAuthorizationResult("ses-auth-ok", true, "Approved by owner");

    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "ses-auth-ok" },
      body: {
        parts: [{ type: "text", text: "Authorization granted. Details: Approved by owner" }],
        noReply: false
      }
    });
  });

  it("injectAuthorizationResult formats denied message", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => undefined);
    const injector = createMessageInjector({ sessionPrompt });

    await injector.injectAuthorizationResult("ses-auth-no", false);

    expect(sessionPrompt).toHaveBeenCalledTimes(1);
    expect(sessionPrompt).toHaveBeenCalledWith({
      path: { id: "ses-auth-no" },
      body: {
        parts: [{ type: "text", text: "Authorization denied." }],
        noReply: false
      }
    });
  });

  it("all methods warn and return when sessionPrompt is undefined", async () => {
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    };
    const injector = createMessageInjector({ logger });

    await expect(injector.injectTextMessage("ses-1", "hi")).resolves.toBeUndefined();
    await expect(injector.injectSelectionResult("ses-2", { pick: "x" })).resolves.toBeUndefined();
    await expect(injector.injectAuthorizationResult("ses-3", true)).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledTimes(3);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("all methods catch sessionPrompt errors, log, and never throw", async () => {
    const sessionPrompt = vi.fn<SessionPrompt>(async () => {
      throw new Error("prompt failed");
    });
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    };
    const injector = createMessageInjector({ sessionPrompt, logger });

    await expect(injector.injectTextMessage("ses-err-1", "hi")).resolves.toBeUndefined();
    await expect(injector.injectSelectionResult("ses-err-2", { a: 1 })).resolves.toBeUndefined();
    await expect(injector.injectAuthorizationResult("ses-err-3", false, "denied by policy")).resolves.toBeUndefined();

    expect(sessionPrompt).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenNthCalledWith(1, "Failed to inject session message", {
      error: expect.any(Error),
      sessionId: "ses-err-1",
      noReply: undefined
    });
  });
});
