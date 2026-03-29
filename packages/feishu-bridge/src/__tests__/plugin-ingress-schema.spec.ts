import { describe, expect, it } from "vitest";
import {
  PluginIngressPayloadSchema,
  HeartbeatOperationSchema,
  SessionEventOperationSchema
} from "../server/plugin-ingress/schema.js";

describe("HeartbeatOperationSchema", () => {
  it("parses valid heartbeat operation with sessionId and uptimeSeconds", () => {
    const data = {
      operation: "heartbeat",
      sessionId: "session-123",
      uptimeSeconds: 3600
    };
    const result = HeartbeatOperationSchema.parse(data);
    expect(result).toEqual(data);
  });

  it("rejects heartbeat without sessionId", () => {
    const data = {
      operation: "heartbeat",
      uptimeSeconds: 3600
    };
    expect(() => HeartbeatOperationSchema.parse(data)).toThrow();
  });

  it("rejects heartbeat with empty sessionId", () => {
    const data = {
      operation: "heartbeat",
      sessionId: "",
      uptimeSeconds: 3600
    };
    expect(() => HeartbeatOperationSchema.parse(data)).toThrow();
  });

  it("rejects heartbeat with negative uptimeSeconds", () => {
    const data = {
      operation: "heartbeat",
      sessionId: "session-123",
      uptimeSeconds: -100
    };
    expect(() => HeartbeatOperationSchema.parse(data)).toThrow();
  });

  it("rejects heartbeat with float uptimeSeconds", () => {
    const data = {
      operation: "heartbeat",
      sessionId: "session-123",
      uptimeSeconds: 3600.5
    };
    expect(() => HeartbeatOperationSchema.parse(data)).toThrow();
  });

  it("accepts heartbeat with zero uptimeSeconds", () => {
    const data = {
      operation: "heartbeat",
      sessionId: "session-123",
      uptimeSeconds: 0
    };
    const result = HeartbeatOperationSchema.parse(data);
    expect(result.uptimeSeconds).toBe(0);
  });
});

describe("SessionEventOperationSchema", () => {
  it("parses valid session_event operation with required fields", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.created"
    };
    const result = SessionEventOperationSchema.parse(data);
    expect(result.sessionId).toBe("session-456");
    expect(result.eventType).toBe("session.created");
    expect(result.payload).toEqual({});
  });

  it("rejects session_event with invalid eventType", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "invalid.event"
    };
    expect(() => SessionEventOperationSchema.parse(data)).toThrow();
  });

  it("parses session_event with all valid eventTypes", () => {
    const eventTypes = ["session.idle", "session.error", "session.created", "session.updated", "question.asked", "permission.asked"];
    eventTypes.forEach((eventType) => {
      const data = {
        operation: "session_event",
        sessionId: "session-456",
        eventType
      };
      const result = SessionEventOperationSchema.parse(data);
      expect(result.eventType).toBe(eventType);
    });
  });

  it("parses session_event with optional mappedType", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.created",
      mappedType: "task.completed"
    };
    const result = SessionEventOperationSchema.parse(data);
    expect(result.mappedType).toBe("task.completed");
  });

  it("parses session_event with optional mappedType = task.interrupted", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.error",
      mappedType: "task.interrupted"
    };
    const result = SessionEventOperationSchema.parse(data);
    expect(result.mappedType).toBe("task.interrupted");
  });

  it("rejects session_event with invalid mappedType", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.created",
      mappedType: "invalid.type"
    };
    expect(() => SessionEventOperationSchema.parse(data)).toThrow();
  });

  it("parses session_event with custom payload", () => {
    const customPayload = { key1: "value1", key2: 42, key3: true };
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.created",
      payload: customPayload
    };
    const result = SessionEventOperationSchema.parse(data);
    expect(result.payload).toEqual(customPayload);
  });

  it("defaults payload to empty object when not provided", () => {
    const data = {
      operation: "session_event",
      sessionId: "session-456",
      eventType: "session.created"
    };
    const result = SessionEventOperationSchema.parse(data);
    expect(result.payload).toEqual({});
  });

  it("rejects session_event without sessionId", () => {
    const data = {
      operation: "session_event",
      eventType: "session.created"
    };
    expect(() => SessionEventOperationSchema.parse(data)).toThrow();
  });

  it("rejects session_event with empty sessionId", () => {
    const data = {
      operation: "session_event",
      sessionId: "",
      eventType: "session.created"
    };
    expect(() => SessionEventOperationSchema.parse(data)).toThrow();
  });
});

describe("PluginIngressPayloadSchema with new operations", () => {
  it("parses heartbeat operation in discriminated union", () => {
    const data = {
      requestId: "550e8400-e29b-41d4-a716-446655440000",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "session-789",
        uptimeSeconds: 7200
      }
    };
    const result = PluginIngressPayloadSchema.parse(data);
    expect(result.operation.operation).toBe("heartbeat");
    if (result.operation.operation !== "heartbeat") throw new Error("expected heartbeat");
    expect(result.operation.sessionId).toBe("session-789");
  });

  it("parses session_event operation in discriminated union", () => {
    const data = {
      requestId: "550e8400-e29b-41d4-a716-446655440001",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "session_event",
        sessionId: "session-789",
        eventType: "session.updated",
        mappedType: "task.completed"
      }
    };
    const result = PluginIngressPayloadSchema.parse(data);
    expect(result.operation.operation).toBe("session_event");
    if (result.operation.operation !== "session_event") throw new Error("expected session_event");
    expect(result.operation.eventType).toBe("session.updated");
    expect(result.operation.mappedType).toBe("task.completed");
  });

  it("rejects unknown operation type in discriminated union", () => {
    const data = {
      requestId: "550e8400-e29b-41d4-a716-446655440002",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "unknown_operation",
        someField: "value"
      }
    };
    expect(() => PluginIngressPayloadSchema.parse(data)).toThrow();
  });

  it("still parses register_plugin operation (regression test)", () => {
    const data = {
      requestId: "550e8400-e29b-41d4-a716-446655440003",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "register_plugin"
      }
    };
    const result = PluginIngressPayloadSchema.parse(data);
    expect(result.operation.operation).toBe("register_plugin");
  });

  it("accepts any non-empty requestId string", () => {
    const data = {
      requestId: "any-string-123",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "session-789",
        uptimeSeconds: 7200
      }
    };
    const result = PluginIngressPayloadSchema.parse(data);
    expect(result.requestId).toBe("any-string-123");
  });

  it("validates sentAt is valid datetime", () => {
    const data = {
      requestId: "550e8400-e29b-41d4-a716-446655440004",
      sentAt: "invalid-datetime",
      operation: {
        operation: "heartbeat",
        sessionId: "session-789",
        uptimeSeconds: 7200
      }
    };
    expect(() => PluginIngressPayloadSchema.parse(data)).toThrow();
  });

  it("validates requestId is non-empty string", () => {
    const data = {
      requestId: "",
      sentAt: "2026-03-27T12:00:00.000Z",
      operation: {
        operation: "heartbeat",
        sessionId: "session-789",
        uptimeSeconds: 7200
      }
    };
    expect(() => PluginIngressPayloadSchema.parse(data)).toThrow();
  });
});
