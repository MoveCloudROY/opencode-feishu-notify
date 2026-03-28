import { z } from "zod";

import type { V1DomainEvent } from "@feishu-opencode/shared";

import { resolveBridgeSharedSecret } from "../config.js";
import type {
  AwaitHumanReplyBridgeClient,
  AwaitHumanReplyPollResult
} from "../tools/await-human-reply.js";
import {
  createBridgePublisher,
  DEFAULT_BRIDGE_INGRESS_URL
} from "./bridge-publisher.js";
import { createSignedBridgeTransport } from "./transport.js";

const AwaitHumanReplyPollResultSchema = z.union([
  z.object({
    status: z.literal("pending")
  }),
  z.object({
    status: z.literal("success"),
    reply: z.object({
      sourceEventType: z.union([
        z.literal("im.message.receive_v1"),
        z.literal("card.action.trigger")
      ]),
      dedupeKey: z.string().min(1),
      openId: z.string().min(1),
      taskId: z.string().min(1),
      correlationId: z.string().min(1),
      receivedAt: z.string().datetime(),
      messageId: z.string().min(1).optional(),
      actionTag: z.string().min(1).optional(),
      replyText: z.string().min(1).optional(),
      body: z.record(z.string(), z.unknown())
    })
  }),
  z.object({
    status: z.literal("expired"),
    reason: z.union([z.literal("binding_expired"), z.literal("binding_not_active")])
  }),
  z.object({
    status: z.literal("rejected"),
    reason: z.union([
      z.literal("duplicate_reply"),
      z.literal("stale_no_active_binding"),
      z.literal("stale_binding_expired"),
      z.literal("stale_correlation_mismatch"),
      z.literal("ambiguous_multiple_active_bindings"),
      z.literal("ambiguous_anchor_mapping")
    ]),
    continueWaiting: z.boolean()
  })
]);

type BridgeWaitClientDependencies = {
  bridgeIngressUrl?: string;
  bridgeSharedSecret?: string;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  requestIdFactory?: () => string;
};

const parsePollResponse = async (response: Response): Promise<AwaitHumanReplyPollResult> => {
  const payload = (await response.json()) as unknown;
  const parsed = z
    .object({
      requestId: z.string().min(1),
      result: AwaitHumanReplyPollResultSchema
    })
    .parse(payload);

  return parsed.result as AwaitHumanReplyPollResult;
};

export const createBridgeWaitClient = (
  deps: BridgeWaitClientDependencies
): AwaitHumanReplyBridgeClient => {
  const bridgeIngressUrl = deps.bridgeIngressUrl ?? DEFAULT_BRIDGE_INGRESS_URL;
  const bridgeSharedSecret = resolveBridgeSharedSecret({
    bridgeSharedSecret: deps.bridgeSharedSecret,
    env: deps.env ?? process.env
  });

  const transport = createSignedBridgeTransport({
    bridgeIngressUrl,
    bridgeSharedSecret,
    fetchImpl: deps.fetchImpl,
    now: deps.now,
    requestIdFactory: deps.requestIdFactory
  });

  const bridgePublisher = createBridgePublisher({
    bridgeIngressUrl,
    bridgeSharedSecret,
    fetchImpl: deps.fetchImpl,
    now: deps.now,
    requestIdFactory: deps.requestIdFactory
  });

  return {
    upsertAwaitingBinding: async (input: {
      correlationId: string;
      taskId: string;
      openId: string;
      createdAt: string;
      expiresAt: string;
    }) => {
      const response = await transport.postOperation({
        operation: {
          operation: "upsert_binding",
          binding: {
            ...input,
            state: "awaiting_human_reply" as const
          }
        }
      });

      if (response.status !== 202) {
        throw new Error(`Bridge ingress rejected binding operation: status=${response.status}`);
      }
    },

    publishAwaitingHumanReplyEvent: async (event: V1DomainEvent) => {
      const result = await bridgePublisher.publish(event);
      if (!result.published) {
        throw new Error(`Bridge publisher rejected awaiting event: ${result.reason}`);
      }
    },

    pollReply: async (input: {
      openId: string;
      correlationId: string;
      nowIso: string;
    }) => {
      const response = await transport.postOperation({
        operation: {
          operation: "poll_resolved_reply",
          openId: input.openId,
          correlationId: input.correlationId,
          nowIso: input.nowIso
        }
      });

      if (response.status !== 200) {
        throw new Error(`Bridge poll operation failed: status=${response.status}`);
      }

      return parsePollResponse(response);
    }
  };
};

export const createBridgeAwaitHumanReplyClient = createBridgeWaitClient;

export const pollBridgeReply = async (
  client: AwaitHumanReplyBridgeClient,
  input: {
    openId: string;
    correlationId: string;
    nowIso: string;
  }
): Promise<AwaitHumanReplyPollResult> => {
  return client.pollReply(input);
};
