# Wave 1 Architecture Overview

## Current implementation status

Wave 1 currently delivers workspace scaffolding and offline-verifiable building blocks. The repository contains shared domain contracts, bridge-side config/SQLite/ingress modules, and a deterministic harness for replaying fixture traffic. Real Feishu runtime integration is intentionally not implemented yet.

## Architecture split

### `packages/opencode-plugin`

- Plugin package scaffold exists and exports a minimal workspace surface marker.
- It does not yet include production OpenCode runtime behavior.

### `packages/feishu-bridge`

- Parses bridge configuration via validated schema.
- Initializes and migrates SQLite storage, then exposes repository primitives.
- Accepts signed plugin-ingress operations (binding/inbound/outbound records) with HMAC + timestamp tolerance checks.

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

## Constraints and non-goals

- Runtime claims are limited to what is implemented in this repository today.
- Feishu enterprise app registration and long-connection setup are prerequisites, not completed runtime integration.
- No CI/deployment/runtime host integration is part of Wave 1.
