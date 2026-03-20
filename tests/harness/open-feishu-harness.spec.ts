import { describe, expect, it } from "vitest";

import { EXPECTED_V1_DOMAIN_EVENT_FIXTURES } from "../../packages/shared/src/v1/fixtures.js";

import {
  DUPLICATE_CALLBACK_DELIVERY_PLAN,
  FEISHU_HARNESS_INBOUND_EVENTS,
  HARNESS_CLOCK,
  OPENCODE_HARNESS_OBSERVATIONS,
  OUTBOUND_API_OUTCOME_FIXTURE
} from "../fixtures/open-feishu-harness.js";
import { OpenFeishuHarness } from "./open-feishu-harness.js";

describe("OpenFeishuHarness", () => {
  it("replays OpenCode lifecycle fixtures into signed bridge operations", async () => {
    const harness = new OpenFeishuHarness(HARNESS_CLOCK, OUTBOUND_API_OUTCOME_FIXTURE);

    const domainEvents = await harness.replayOpenCodeLifecycle(OPENCODE_HARNESS_OBSERVATIONS);

    expect(domainEvents).toEqual(EXPECTED_V1_DOMAIN_EVENT_FIXTURES);
    expect(harness.repositories.bindings).toHaveLength(1);
    expect(harness.repositories.bindings[0]).toMatchObject({
      correlationId: "corr-awaiting-1",
      taskId: "task-awaiting",
      openId: "ou_123",
      state: "awaiting_human_reply"
    });
    expect(harness.repositories.outboundDeliveries).toHaveLength(4);
  });

  it("replays Feishu inbound long-connection fixtures into bridge ingress", async () => {
    const harness = new OpenFeishuHarness(HARNESS_CLOCK, OUTBOUND_API_OUTCOME_FIXTURE);

    await harness.replayFeishuInboundEvents(FEISHU_HARNESS_INBOUND_EVENTS);

    expect(harness.repositories.inboundDeliveries).toHaveLength(2);
    expect(harness.repositories.inboundAttempts).toEqual([
      { dedupeKey: "message:om_message_1", inserted: true },
      { dedupeKey: "action:ou_123:approve", inserted: true }
    ]);
  });

  it("emulates Feishu outbound success and retryable failure deterministically", async () => {
    const harness = new OpenFeishuHarness(HARNESS_CLOCK, OUTBOUND_API_OUTCOME_FIXTURE);
    await harness.replayOpenCodeLifecycle(OPENCODE_HARNESS_OBSERVATIONS.slice(0, 2));

    const dispatch = harness.dispatchOutboundToFeishu();

    expect(dispatch).toEqual([
      {
        deliveryId: "delivery-task-completed-0",
        dedupeKey: "event:task.completed:task-completed",
        state: "delivered",
        attemptCount: 1,
        retryableFailure: false,
        messageId: "om_outbound_success_1"
      },
      {
        deliveryId: "delivery-task-interrupted-1",
        dedupeKey: "event:task.interrupted:task-interrupted",
        state: "failed",
        attemptCount: 1,
        retryableFailure: true,
        nextRetryAt: HARNESS_CLOCK.outboundExpiry,
        lastError: "retryable:429:rate limit"
      }
    ]);
  });

  it("replays duplicate callback delivery", async () => {
    const harness = new OpenFeishuHarness(HARNESS_CLOCK, OUTBOUND_API_OUTCOME_FIXTURE);

    await harness.replayFeishuInboundEvents(
      FEISHU_HARNESS_INBOUND_EVENTS,
      DUPLICATE_CALLBACK_DELIVERY_PLAN
    );

    expect(harness.repositories.inboundAttempts).toEqual([
      { dedupeKey: "message:om_message_1", inserted: true },
      { dedupeKey: "message:om_message_1", inserted: false },
      { dedupeKey: "action:ou_123:approve", inserted: true }
    ]);
  });
});
