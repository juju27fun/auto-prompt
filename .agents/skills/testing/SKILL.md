---
name: testing
description: Use for OpenClaw Vitest coverage, focused test selection, CLI tests, loop integration tests, monitor tests, state fixtures, prompt/parser tests, and regression coverage for supervisor behavior.
---

# Testing

Use this skill when adding or updating tests.

## Test Commands

- All tests: `pnpm run test`.
- Typecheck test context: `pnpm run typecheck`.
- Focused test file: `pnpm vitest run test/<file>.test.ts`.

## Existing Areas

- `test/cli.test.ts`: CLI parsing and command behavior.
- `test/state.test.ts`: state paths, config, persistence, schema loading.
- `test/loop.integration.test.ts`: supervisor loop behavior.
- `test/monitor.test.ts`: monitor server behavior.
- `test/time.test.ts`: elapsed/time helpers.
- `test/parse.test.ts`: structured JSON parsing.
- `test/prompts.test.ts`: rendered prompt behavior.

## Coverage Priorities

- CLI risk flags: `--allow-browser`, `--allow-git-ops`, `--auto-answer-blockers`.
- Attach validation: exactly one of `--codex-session` and `--last`.
- Run state compatibility when schema changes.
- Loop blockers: timeout, invalid JSON, repeated plans, stale final renders, done follow-up exhaustion, stop requests.
- Codex runner parsing of JSONL with malformed lines and changing event shapes.

## Test Style

- Prefer focused unit tests around pure helpers.
- Use integration tests for the loop state machine.
- Mock Codex execution instead of invoking real Codex in tests.
- Keep filesystem tests isolated in temporary directories.
- Assert durable artifacts when behavior depends on files.
