# feishu-opencode-plugin

Wave 1 workspace for the Feishu ↔ OpenCode integration effort.

## Wave 1 status (Tasks 1-4 complete)

Implemented and verified:

- Bun/TypeScript workspace scaffold with project references and Vitest workspace coverage.
- Shared v1 contracts for canonical domain events, inbound Feishu event constraints, and correlation guardrails.
- Bridge foundations for config parsing, SQLite schema/repositories, and signed plugin-ingress operation handling.
- Deterministic local harness that replays OpenCode lifecycle fixtures + Feishu inbound fixtures without external services.

Not implemented yet in Wave 1:

- Production Feishu runtime integration (real Feishu long-connection/event stream, outbound API wiring, deployment/runtime host).

## Repository layout

- `packages/shared`: canonical v1 domain contracts, fixtures, and pure mapping/validation utilities.
- `packages/opencode-plugin`: plugin workspace surface scaffold.
- `packages/feishu-bridge`: bridge config, SQLite persistence, and authenticated plugin-ingress handler.
- `tests/harness`: deterministic OpenCode↔bridge and Feishu↔bridge offline harness.
- `tests/workspace`: cross-package workspace import/export smoke tests.
- `tests/docs`: documentation contract checks.

## Docs

- Architecture overview: `docs/architecture/overview.md`
- Domain events contract: `docs/contracts/domain-events.md`
- Feishu app setup prerequisites: `docs/operations/feishu-app-setup.md`

## Local bootstrap

```bash
bun install
bun run docs:check
bun run typecheck
bun run test
```
