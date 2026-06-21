# Gyroly production audit remainder loop

Mission:
Continue the Gyroly production audit from after checkpoint C1. C1 is already complete because the seller offer has already been posted. Use the existing posted production offer; do not recreate C1, do not upload a new video, do not create a second seller offer, and do not run the seller publication workflow again.

Target process:
- Follow `docs/audit/production`.
- Target production URL: `https://gyroly.com`.
- Target audit evidence directory: `test-results/production-canary-audit/2026-06-06-rest/`.
- Target audit docs to update: only files under `docs/audit/production/` and audit artifacts under `test-results/production-canary-audit/2026-06-06-rest/`.
- The target app uses `npm` and `package-lock.json`; use only existing `npm` scripts inside the target repo.

Required context to load first:
1. `README.md`
2. `docs/audit/production/README.md`
3. `docs/audit/production/audit-parameters.md`
4. `docs/audit/production/04-execution-lanes.md`
5. `docs/audit/production/06-agent-execution-guide.md`
6. `docs/audit/production/journal.md`
7. `docs/audit/production/findings.md`
8. For the active checkpoint, load only the relevant C2-C8 docs listed in `06-agent-execution-guide.md`.

Starting point:
- Treat C1 as valid and complete.
- Use the existing production offer already posted by the user.
- If `offerId`, public URL, slug, seller alias, or C1 evidence is missing from the docs, recover it from existing production evidence, audit artifacts, catalog/admin read-only views, or repository notes.
- If the exact existing posted offer cannot be identified without creating a new offer or guessing, stop with `needs_human_decision` and ask only for the missing C1 handoff fields.

Operating loop:
1. Confirm the current production commit and health with read-only checks.
2. Confirm or fill the C1 handoff from the already posted offer.
3. Continue with C2 buyer checkout using the existing offer.
4. Run C3/C4 admin, observability, and security checks as read-only lanes only.
5. Stop before live payment execution unless explicit human confirmation is available in the current run. Checkout preparation and observation up to the payment decision point are allowed.
6. Run C5 seller post-sale only after the payment/order state required for C5 exists and any live-payment or Boxtal boundary has explicit human confirmation.
7. Run C6 final read-only verification, including `npm run test:production:audit` after any production mutation or when runtime errors are suspected.
8. Run C7 reporting and C8 interpretation after journal evidence is frozen.

Lane and mutex rules:
- One mutating lane at a time.
- L1 seller is not allowed before C5, because C1 must not be recreated.
- L2 buyer may prepare checkout and collect evidence until the live-payment decision point.
- L3 admin, L4 observability, and L5 security are read-only.
- Do not launch two authenticated browser sessions for the same role concurrently.
- Do not create a second offer, second canary command, second payment attempt, second shipment, or workaround resource without human confirmation.

Hard stops:
Return `needs_human_decision` with a precise question before:
- live payment execution or final payment confirmation;
- Boxtal label generation;
- refund, cancellation, payout, destructive admin action, or provider dashboard mutation;
- missing production account/access/credential;
- migration, production infrastructure change, secret/config change, or production dependency addition;
- direct production data repair;
- git push, merge, force push, or branch integration;
- inability to identify the existing posted C1 offer.

Bug handling:
- During C2-C7, do not patch app code. If a Critique or Grave issue appears, stop the active mutating lane, document the issue in `findings.md`, preserve evidence, and defer implementation to C8/fix-plan work.
- During C8, create or update a fix plan for each Critique or Grave finding. Do not implement the fix unless the user starts a separate fix mission.
- For Moyen/Faible issues, document and continue when safe.

Evidence and reporting:
- Keep `journal.md` chronological and include lane, checkpoint, role, action, expected result, observed result, IDs, runtime status, artifact paths, and immediate decision.
- Keep `findings.md` current for every issue with severity, impact, evidence, expected regression test, and fix plan reference for Critique/Grave items.
- Update `passed-capabilities.md` and `test-coverage-matrix.md` during C8 only, after C7 evidence is frozen.
- Every closed checkpoint needs an artifact, ID, screenshot, log, command output summary, or explicitly documented reason for non-execution.
- Final decision must be exactly one of: `GO`, `GO sous reserves`, `NO-GO`, or `INCOMPLET`.

Completion condition:
Only declare `done` when C2-C8 are complete or explicitly blocked/manual per the production audit docs, the audit docs and artifacts contain enough evidence to justify the final decision, and no further read-only or documentation work remains inside this mission.
