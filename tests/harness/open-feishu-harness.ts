import {
  computePluginIngressSignature,
  createPluginIngressHandler,
  type PluginIngressDependencies,
  type PluginIngressPayload
} from "../../packages/feishu-bridge/src/server/plugin-ingress/index.js";
import {
  mapObservationToV1DomainEvent,
  type OpenCodeLifecycleObservation
} from "../../packages/shared/src/v1/state-mapping.js";
import type { InboundFeishuEvent, V1DomainEvent } from "../../packages/shared/src/v1/contracts.js";

type HarnessRepositories = PluginIngressDependencies["repositories"];
type BindingOperationInput = Parameters<HarnessRepositories["upsertBinding"]>[0];
type InboundOperationInput = Parameters<HarnessRepositories["upsertInboundEvent"]>[0];
type OutboundOperationInput = Parameters<HarnessRepositories["insertOutboundDelivery"]>[0];

export type OutboundApiOutcome =
  | {
      kind: "success";
      messageId: string;
    }
  | {
      kind: "retryable_failure";
      code: number;
      message: string;
    };

export type OutboundDispatchResult = {
  deliveryId: string;
  dedupeKey: string;
  state: "delivered" | "failed";
  attemptCount: number;
  retryableFailure: boolean;
  messageId?: string;
  nextRetryAt?: string;
  lastError?: string;
};

type HarnessOptions = {
  nowMs: number;
  sentAt: string;
  inboundExpiry: string;
  outboundExpiry: string;
  hmacSecret?: string;
};

class InMemoryBridgeRepositories {
  public readonly bindings: BindingOperationInput[] = [];
  public readonly outboundDeliveries: OutboundOperationInput[] = [];
  public readonly inboundDeliveries: InboundOperationInput[] = [];
  public readonly inboundAttempts: Array<{ dedupeKey: string; inserted: boolean }> = [];

  private readonly bindingByCorrelationId = new Map<string, BindingOperationInput>();
  private readonly outboundByDedupeKey = new Map<string, OutboundOperationInput>();
  private readonly inboundByDedupeKey = new Map<string, InboundOperationInput>();

  public upsertBinding = (binding: BindingOperationInput): void => {
    this.bindingByCorrelationId.set(binding.correlationId, binding);
    this.bindings.splice(0, this.bindings.length, ...this.bindingByCorrelationId.values());
  };

  public insertOutboundDelivery = (delivery: OutboundOperationInput): boolean => {
    const inserted = !this.outboundByDedupeKey.has(delivery.dedupeKey);
    if (inserted) {
      this.outboundByDedupeKey.set(delivery.dedupeKey, delivery);
      this.outboundDeliveries.push(delivery);
    }

    return inserted;
  };

  public upsertInboundEvent = (entry: InboundOperationInput): boolean => {
    const inserted = !this.inboundByDedupeKey.has(entry.dedupeKey);

    if (inserted) {
      this.inboundByDedupeKey.set(entry.dedupeKey, entry);
      this.inboundDeliveries.push(entry);
    }

    this.inboundAttempts.push({ dedupeKey: entry.dedupeKey, inserted });
    return inserted;
  };
}

class DeterministicFeishuApi {
  private readonly outcomes: OutboundApiOutcome[];
  private autoMessageIdCounter = 0;

  public constructor(outcomes: readonly OutboundApiOutcome[]) {
    this.outcomes = [...outcomes];
  }

  public send(): OutboundApiOutcome {
    const configured = this.outcomes.shift();
    if (configured) {
      return configured;
    }

    this.autoMessageIdCounter += 1;
    return {
      kind: "success",
      messageId: `om_auto_${this.autoMessageIdCounter}`
    };
  }
}

export class OpenFeishuHarness {
  public readonly repositories = new InMemoryBridgeRepositories();

  private readonly options: HarnessOptions;
  private readonly handler: ReturnType<typeof createPluginIngressHandler>;
  private readonly feishuApi: DeterministicFeishuApi;
  private requestCounter = 0;

  public constructor(options: HarnessOptions, outboundOutcomes: readonly OutboundApiOutcome[]) {
    this.options = options;
    this.feishuApi = new DeterministicFeishuApi(outboundOutcomes);
    this.handler = createPluginIngressHandler({
      config: {
        BRIDGE_PLUGIN_SHARED_SECRET: options.hmacSecret ?? "harness-shared-secret",
        BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS: 300
      },
      repositories: this.repositories,
      now: () => options.nowMs
    });
  }

