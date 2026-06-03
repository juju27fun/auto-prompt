---
name: loop
description: "Use for OpenClaw loop state machine work: runOpenClawLoop, turn sequencing, next_steps repair, execute_steps, done follow-up, repeated-plan blocking, stale-loop blocking, max-turns, stop requests, and notifications."
---

# Loop

Use this skill when editing `src/loop.ts` or changing the supervisor state machine.

## Turn Order

- Initial run with an initial prompt when `run.turn === 0`.
- Ask Codex for `next_steps`.
- Parse and repair invalid `next_steps` once.
- Consume pending user prompt requests before planning, after planning, and after execution.
- Before blocker handling, consume valid Gyroly transition signals: `gyroly_audit_complete` moves `audit` to `writeup`, and `gyroly_writeup_complete` moves `writeup` to `fix`.
- Block if Codex reports `blocked` or `needs_human_decision`, unless an auto blocker response is configured.
- Hash the plan and block repeated plans.
- Execute steps through Codex.
- Block on Codex failure, timeout, human-decision signals, stale final renders, or max turns.

## Done Handling

- Without `continueAfterDone`, `done` transitions the run to `done`, clears blockers, stamps elapsed time, saves state, and notifies.
- With `continueAfterDone`, `done` increments counters and asks for the next useful axis.
- Block with `no_more_useful_work` when empty done responses exceed `maxConsecutiveDone`.

## Blocking Rules

- Pending `user_prompt` turns may clear a prior blocker when the monitor resumes a blocked run.
- Gyroly mode switches queue a `user_prompt`; blocked runs may be cleared and resumed with the new mode context.
- Gyroly writeup completion reads `classifications.md`, filters findings by `gyrolyFixSeverityThreshold`, builds a severity-sorted fix queue, and sets the first pending finding as active.
- `codex_timeout`: Codex exceeded `turnTimeoutMinutes`.
- `attach_resume_failed`: first attach turn could not resume a session.
- `codex_failed`: Codex exited non-zero.
- `invalid_next_steps_json`: response could not be repaired into schema-valid JSON.
- `repeated_plan`: same next_steps plan repeated too many times.
- `stale_loop`: final render hashes are too similar across recent turns.
- `max_turns_reached`: configured turn budget reached.

## Persistence

- Save run state after each turn, after hashes/counters change, and before returning from blockers.
- Write parsed next steps to the run directory for auditability.
- Honor stop requests between turns and after a turn completes.

## Validation

- Run `pnpm vitest run test/loop.integration.test.ts`.
- Also run blocker or parse tests when changing conditions around plans or `next_steps`.
