# GYROLY production main audit - push deployed fix and re-audit C1

Historical workflow example from the May 2026 audit. Paths, findings, and
deployment assumptions below must be checked against the current repository
before reuse. This document does not grant authorization to change production.

Target repository: `/tmp/gyroly-prod-main-audit`.
Required branch context: `main` / `origin/main`.
Audit folder: `docs/audit/production-2026-05-30`.
Checkpoint: `C1`.
Active finding: `PROD-AUDIT-001`.

Required authorization before reuse:
- Obtain explicit authorization to review, commit, and push this scoped fix on `main`.
- Confirm permission to wait for production deployment and re-audit the deployed fix.

Mission:
1. Verify the worktree is on `main` and review the current diff for `PROD-AUDIT-001`.
2. Ensure the diff is limited to:
   - `src/shared/services/ai-video-assessment.ts`
   - `src/shared/services/__tests__/ai-video-assessment.test.ts`
   - `docs/audit/production-2026-05-30/findings.md`
   - `docs/audit/production-2026-05-30/journal.md`
   - `docs/audit/production-2026-05-30/fix-plans/PROD-AUDIT-001.md`
   - `docs/audit/production-2026-05-30/test-coverage-matrix.md`
3. Re-run focused validation if needed, then commit only this scoped fix and push it to `main`.
4. Capture the pushed commit SHA.
5. Wait for production to serve that commit, using the repository's deploy wait workflow if available.
6. Re-audit C1 after deployment:
   - confirm the schema/parser failure no longer blocks persistence;
   - do not bypass AI authenticity validation;
   - if a real mobile capture is still required, block with the exact human input needed.
7. Update audit docs with concrete evidence from the push/deploy/re-audit.

Strict constraints:
- Do not work on `develop`.
- Do not push unrelated files.
- Do not reset hard, change secrets, run migrations, or perform destructive operations.
- Do not make real payments, refunds, payouts, shipping label purchases, provider mutations, or production admin mutations.
- Do not bypass AI validation to force publication.
- Production mutation is limited to the deployed code change and any explicitly safe/read-only audit checks. If a real seller canary publication attempt requires human GO or a real mobile capture, stop and ask.
