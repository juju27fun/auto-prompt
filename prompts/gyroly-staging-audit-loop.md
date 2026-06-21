# Gyroly staging audit correction loop

Mission:
Audit and correct Gyroly staging until every item from the previous audits dated 2026-05-12 has been rechecked and either verified fixed or repaired, pushed, redeployed, and retested on staging.

Operating loop:
1. Locate and read the previous audit materials dated 2026-05-12 in the target repository. Search likely locations such as `audits/`, `docs/`, `.openclaw/`, issue notes, QA reports, and markdown files mentioning staging, audit, Gyroly, bugs, regressions, or `2026-05-12`.
2. Convert the 2026-05-12 audits into a concrete checklist of individual items. Preserve source references when possible.
3. Retest one item at a time against the current staging environment. Use existing project scripts, browser tests, Playwright scenarios, manual browser automation, logs, and direct inspection as appropriate.
4. For each item, record the result:
   - `verified_fixed` when staging behavior is correct;
   - `still_broken` when the issue reproduces;
   - `unclear` only when blocked by missing access, missing credentials, unavailable staging, or ambiguous expected behavior.
5. When an item is still broken, plan the smallest safe fix, implement it in the app, run the relevant local checks, then use the existing `run fix push` workflow if available. If that exact command is not available, inspect the repo scripts and use the closest documented fix/push/deploy workflow.
6. After pushing or triggering the fix workflow, retest the same item on staging. Do not mark it fixed from local tests alone.
7. Continue item by item. When all known 2026-05-12 audit items are verified, search once more for unprocessed 2026-05-12 audit notes before declaring the mission done.

Autonomy and safety:
- Continue indefinitely while useful audit, fix, push, deploy, or staging retest work remains.
- Git workflow commands are authorized when needed for this mission: commit, push, `run fix push`, `run merge`, `eval work`, and validation commands.
- Prefer small, reviewable fixes. Avoid unrelated refactors.
- Do not run destructive Git commands such as `reset --hard`.
- Do not change secrets, production infrastructure, billing/payment behavior, data migrations, or auth provider configuration without stopping for human confirmation.
- If staging requires credentials or access that are not already available, stop and ask for the exact missing access.
- If a production dependency is necessary, explain why and stop for confirmation before adding it.

Expected progress reporting:
- Keep a concise audit checklist with statuses and evidence.
- Mention which item is being tested, what reproduced, what changed, what command deployed it, and what staging retest proved.
- If local checks fail, fix or explain the failure before pushing.
- If staging does not reflect the expected commit yet, wait or verify the deployment target before retesting.

Completion condition:
Only declare `done` when every 2026-05-12 audit item found in the repository has been retested on Gyroly staging and all items are either `verified_fixed` or explicitly blocked by a human decision/access requirement.
