import {
  INBOUND_FEISHU_EVENT_FIXTURES,
  OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES,
  V1_FIXTURE_TIMESTAMPS
} from "../../packages/shared/src/v1/fixtures.js";
import type { InboundFeishuEvent } from "../../packages/shared/src/v1/contracts.js";
import type { OpenCodeLifecycleObservation } from "../../packages/shared/src/v1/state-mapping.js";

import type { OutboundApiOutcome } from "../harness/open-feishu-harness.js";

export const HARNESS_CLOCK = {
  nowMs: Date.parse("2026-03-21T08:00:00.000Z"),
  sentAt: V1_FIXTURE_TIMESTAMPS.observedAt,
  inboundExpiry: "2026-03-21T09:00:00.000Z",
  outboundExpiry: "2026-03-21T10:00:00.000Z"
} as const;

export const OPENCODE_HARNESS_OBSERVATIONS: readonly OpenCodeLifecycleObservation[] =
  OPEN_CODE_LIFECYCLE_OBSERVATION_FIXTURES;

export const FEISHU_HARNESS_INBOUND_EVENTS: readonly InboundFeishuEvent[] =
  INBOUND_FEISHU_EVENT_FIXTURES;

export const OUTBOUND_API_OUTCOME_FIXTURE: readonly OutboundApiOutcome[] = [
  {
    kind: "success",
    messageId: "om_outbound_success_1"
  },
  {
    kind: "retryable_failure",
    code: 429,
    message: "rate limit"
  }
];

export const DUPLICATE_CALLBACK_DELIVERY_PLAN = {
  duplicateEventIndexes: [0]
} as const;
