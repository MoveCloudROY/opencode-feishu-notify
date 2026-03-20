import { ZodError } from "zod";

import type { BridgeConfig } from "../../config/index.js";
import type { SqliteBridgeRepositories } from "../../db/repositories.js";
import type { BridgeReplyResolutionRuntime } from "../../services/reply-resolution/index.js";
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
};

const errorResponse = (status: number, message: string): Response => {
  return Response.json({ error: message }, { status });
};

export const createPluginIngressHandler = (deps: PluginIngressDependencies) => {
  const now = deps.now ?? Date.now;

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

        return Response.json({ requestId: parsed.requestId, result: pollResult }, { status: 200 });
      }

      return Response.json({ requestId: parsed.requestId, accepted: true }, { status: 202 });
    } catch (error) {
      if (error instanceof ZodError) {
        return errorResponse(400, "Ingress payload schema validation failed");
      }

      throw error;
    }
  };
};
