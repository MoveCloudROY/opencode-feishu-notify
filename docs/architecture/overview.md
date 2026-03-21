# Wave 1 Architecture Overview

## Current implementation status

Wave 1 delivered the foundational seams. The repository now contains shared domain contracts, bridge-side config/SQLite/ingress modules, a deterministic harness, and the core bridge application seams required for CLI-hosted runtime.

Wave 2 is complete: Node HTTP host adapter, long-connection runtime integration, BridgeApp composition root, and the `opencode-bridge start` CLI command are fully implemented. Plugin-side bridge connectivity defaults to localhost (`http://127.0.0.1:4319/plugin-ingress`) with explicit remote override support.

## Architecture split

### `packages/opencode-plugin`

- Plugin package scaffold exists and exports a minimal workspace surface marker.
- It does not yet include production OpenCode runtime behavior.

### `packages/feishu-bridge`

- Parses bridge configuration via validated schema.
- Builds the CLI package via tsup with a `bin: opencode-bridge` entry (dist artifact, Node 20+).
- Initializes and migrates SQLite storage, then exposes repository primitives.
- Exposes a Node-compatible SQLite adapter (StorageDriver port backed by `better-sqlite3` or Bun).
- Persists reply-resolution state durably — polling survives bridge process restarts.
- Accepts signed plugin-ingress operations (binding/inbound/outbound records) with HMAC + timestamp tolerance checks.
- Hosts signed plugin-ingress over `node:http` at `127.0.0.1:4319/plugin-ingress` (configurable).
- Owns long-connection runtime lifecycle and outbound delivery dispatch through BridgeApp.

### `packages/shared`

- Defines canonical v1 domain event/inbound event contracts.
- Defines delivery states, supported inbound Feishu event types, and strict guardrails.
- Provides fixture sets and pure mapping utilities for lifecycle observations.

### `tests/harness`

- Runs deterministic OpenCode lifecycle and Feishu inbound replay through the same bridge ingress handler used by package code.
- Exercises dedupe and retry/failure behavior without requiring network calls.

## Wave 1 data flow

1. OpenCode lifecycle observations are mapped into canonical shared v1 domain events.
2. Harness/plugin ingress submits signed operations to bridge ingress endpoints.
3. Bridge validates signatures + schema, then writes bindings/inbound/outbound records to repositories.
4. Harness assertions validate deterministic outcomes (dedupe, retries, domain mapping).
5. BridgeApp starts Node HTTP host + long-connection runtime on `start()`, stopping cleanly on `stop()`.
6. Reply-resolution outcomes are persisted to SQLite, ensuring polling survives process restarts.

## Constraints and non-goals

- Runtime claims are limited to what is implemented in this repository today.
- Feishu enterprise app registration and live SDK credentials are prerequisites; long-connection runtime is wired in BridgeApp but requires real SDK configuration to connect.
- Production deployment orchestration and end-to-end install verification are part of Wave 3 (Tasks 11–12).
