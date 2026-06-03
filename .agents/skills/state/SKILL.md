---
name: state
description: Use for OpenClaw state persistence, .openclaw directory layout, config.yaml loading, run.json schema validation, stop requests, run IDs, status transitions, and backward-compatible RunState changes.
---

# State

Use this skill when editing `src/state.ts` or `src/types.ts` state/config schemas.

## Directory Layout

- State root defaults to `.openclaw`.
- Runs live under `.openclaw/runs/<run-id>/`.
- Run state path: `.openclaw/runs/<run-id>/run.json`.
- Stop request path: `.openclaw/runs/<run-id>/stop-request.json`.
- Prompt request path: `.openclaw/runs/<run-id>/prompt-request-<id>.json`.

## Config

- Config is optional.
- If `.openclaw/config.yaml` is missing, parse default config from `ConfigSchema`.
- Validate loaded YAML with `ConfigSchema`.
- Keep defaults explicit and stable.

## Run State

- Create run IDs from ISO timestamps with `:` and `.` replaced by `-`.
- Loaded run state must validate with `RunStateSchema`.
- `clearRunOutcome` resets status, blocker, blocked/completed timestamps, and elapsed fields before resume.
- `markBlocked` and `requestStopRun` must persist state immediately.
- Prompt requests are file-backed, FIFO, and marked consumed for auditability instead of being stored in `run.json`.

## Schema Changes

- Add defaults for new fields whenever existing `run.json` files should remain readable.
- Keep nullable fields explicit when they represent unknown or unavailable information.
- Update tests when changing `RunStatusSchema`, `RunStateSchema`, or config defaults.

## Validation

- Run `pnpm vitest run test/state.test.ts`.
- Run `pnpm run typecheck`.
- For compatibility changes, test loading a minimal older run state if fixtures exist.
