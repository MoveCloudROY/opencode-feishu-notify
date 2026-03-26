import { WSClient } from "@larksuiteoapi/node-sdk";

import type { BridgeFeishuConfig } from "../../config/schema.js";
import type { BridgeLogger } from "../../logger.js";
import type { LongConnectionAckResponse, LongConnectionInboundEnvelope, LongConnectionInboundHandler, LongConnectionRuntime } from "./runtime.js";

const noopHandler: LongConnectionInboundHandler = async () => {};
const signature = "feishu-long-connection";
const legacyDebug = process.env["FEISHU_RUNTIME_DEBUG"] === "1";

const MESSAGE_TYPE_EVENT = "event";
const MESSAGE_TYPE_CARD = "card";
const HEADER_KEY_TYPE = "type";
const HEADER_KEY_MESSAGE_ID = "message_id";
const HEADER_KEY_SUM = "sum";
const HEADER_KEY_SEQ = "seq";
const HEADER_KEY_TRACE_ID = "trace_id";
const HEADER_KEY_BIZ_RT = "biz_rt";

type WsHeader = {
  key: string;
  value: string;
};

type WsFrame = {
  headers: WsHeader[];
  service: number;
  method: number;
  SeqID: number;
  LogID: number;
  payload?: Uint8Array;
};

type WsMessagePart = {
  message_id: string;
  sum: number;
  seq: number;
  trace_id: string;
  data?: Uint8Array;
};

type WsDataCache = {
  mergeData: (part: WsMessagePart) => unknown | null;
};

type WsClientInternals = {
  reConnect: (isStart?: boolean) => Promise<void>;
  handleEventData: (frame: WsFrame) => Promise<void>;
  dataCache: WsDataCache;
  sendMessage: (frame: WsFrame) => void;
  close: (params: { force: boolean }) => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

const headersToMap = (headers: WsHeader[]): Map<string, string> => {
  const mapped = new Map<string, string>();
  for (const header of headers) {
    mapped.set(header.key, header.value);
  }

  return mapped;
};

const pickIngressId = (payload: unknown, sequence: number): string => {
  if (!isRecord(payload)) {
    return `feishu-ingress-${Date.now()}-${sequence}`;
  }

  const header = payload.header;
  if (isRecord(header)) {
    const eventId = header.event_id;
    if (typeof eventId === "string" && eventId.length > 0) {
      return eventId;
    }
  }

  const event = payload.event;
  if (isRecord(event)) {
    const message = event.message;
    if (isRecord(message)) {
      const messageId = message.message_id;
      if (typeof messageId === "string" && messageId.length > 0) {
        return messageId;
      }
    }
  }

  return `feishu-ingress-${Date.now()}-${sequence}`;
};

const parsePositiveNumber = (raw: string | undefined): number | null => {
  if (!raw) {
    return null;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
};

class FeishuLongConnectionRuntime implements LongConnectionRuntime {
  private readonly config: BridgeFeishuConfig;
  private readonly logger: BridgeLogger | null;
  private handler: LongConnectionInboundHandler = noopHandler;
  private wsClient: WsClientInternals | null = null;
  private ingressSequence = 0;

  public constructor(config: BridgeFeishuConfig, logger?: BridgeLogger) {
    this.config = config;
    this.logger = logger ?? null;
  }

  public setInboundHandler(handler: LongConnectionInboundHandler): void {
    this.handler = handler;
  }

  public async start(): Promise<void> {
    if (this.wsClient) {
      return;
    }

    const raw = new WSClient({
      appId: this.config.BRIDGE_FEISHU_APP_ID,
      appSecret: this.config.BRIDGE_FEISHU_APP_SECRET
    });
    const client: WsClientInternals = raw as unknown as WsClientInternals;

    client.handleEventData = this.createInboundFrameHandler(client);
    this.wsClient = client;

    try {
      await client.reConnect(true);
      this.logger?.info({ event: "ws_connected", appId: this.config.BRIDGE_FEISHU_APP_ID }, "feishu-runtime: WebSocket connected");
    } catch (error) {
      this.wsClient = null;
      throw error;
    }
  }

  public async stop(): Promise<void> {
    if (this.wsClient) {
      this.logger?.info({ event: "ws_disconnected" }, "feishu-runtime: WebSocket disconnected");
    }
    this.wsClient?.close({ force: true });
    this.wsClient = null;
  }

  private createInboundFrameHandler(client: WsClientInternals): (frame: WsFrame) => Promise<void> {
    return async (frame) => {
      const headers = headersToMap(frame.headers);
      const messageType = headers.get(HEADER_KEY_TYPE);
      if (legacyDebug) { process.stderr.write(`[feishu-runtime] inbound frame: type=${messageType ?? '(none)'} method=${frame.method}\n`); }
      this.logger?.debug({ event: "ws_frame_received", messageType: messageType ?? null, method: frame.method }, "feishu-runtime: inbound frame");
      if (messageType !== MESSAGE_TYPE_EVENT && messageType !== MESSAGE_TYPE_CARD) {
        return;
      }

      const messageId = headers.get(HEADER_KEY_MESSAGE_ID);
      const traceId = headers.get(HEADER_KEY_TRACE_ID);
      const sum = parsePositiveNumber(headers.get(HEADER_KEY_SUM));
      const seq = parsePositiveNumber(headers.get(HEADER_KEY_SEQ));
      if (!messageId || !traceId || sum === null || seq === null) {
        return;
      }

      const mergedPayload = client.dataCache.mergeData({
        message_id: messageId,
        sum,
        seq,
        trace_id: traceId,
        data: frame.payload
      });
      if (mergedPayload === null) {
        return;
      }
      if (legacyDebug) { process.stderr.write(`[feishu-runtime] merged payload: ${JSON.stringify(mergedPayload, null, 2)}\n`); }
      this.logger?.debug({ event: "ws_payload_merged", traceId: traceId ?? null, messageId: messageId ?? null }, "feishu-runtime: payload merged");

      const receivedAt = new Date().toISOString();
      const envelope: LongConnectionInboundEnvelope = {
        ingressId: pickIngressId(mergedPayload, ++this.ingressSequence),
        receivedAt,
        signature,
        payload: mergedPayload,
        ack: () => {}
      };

      const startedAt = Date.now();
      let responseCode = 200;
      let ackResponse: LongConnectionAckResponse | void = undefined;
      try {
        ackResponse = await this.handler(envelope);
      } catch {
        responseCode = 500;
      }

      const ackBody: Record<string, unknown> = { code: responseCode };
      if (ackResponse?.data !== undefined) {
        ackBody.data = Buffer.from(JSON.stringify(ackResponse.data)).toString("base64");
      }
      const ackPayload = new TextEncoder().encode(JSON.stringify(ackBody));
      client.sendMessage({
        ...frame,
        headers: [
          ...frame.headers,
          {
            key: HEADER_KEY_BIZ_RT,
            value: String(Math.max(0, Date.now() - startedAt))
          }
        ],
        payload: ackPayload
      });
    };
  }
}

export const createFeishuLongConnectionRuntime = (
  config: BridgeFeishuConfig,
  logger?: BridgeLogger
): LongConnectionRuntime => new FeishuLongConnectionRuntime(config, logger);
