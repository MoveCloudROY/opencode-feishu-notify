import { ZodError } from "zod";

import type { BridgeConfig } from "../../config/index.js";
import type { SqliteBridgeRepositories } from "../../db/repositories.js";
import type { BridgeReplyResolutionRuntime } from "../../services/reply-resolution/index.js";
import type { BridgeLogger } from "../../logger.js";
import { verifyPluginIngressSignature, isSignatureWithinTolerance } from "./auth.js";
import { PluginIngressPayloadSchema } from "./schema.js";

const TIMESTAMP_HEADER = "x-feishu-plugin-timestamp";
const SIGNATURE_HEADER = "x-feishu-plugin-signature";

export type PluginIngressDependencies = {
  config: Pick<BridgeConfig, "BRIDGE_PLUGIN_SHARED_SECRET" | "BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS">;
  repositories: Pick<
    SqliteBridgeRepositories,
    "upsertBinding" | "upsertInboundEvent" | "insertOutboundDelivery"
  >;
  replyResolution?: Pick<BridgeReplyResolutionRuntime, "pollResolvedReply">;
  now?: () => number;
  logger?: BridgeLogger;
};

const errorResponse = (status: number, message: string): Response => {
  return Response.json({ error: message }, { status });
};

export const createPluginIngressHandler = (deps: PluginIngressDependencies) => {
  const now = deps.now ?? Date.now;
  const log = deps.logger;

  return async (request: Request): Promise<Response> => {
    const timestamp = request.headers.get(TIMESTAMP_HEADER);
    const signature = request.headers.get(SIGNATURE_HEADER);

    if (!timestamp || !signature) {
      return errorResponse(401, "Missing ingress authentication headers");
    }

    const rawBody = await request.text();

    if (
      !isSignatureWithinTolerance(
        timestamp,
        now(),
        deps.config.BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS
      )
    ) {
      log?.warn({ op: "plugin_ingress", event: "timestamp_out_of_window" }, "plugin ingress: timestamp outside tolerance window");
      return errorResponse(401, "Ingress signature timestamp outside allowed window");
    }

    if (
      !verifyPluginIngressSignature(
        deps.config.BRIDGE_PLUGIN_SHARED_SECRET,
        timestamp,
        rawBody,
        signature
      )
    ) {
      log?.warn({ op: "plugin_ingress", event: "invalid_signature" }, "plugin ingress: invalid signature");
      return errorResponse(401, "Invalid ingress signature");
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return errorResponse(400, "Invalid JSON payload");
    }

    try {
      const parsed = PluginIngressPayloadSchema.parse(payload);
      const requestLog = log?.child({ traceId: parsed.requestId, op: parsed.operation.operation });
      requestLog?.debug({ event: "plugin_request_received", requestId: parsed.requestId }, `plugin ingress: ${parsed.operation.operation}`);

      if (parsed.operation.operation === "upsert_binding") {
        deps.repositories.upsertBinding(parsed.operation.binding);
      }

      if (parsed.operation.operation === "record_outbound_delivery") {
        deps.repositories.insertOutboundDelivery(parsed.operation.outboundDelivery);
      }

      if (parsed.operation.operation === "record_inbound_event") {
        deps.repositories.upsertInboundEvent({
          ingressId: parsed.operation.ingressId,
          dedupeKey: parsed.operation.dedupeKey,
          eventType: parsed.operation.inboundEvent.eventType,
          openId: parsed.operation.inboundEvent.openId,
          receivedAt: parsed.operation.inboundEvent.receivedAt,
          messageId: parsed.operation.inboundEvent.messageId,
          actionTag: parsed.operation.inboundEvent.actionTag,
          signature,
          payload: parsed.operation.inboundEvent.body,
          expiresAt: parsed.operation.expiresAt,
          createdAt: parsed.sentAt
        });
      }

      if (parsed.operation.operation === "poll_resolved_reply") {
        if (!deps.replyResolution) {
          return errorResponse(503, "Reply resolution runtime unavailable");
        }

        const polled = deps.replyResolution.pollResolvedReply({
          openId: parsed.operation.openId,
          correlationId: parsed.operation.correlationId,
          nowIso: parsed.operation.nowIso
        });

        const pollResult =
          polled.status === "rejected"
            ? {
                status: "rejected" as const,
                reason: polled.rejection.reason,
                continueWaiting: polled.rejection.continueWaiting
              }
            : polled;

        requestLog?.debug({ event: "poll_reply_result", status: pollResult.status }, "plugin ingress: poll_resolved_reply result");
        return Response.json({ requestId: parsed.requestId, result: pollResult }, { status: 200 });
      }

      if (parsed.operation.operation === "register_plugin") {
        requestLog?.info({ event: "plugin_connected" }, "plugin ingress: plugin registered");
        return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
      }

      if (parsed.operation.operation === "heartbeat") {
        requestLog?.debug({ event: "plugin_heartbeat", sessionId: parsed.operation.sessionId, uptimeSeconds: parsed.operation.uptimeSeconds }, "plugin ingress: heartbeat");
        return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
      }

      if (parsed.operation.operation === "session_event") {
        const isSignificantEvent =
          parsed.operation.mappedType !== undefined ||
          parsed.operation.eventType === "question.asked" ||
          parsed.operation.eventType === "permission.asked";
        const logEvent = { event: "plugin_session_event", sessionId: parsed.operation.sessionId, eventType: parsed.operation.eventType, mappedType: parsed.operation.mappedType };
        if (isSignificantEvent) {
          requestLog?.info(logEvent, "plugin ingress: session event");
        } else {
          requestLog?.debug(logEvent, "plugin ingress: session event");
        }
        return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
      }

      return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
    } catch (error) {
      if (error instanceof ZodError) {
        log?.warn({ op: "plugin_ingress", event: "schema_validation_failed" }, "plugin ingress: payload schema validation failed");
        return errorResponse(400, "Ingress payload schema validation failed");
      }

      throw error;
    }
  };
};
