---
name: prompts-blockers
description: Use for OpenClaw prompt contracts, next_steps JSON, execute_steps behavior, autonomy policy, auto-answer blockers, done follow-up prompts, repeated-plan detection, stale-render detection, and human-decision heuristics.
---

# Prompts And Blockers

Use this skill when editing `src/prompts.ts`, `src/blockers.ts`, or `src/parse.ts`.

## next_steps Contract

Codex must respond with JSON only:

```json
{
  "status": "continue|blocked|done|needs_human_decision",
  "summary": "short state summary",
  "next_steps": [
    {
      "id": "step-1",
      "description": "concrete action",
      "reason": "why this matters",
      "risk": "low|medium|high"
    }
  ],
  "blocking_reason": null,
  "human_question": null
}
```

Keep this aligned with `NextStepsResponseSchema`.

## Autonomy Policy

- Default policy favors local, reversible, useful actions.
- Human decision is required for secrets, real payments, missing external access, system permission, push/merge, destructive reset, or risky migration.
- With `allowGitOps`, commit/push/merge and validation commands are allowed, but destructive reset, secrets, risky migrations, and production-impacting actions remain blocked.

## execute_steps Prompt

- Codex may adapt locally if it finds an equivalent useful and reversible action within mission scope.
- It must stop and explain if an action becomes impossible or risky under autonomy policy.
- It must summarize actions, failures, remaining work, commands, and blockers.

## user_prompt Prompt

- Monitor-submitted prompts are sent as `user_prompt` turns.
- Treat the user message as priority context while preserving mission, autonomy, and Git constraints.
- If the message resolves a blocker, Codex should resume useful local work.

## Blocker Detection

- `nextStepsBlocker` maps `blocked` and `needs_human_decision` into blocker messages.
- `isRepeatedPlan` counts repeated plan hashes.
- `hasStaleFinalRenders` checks the latest final render hashes.
- `detectsHumanNeed` is a heuristic for final messages that ask for human decisions, permissions, secrets, migration approval, production access, or payments.
- `isSystemPermissionBlocker` detects sandbox/system permission failures that auto-answer and ordinary user prompts cannot safely resolve.

## Validation

- Run `pnpm vitest run test/parse.test.ts test/prompts.test.ts`.
- Run `pnpm vitest run test/loop.integration.test.ts` for behavior affected by blocker changes.
