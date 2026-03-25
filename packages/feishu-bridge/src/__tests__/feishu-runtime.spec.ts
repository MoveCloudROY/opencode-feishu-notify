import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MockFrame = {
  headers: Array<{ key: string; value: string }>;
  service: number;
  method: number;
  SeqID: number;
  LogID: number;
  payload?: Uint8Array;
};

type MockMessagePart = {
  message_id: string;
  sum: number;
  seq: number;
  trace_id: string;
  data?: Uint8Array;
};

type MockWSClientInstance = {
  close: ReturnType<typeof vi.fn>;
  sendMessage: ReturnType<typeof vi.fn>;
  reConnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  dataCache: {
    mergeData: ReturnType<typeof vi.fn>;
  };
  handleEventData: ReturnType<typeof vi.fn>;
};

type MockState = {
  instances: MockWSClientInstance[];
  reconnectImpl: () => Promise<void>;
};

const mockState = vi.hoisted<MockState>(() => ({
  instances: [],
  reconnectImpl: async () => {}
}));

vi.mock("@larksuiteoapi/node-sdk", () => {
  class MockEventDispatcher {
    public register(): this {
      return this;
    }
  }

  class MockWSClient {
    public readonly close = vi.fn((_params?: { force?: boolean }) => {});
    public readonly sendMessage = vi.fn((_frame: MockFrame) => {});
    public readonly reConnect = vi.fn(async (_isStart?: boolean) => mockState.reconnectImpl());
    public readonly start = vi.fn(async (_params: { eventDispatcher: MockEventDispatcher }) => {});
    public readonly dataCache = {
      mergeData: vi.fn((part: MockMessagePart) => {
        if (!part.data) {
          return null;
        }

        const payload = new TextDecoder().decode(part.data);
        return JSON.parse(payload) as unknown;
      })
    };

    public handleEventData = vi.fn(async (_data: MockFrame) => {});

    public constructor() {
      mockState.instances.push(this as unknown as MockWSClientInstance);
    }
  }

  return {
    EventDispatcher: MockEventDispatcher,
    WSClient: MockWSClient
  };
});

import { createFeishuLongConnectionRuntime } from "../runtime/long-connection/feishu-runtime.js";

const config = {
  BRIDGE_FEISHU_APP_ID: "cli_app_id",
  BRIDGE_FEISHU_APP_SECRET: "cli_app_secret"
} as const;

describe("createFeishuLongConnectionRuntime", () => {
  beforeEach(() => {
    mockState.instances = [];
    mockState.reconnectImpl = async () => {};
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("start() awaits ws/v1 readiness via reConnect(true)", async () => {
    let releaseReconnect: (() => void) | undefined;
    mockState.reconnectImpl = () =>
      new Promise<void>((resolve) => {
        releaseReconnect = resolve;
      });

    const runtime = createFeishuLongConnectionRuntime(config);
    let resolved = false;
    const startPromise = runtime.start().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(mockState.instances).toHaveLength(1);
    expect(mockState.instances[0]?.reConnect).toHaveBeenCalledWith(true);
    expect(resolved).toBe(false);

    releaseReconnect?.();
    await startPromise;
    expect(resolved).toBe(true);
  });

  it("maps event frames to inbound envelopes and ACKs", async () => {
    const runtime = createFeishuLongConnectionRuntime(config);
    let capturedEnvelope: unknown;
    const handler = vi.fn(async (envelope: unknown) => {
      capturedEnvelope = envelope;
    });
    runtime.setInboundHandler(handler);
    await runtime.start();

    const client = mockState.instances[0];
    const payload = {
      schema: "2.0",
      header: { event_type: "im.message.receive_v1", event_id: "evt_1" },
      event: {
        message: { message_id: "om_1", content: '{"text":"hello"}' },
        sender: { sender_id: { open_id: "ou_1" } }
      }
    };

    await client?.handleEventData({
      headers: [
        { key: "type", value: "event" },
        { key: "message_id", value: "msg_1" },
        { key: "sum", value: "1" },
        { key: "seq", value: "0" },
        { key: "trace_id", value: "trace_1" }
      ],
      service: 1,
      method: 1,
      SeqID: 1,
      LogID: 1,
      payload: new TextEncoder().encode(JSON.stringify(payload))
    });

    expect(handler).toHaveBeenCalledTimes(1);
    const envelope = capturedEnvelope as {
      ingressId: string;
      signature: string;
      payload: unknown;
      ack: () => Promise<void> | void;
    };
    expect(envelope).toMatchObject({
      ingressId: "evt_1",
      signature: "feishu-long-connection",
      payload
    });
    await Promise.resolve(envelope.ack());

    expect(client?.sendMessage).toHaveBeenCalledTimes(1);
    const ackFrame = client?.sendMessage.mock.calls[0]?.[0] as MockFrame;
    const ackPayload = JSON.parse(new TextDecoder().decode(ackFrame.payload)) as { code: number };
    expect(ackPayload.code).toBe(200);
  });

  it("handles card frames (type=card) and forwards card.action.trigger payload", async () => {
    const runtime = createFeishuLongConnectionRuntime(config);
    let capturedEnvelope: unknown;
    const handler = vi.fn(async (envelope: unknown) => {
      capturedEnvelope = envelope;
    });
    runtime.setInboundHandler(handler);
    await runtime.start();

    const client = mockState.instances[0];
    const payload = {
      schema: "2.0",
      header: { event_type: "card.action.trigger", event_id: "card_evt_1" },
      event: {
        open_id: "ou_card_1",
        action: {
          tag: "approve",
          value: { text: "Ship it" }
        },
        context: {
          open_message_id: "om_card_1"
        }
      }
    };

    await client?.handleEventData({
      headers: [
        { key: "type", value: "card" },
        { key: "message_id", value: "msg_card_1" },
        { key: "sum", value: "1" },
        { key: "seq", value: "0" },
        { key: "trace_id", value: "trace_card_1" }
      ],
      service: 1,
      method: 1,
      SeqID: 1,
      LogID: 1,
      payload: new TextEncoder().encode(JSON.stringify(payload))
    });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(capturedEnvelope).toMatchObject({
      ingressId: "card_evt_1",
      signature: "feishu-long-connection",
      payload
    });
    expect(client?.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("stops connection with force close", async () => {
    const runtime = createFeishuLongConnectionRuntime(config);
    await runtime.start();

    const client = mockState.instances[0];
    await runtime.stop();

    expect(client?.close).toHaveBeenCalledWith({ force: true });
  });
});
