import type { BridgeFeishuConfig } from "../../config/schema.js";
import type { LongConnectionInboundEnvelope, LongConnectionInboundHandler, LongConnectionRuntime } from "./runtime.js";
import { createRequire } from "node:module";

type WebSocketLike = {
  onopen: (() => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close: () => void;
};

type WebSocketFactory = (url: string) => WebSocketLike;

const noopHandler: LongConnectionInboundHandler = async () => {};
const reconnectDelayMs = 5000;
const maxReconnectAttempts = 5;
const signature = "feishu-long-connection";

const buildLongConnectionUrl = (config: BridgeFeishuConfig): string => {
  const query = new URLSearchParams({
    app_id: config.BRIDGE_FEISHU_APP_ID,
    app_secret: config.BRIDGE_FEISHU_APP_SECRET
  });
  return `wss://open.feishu.cn/open-apis/ws/v1?${query.toString()}`;
};

const resolveWebSocketFactory = (): WebSocketFactory => {
  const nativeWebSocketCtor = (globalThis as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;

  if (nativeWebSocketCtor) {
    return (url) => new nativeWebSocketCtor(url);
  }

  try {
    const require = createRequire(import.meta.url);
    const wsModule = require("ws") as
      | { WebSocket?: new (url: string) => WebSocketLike }
      | (new (url: string) => WebSocketLike);
    const wsWebSocketCtor = typeof wsModule === "function" ? wsModule : wsModule.WebSocket;

    if (!wsWebSocketCtor) {
      throw new Error("WebSocket runtime is unavailable for Feishu long connection. Install the 'ws' package.");
    }

    return (url) => new wsWebSocketCtor(url);
  } catch {
    throw new Error("WebSocket runtime is unavailable for Feishu long connection. Install the 'ws' package.");
  }
};

const tryParsePayload = (data: unknown): Record<string, unknown> | null => {
  if (typeof data === "string") {
    try {
      const parsed = JSON.parse(data);
      return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
};

const pickIngressId = (payload: Record<string, unknown>, sequence: number): string => {
  const header = payload.header;
  if (typeof header === "object" && header !== null) {
    const eventId = (header as { event_id?: unknown }).event_id;
    if (typeof eventId === "string" && eventId.length > 0) {
      return eventId;
    }
  }

  const event = payload.event;
  if (typeof event === "object" && event !== null) {
    const message = (event as { message?: unknown }).message;
    if (typeof message === "object" && message !== null) {
      const messageId = (message as { message_id?: unknown }).message_id;
      if (typeof messageId === "string" && messageId.length > 0) {
        return messageId;
      }
    }
  }

  return `feishu-ingress-${Date.now()}-${sequence}`;
};

class FeishuLongConnectionRuntime implements LongConnectionRuntime {
  private readonly socketFactory: WebSocketFactory;
  private readonly url: string;
  private handler: LongConnectionInboundHandler = noopHandler;
  private running = false;
  private socket: WebSocketLike | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private ingressSequence = 0;

  public constructor(config: BridgeFeishuConfig, socketFactory: WebSocketFactory = resolveWebSocketFactory()) {
    this.url = buildLongConnectionUrl(config);
    this.socketFactory = socketFactory;
  }

  public setInboundHandler(handler: LongConnectionInboundHandler): void {
    this.handler = handler;
  }

  public start(): Promise<void> {
    if (this.running) {
      return Promise.resolve();
    }

    this.running = true;
    this.reconnectAttempts = 0;
    return new Promise<void>((resolve) => {
      this.connect(resolve);
    });
  }

  public async stop(): Promise<void> {
    this.running = false;
    this.clearReconnectTimer();
    this.detachAndCloseSocket();
  }

  private connect(onOpen?: () => void): void {
    if (!this.running) {
      return;
    }

    this.detachAndCloseSocket();
    const socket = this.socketFactory(this.url);
    this.socket = socket;

    socket.onopen = () => {
      this.reconnectAttempts = 0;
      this.clearReconnectTimer();
      onOpen?.();
    };

    socket.onmessage = (event) => {
      const payload = tryParsePayload(event.data);
      if (!payload) {
        return;
      }

      const envelope: LongConnectionInboundEnvelope = {
        ingressId: pickIngressId(payload, ++this.ingressSequence),
        receivedAt: new Date().toISOString(),
        signature,
        payload,
        ack: () => {}
      };

      void this.handler(envelope).catch(() => {});
    };

    const onDisconnect = () => {
      this.scheduleReconnect();
    };

    socket.onclose = onDisconnect;
    socket.onerror = onDisconnect;
  }

  private scheduleReconnect(): void {
    if (!this.running || this.reconnectTimer !== null) {
      return;
    }

    if (this.reconnectAttempts >= maxReconnectAttempts) {
      return;
    }

    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, reconnectDelayMs);
  }

  private detachAndCloseSocket(): void {
    if (!this.socket) {
      return;
    }

    this.socket.onopen = null;
    this.socket.onmessage = null;
    this.socket.onclose = null;
    this.socket.onerror = null;
    this.socket.close();
    this.socket = null;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export const createFeishuLongConnectionRuntime = (
  config: BridgeFeishuConfig
): LongConnectionRuntime => new FeishuLongConnectionRuntime(config);
