# OpenClaw Codex Instructions

## Project Snapshot

- This repository is the `openclaw` TypeScript CLI, also referred to locally as `auto-prompt`.
- OpenClaw is a deterministic supervisor around Codex CLI, not an autonomous coding agent.
- Core loop: start or attach to a Codex session, ask for structured next steps, execute those steps through Codex, detect blockers or repeated loops, persist run artifacts, and notify the user.
- Package manager: `pnpm`.
- Runtime: Node ESM TypeScript.
- CLI binary name: `openclaw`.

## Source Priority

- Prefer current code and tests over `OPENCLAW_SPEC.md` and `OPENCLAW_MVP_V0.md`.
- Use this file for project-wide guidance and `.agents/skills/` for focused workflows.
- Treat the spec docs as design history unless the user explicitly asks for product planning.
- Do not inspect generated `.openclaw/runs/`, target repositories, or large logs unless the task specifically needs them.
- Keep docs and prompts aligned with the implemented Zod schemas in `src/types.ts`.

## Collaboration And Efficiency

- Use focused skills instead of loading every source file.
- For broad changes, split read-only investigation by domain: CLI UX, loop state machine, Codex runner, persisted state, prompts/blockers, and tests.
- Parallelize only independent exploration or verification.
- Keep implementation local when the next edit depends directly on the result.
- Avoid duplicating context across skills; update the smallest relevant skill when behavior changes.

## Architecture

- `src/cli.ts` defines the Commander interface: `start`, `attach`, `resume`, `status`, `stop`, `monitor`, and `handoff-prompt`.
- `src/loop.ts` owns the state machine and turn sequencing.
- `src/codex-runner.ts` launches `codex exec` / `codex exec resume`, records JSONL events, stderr, prompts, and final messages.
- `src/state.ts` owns `.openclaw` state paths, config loading, run persistence, stop requests, and run IDs.
- `src/types.ts` owns Zod schemas and inferred TypeScript types.
- `src/prompts.ts` renders prompts sent to Codex.
- `src/blockers.ts` detects repeated plans, stale final renders, and human-decision signals.
- `src/parse.ts` parses the `next_steps` JSON contract.
- `src/notify.ts`, `src/monitor.ts`, `src/handoff.ts`, `src/hash.ts`, and `src/time.ts` support UX and durability.
- Tests live in `test/`.

## Commands

- Install: `pnpm install`.
- Build: `pnpm run build`.
- Typecheck: `pnpm run typecheck`.
- Tests: `pnpm run test`.
- Dev CLI: `pnpm run dev -- <command>`.
- Focused tests: `pnpm vitest run test/<file>.test.ts`.

## Core Invariants

- OpenClaw must not infer run status from loose prose when a structured schema exists.
- `next_steps` output must validate against `NextStepsResponseSchema`.
- Run state must validate against `RunStateSchema` when loaded from disk.
- Codex turn artifacts must be durable: prompt, events JSONL, final message, stderr, and `run.json`.
- Stop requests are file-based and must be honored between turns and after a Codex turn completes.
- `approvalPolicy: never` is acceptable only when OpenClaw keeps behavior bounded by sandbox and prompt policy.
- `--allow-browser` intentionally escalates Codex to `danger-full-access`; keep the warning and treat it as high risk.
- `--allow-git-ops` only expands Git permissions in prompts; it must not hide destructive operations such as `reset hard`.

## Verification

- For CLI option changes, run focused CLI tests and typecheck.
- For schema/state changes, update tests that load old/new run state.
- For loop changes, run integration tests around repeated plans, done handling, blockers, and stop behavior.
- For runner changes, test argument construction, session extraction, final-message fallback, and timeout behavior where possible.
- For prompt changes, update prompt snapshot or behavior tests when present.

## Skill Map

- `cli`: command surface, option parsing, autonomy flags, browser/git modes, status/stop/monitor UX.
- `loop`: state machine, turn ordering, done handling, blocker flow, stop/max-turn behavior.
- `codex-runner`: Codex CLI invocation, resume semantics, artifact writing, JSONL parsing, sandbox and approval args.
- `state`: config loading, `.openclaw` layout, run persistence, Zod validation, stop requests, run IDs.
- `prompts-blockers`: next_steps contract, execute prompts, autonomy policy, repeated plans, stale renders, human-decision detection.
- `testing`: Vitest patterns, focused verification, fixtures, and regression coverage.

## Done Criteria

- Summarize changed files and behavior.
- Report commands run and results.
- Mention skipped checks and residual risk.
