# Feishu App Setup Prerequisites (Wave 1)

## Enterprise self-built app prerequisites

Before runtime integration work begins, prepare a Feishu enterprise self-built app with:

- Tenant/admin approval to create and manage the app.
- App credentials and signing materials managed as secrets.
- Required bot/message/card permissions granted per enterprise policy.

These are prerequisites only; this repository does not yet include production runtime registration or deployment wiring.

## Long-connection prerequisites

Wave 1 assumes eventual use of Feishu long-connection callbacks/events. Prepare:

- Tenant/network allowance for long-connection mode.
- Callback/event type enablement for message receive and card action flows.
- Operational plan for reconnect/retry and callback dedupe strategy.

Current implementation validates inbound event shapes and dedupe keys offline via shared contracts + harness fixtures, not live Feishu connections.

## Bridge configuration prerequisites

Bridge runtime prerequisites (for future integration) are captured by existing config schema:

- `BRIDGE_PLUGIN_SHARED_SECRET` (minimum length enforced)
- `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS`
- `BRIDGE_SQLITE_PATH`
- `BRIDGE_BINDING_TTL_SECONDS`
- `BRIDGE_LEDGER_TTL_SECONDS`

These variables are validated in code, but full runtime service bring-up is outside Wave 1.

## Current implementation boundary

Implemented now:

- Signed plugin-ingress handler contracts.
- SQLite migration/repository foundations (Node and Bun adapters via StorageDriver port).
- Durable reply-resolution state (persisted to SQLite; polling survives restart).
- BridgeApp composition root with `start()`/`stop()` lifecycle.
- Node HTTP host adapter at default bind `127.0.0.1:4319/plugin-ingress`.
- Long-connection runtime wired into BridgeApp (requires Feishu SDK credentials to connect live).
- Outbound delivery dispatch wired into BridgeApp lifecycle.
- Installable CLI package build contract (`bun run build:bridge` produces dist artifact).
- `opencode-bridge start` CLI command (fully implemented: `start`, `--help`, config validation, BridgeApp startup, SIGINT/SIGTERM signal handling).
- Plugin localhost-first bridge URL default (`http://127.0.0.1:4319/plugin-ingress`); explicit remote override supported via `bridgeIngressUrl`.
- Deterministic local harness replay for OpenCode lifecycle + Feishu inbound fixtures.

Not implemented yet:

- End-to-end installed CLI verification.