  public async replayOpenCodeLifecycle(
    observations: readonly OpenCodeLifecycleObservation[]
  ): Promise<V1DomainEvent[]> {
    const mappedEvents = observations.map((observation) => mapObservationToV1DomainEvent(observation));

    for (const [index, event] of mappedEvents.entries()) {
      if (event.type === "task.awaiting_human_reply" && event.correlationId) {
        await this.submitPluginOperation({
          operation: "upsert_binding",
          binding: {
            correlationId: event.correlationId,
            taskId: event.taskId,
            openId: event.openId,
            state: "awaiting_human_reply",
            createdAt: event.occurredAt,
            expiresAt: this.options.inboundExpiry
          }
        });
      }

      await this.submitPluginOperation({
        operation: "record_outbound_delivery",
        outboundDelivery: {
          deliveryId: `delivery-${event.taskId}-${index}`,
          dedupeKey: `event:${event.type}:${event.taskId}`,
          eventType: event.type,
          taskId: event.taskId,
          openId: event.openId,
          correlationId: event.correlationId,
          state: "pending",
          attemptCount: 0,
          payload: event.payload,
          createdAt: event.occurredAt,
          expiresAt: this.options.outboundExpiry
        }
      });
    }

    return mappedEvents;
  }

  public async replayFeishuInboundEvents(
    events: readonly InboundFeishuEvent[],
    options?: { duplicateEventIndexes?: readonly number[] }
  ): Promise<void> {
    const duplicateIndexes = new Set(options?.duplicateEventIndexes ?? []);

    for (const [index, event] of events.entries()) {
      const dedupeKey = this.getInboundDedupeKey(event);

      await this.submitPluginOperation({
        operation: "record_inbound_event",
        ingressId: `ingress-${index}-primary`,
        dedupeKey,
        expiresAt: this.options.inboundExpiry,
        inboundEvent: event
      });

      if (duplicateIndexes.has(index)) {
        await this.submitPluginOperation({
          operation: "record_inbound_event",
          ingressId: `ingress-${index}-duplicate`,
          dedupeKey,
          expiresAt: this.options.inboundExpiry,
          inboundEvent: event
        });
      }
    }
  }

  public dispatchOutboundToFeishu(): OutboundDispatchResult[] {
    return this.repositories.outboundDeliveries.map((delivery) => {
      const outcome = this.feishuApi.send();
      if (outcome.kind === "success") {
        return {
          deliveryId: delivery.deliveryId,
          dedupeKey: delivery.dedupeKey,
          state: "delivered",
          attemptCount: delivery.attemptCount + 1,
          retryableFailure: false,
          messageId: outcome.messageId
        };
      }

      return {
        deliveryId: delivery.deliveryId,
        dedupeKey: delivery.dedupeKey,
        state: "failed",
        attemptCount: delivery.attemptCount + 1,
        retryableFailure: true,
        nextRetryAt: this.options.outboundExpiry,
        lastError: `retryable:${outcome.code}:${outcome.message}`
      };
    });
  }

  private async submitPluginOperation(operation: PluginIngressPayload["operation"]): Promise<void> {
    this.requestCounter += 1;
    const payload: PluginIngressPayload = {
      requestId: `harness-request-${this.requestCounter}`,
      sentAt: this.options.sentAt,
      operation
    };
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(this.options.nowMs / 1000));
    const signature = computePluginIngressSignature(
      this.options.hmacSecret ?? "harness-shared-secret",
      timestamp,
      body
    );

    const response = await this.handler(
      new Request("https://harness.local/plugin-ingress", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-feishu-plugin-timestamp": timestamp,
          "x-feishu-plugin-signature": signature
        },
        body
      })
    );

    if (response.status !== 202) {
      throw new Error(`Harness ingress rejected operation ${operation.operation} with ${response.status}`);
    }
  }

  private getInboundDedupeKey(event: InboundFeishuEvent): string {
    if (event.messageId) {
      return `message:${event.messageId}`;
    }

    return `action:${event.openId}:${event.actionTag ?? "missing_action_tag"}`;
  }
}
