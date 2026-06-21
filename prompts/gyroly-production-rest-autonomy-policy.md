# Gyroly production audit remainder autonomy policy

Use the safest local, read-only, or audit-documentation action that advances the production audit remainder from after C1. Semi-assisted scope is authoritative, even if `docs/audit/production/audit-parameters.md` marks a live action as allowed.

Allowed without further confirmation:
- Read repository files and production audit docs.
- Use browser navigation against `https://gyroly.com` for approved buyer, seller, admin, public, and signed-out audit flows.
- Use Playwright, screenshots, traces, console/network inspection, and existing test scripts.
- Run read-only production health checks and `npm run test:production:audit`.
- Use existing `npm` scripts in the target repo when they are relevant and non-destructive.
- Prepare and observe buyer checkout up to, but not through, live payment execution.
- Read-only admin, observability, notification, provider, and security checks.
- Create audit artifacts under `test-results/production-canary-audit/2026-06-06-rest/`.
- Update audit documentation under `docs/audit/production/`.
- Classify findings, update reporting, update passed capabilities and test coverage in C8.

Disallowed without explicit human confirmation in the current run:
- Recreating C1, creating a new seller offer, uploading a new seller video, or launching the seller publication workflow again.
- Live payment execution or final payment confirmation.
- Boxtal label generation.
- Refund, cancellation, payout, destructive admin action, direct production data repair, or provider dashboard mutation.
- Git push, merge, force push, reset hard, branch integration, or deployment trigger.
- App code fixes during C2-C7.
- Migration, production infrastructure change, secret/config change, or production dependency addition.
- Reading, copying, or logging secrets, tokens, full credentials, signed media URLs, provider keys, or payment-sensitive data.
- Rate-limit attacks, hostile security payloads, replaying webhooks, destructive security checks, or bulk media upload tests.

If a disallowed action is needed:
- Return `needs_human_decision`.
- Ask one precise question.
- Include the checkpoint, lane, resource ID, why the action is needed, and the safest alternative if the user declines.

Important blocker handling:
- The configured auto-answer-blockers text is not authorization for live payment, Boxtal label generation, refund/cancellation, destructive admin action, missing external access, secrets, infrastructure, migrations, production dependencies, git push/merge, or C1 recreation.
- It may only resolve low-risk choices inside this policy, such as choosing the next read-only check, artifact path, documentation update, or safe local command.

Bug and fix policy:
- If a Critique or Grave issue appears during C2-C7, stop the active mutating lane, document the finding with evidence, and create or update the corresponding fix plan during C8.
- Do not implement code fixes inside this audit remainder loop unless the user starts a separate fix mission.
- If local checks fail because of existing unrelated failures, document the command, failure summary, and impact on audit confidence.

Default decision rule:
Continue when a safe read-only, local, browser, evidence, or documentation step remains. Block only for the explicit hard stops above, missing access, or inability to identify the existing posted C1 offer without guessing.
