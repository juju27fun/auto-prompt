# GYROLY production main audit - C1 PROD-AUDIT-001

Historical workflow example from the May 2026 audit. Paths, findings, and
deployment assumptions below must be checked against the current repository
before reuse. Any production GO recorded in old audit files must be reconfirmed
for the current task; this document does not grant production authorization.

Target repository: `/tmp/gyroly-prod-main-audit`.
Required branch context: `main` / `origin/main`, not `develop`.
Audit folder: `docs/audit/production-2026-05-30`.
Checkpoint: `C1`.
Active finding: `PROD-AUDIT-001`.

Mission:
- Continue the production audit on `main` for the seller canary C1 blocker.
- Focus only on `PROD-AUDIT-001`: AI video assessment blocks seller publication.
- First inspect `findings.md`, `journal.md`, `00-preflight.md`, `04-execution-lanes.md`, and `fix-plans/PROD-AUDIT-001.md`.
- Determine whether the current blocker is:
  - a local fixable bug in the AI assessment contract/parser/persistence;
  - expected product validation because the video genuinely fails authenticity checks;
  - or a human decision/input requirement, such as needing a real mobile capture, policy decision, provider access, or production GO.
- If a local, reversible fix exists, implement the minimal correction and add/adapt the regression test described by the fix plan.
- If the video failing the AI check means the offer cannot work without human input, stop with `needs_human_decision` or `blocked` and state the exact decision/input needed.

Strict constraints:
- Do not work on `develop`.
- Do not push, merge, reset hard, change secrets, run migrations, or perform destructive operations.
- Do not bypass AI validation to make publication pass.
- Do not make real payments, refunds, payouts, shipping label purchases, provider mutations, or production admin mutations.
- Production access is read-only unless a human has explicitly documented GO in the audit files.
- Synthetic video can prove upload/provider robustness, but must not be treated as proof that a real seller publication is valid.
- Preserve audit artifacts: update `findings.md`, `journal.md`, the fix plan, and the coverage matrix only when there is concrete evidence.

Expected loop behavior:
- Continue only while useful local, reversible work remains.
- Block for missing production GO, real mobile capture, provider/secret access, payment/shipping/admin mutation, or policy decision.
- Do not invent a workaround if the correct next step is human input.
