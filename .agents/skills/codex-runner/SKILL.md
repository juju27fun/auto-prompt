---
name: codex-runner
description: "Use for Codex CLI execution in OpenClaw: codex exec args, resume args, sandbox/approval config, output-last-message, JSONL event capture, session id extraction, final-message fallback, stderr capture, and timeout behavior."
---

# Codex Runner

Use this skill when editing `src/codex-runner.ts`.

## Responsibilities

- Create per-turn artifact paths under `.openclaw/runs/<run-id>/`.
- Write the prompt before launching Codex.
- Run `codex exec` for the initial turn.
- Run `codex exec resume <session-id>` or `codex exec resume --last` for later turns.
- Capture stdout JSONL events, stderr, final message, exit code, timeout, and session id.

## Artifacts

Each turn uses the `turn-###` prefix and writes:

- `turn-###-prompt.md`
- `turn-###-events.jsonl`
- `turn-###-final.md`
- `turn-###-stderr.log`

Do not remove or rename these files without updating tests and state/monitor consumers.

## Argument Rules

- Initial args include `exec`, `--cd`, target path, `--json`, `--output-last-message`, `--sandbox`, approval config, optional model, and stdin marker `-`.
- Resume args include `exec resume`, session id or `--last`, `--json`, `--output-last-message`, sandbox config, approval config, optional model, and `-`.
- Keep sandbox and approval policy derived from run overrides first, then config defaults.

## Parsing

- Session extraction should tolerate changing Codex JSONL shapes by recursively looking for session/thread/conversation-like keys.
- Final-message fallback should extract the latest text-like value from JSONL when `--output-last-message` did not produce a file.
- Ignore malformed JSONL lines rather than failing the whole run.

## Validation

- Run `pnpm run typecheck`.
- Add or update unit tests for argument construction, session extraction, and final-message extraction when behavior changes.
