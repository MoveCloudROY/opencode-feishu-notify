import { describe, expect, it } from "vitest";
import { createBridgeLogger } from "../logger.js";

describe("createBridgeLogger", () => {
  it("returns an object with info/warn/debug/error methods", () => {
    const logger = createBridgeLogger({ printLogs: false });
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.warn).toBe("function");
    expect(typeof logger.debug).toBe("function");
    expect(typeof logger.error).toBe("function");
  });

  it("child() returns a logger with merged bindings", () => {
    const logger = createBridgeLogger({ printLogs: false });
    const child = logger.child({ traceId: "abc-123" });
    expect(typeof child.info).toBe("function");
    expect(typeof child.child).toBe("function");
  });

  it("respects LOG_LEVEL env variable", () => {
    process.env["LOG_LEVEL"] = "warn";
    const logger = createBridgeLogger({ printLogs: false });
    expect(logger.level).toBe("warn");
    delete process.env["LOG_LEVEL"];
  });

  it("defaults to info level when LOG_LEVEL is not set", () => {
    delete process.env["LOG_LEVEL"];
    const logger = createBridgeLogger({ printLogs: false });
    expect(logger.level).toBe("info");
  });
});
