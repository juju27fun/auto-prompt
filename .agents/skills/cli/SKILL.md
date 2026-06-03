---
name: cli
description: Use for OpenClaw CLI commands, Commander option parsing, start/attach/resume/status/stop/monitor behavior, autonomy flags, browser mode, git-ops mode, and user-facing CLI summaries.
---

# CLI

Use this skill when editing `src/cli.ts` or changing command behavior.

## Commands

- `start`: create a new run from a target repo and initial prompt.
- `attach`: attach to an existing Codex session with `--codex-session` or `--last`.
- `resume`: resume an OpenClaw run from persisted state.
- `status`: print one run summary or list all runs.
- `stop`: create a stop request and mark the run stopped.
- `monitor`: serve the local monitor.
- `handoff-prompt`: print the manual handoff prompt.

## Option Rules

- `attach` requires exactly one of `--codex-session <id>` or `--last`.
- `attach --continue-after-done` requires `--mission`.
- `--max-turns` accepts positive integers and aliases for unlimited: `unlimited`, `none`, `infinite`, `inf`, `0`.
- Prompt-like options can be raw text or a path to a readable file.
- `--state-dir` defaults to `.openclaw` and is resolved from the current working directory.

## Risk Flags

- `--allow-browser` sets Codex sandbox to `danger-full-access` and approval policy to `never`; keep the warning visible.
- `--allow-git-ops` allows commit/push/merge in prompt policy, but must not authorize destructive reset, secret changes, risky migrations, or production-impacting actions.
- `--auto-answer-blockers` is powerful; preserve explicit state fields so recovery is auditable.

## Validation

- Run `pnpm run typecheck`.
- Run focused CLI tests: `pnpm vitest run test/cli.test.ts`.
- For user-facing behavior, verify printed summaries include run id, status, turn count, and blocker when present.
