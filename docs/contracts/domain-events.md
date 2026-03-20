# Wave 1 Domain Events Contract

## Canonical event types

Shared v1 currently fixes domain event types to:

- `task.completed`
- `task.interrupted`
- `task.awaiting_human_reply`
- `task.reply_received`

All v1 domain events carry `taskId`, `openId`, `occurredAt`, optional `correlationId`, and a generic payload object.

## Canonical user key

- Canonical Feishu user identifier key is fixed to `open_id` (`CANONICAL_FEISHU_USER_KEY`).
- Cross-module contracts and tests treat `open_id` as the stable user correlation key.

## Inbound Feishu event guardrails

Only these inbound Feishu event types are accepted in v1:

- `im.message.receive_v1`
- `card.action.trigger`

Unsupported event types are rejected as hard errors by shared validation.

## Correlation guardrail

At most one active `awaiting_human_reply` correlation record is allowed per `open_id`.

- Guardrail is enforced in shared domain logic via `assertSingleActiveAwaitingHumanTask`.
- Bridge repository behavior and tests preserve this invariant when writing bindings.

## Delivery state constraints

v1 delivery states are constrained to:

- `pending`
- `processing`
- `delivered`
- `failed`

Any additional delivery state is out of contract for Wave 1.
