import { describe, expect, it } from "vitest";
import { renderDoneFollowupPrompt, renderExecuteStepsPrompt, renderNextStepsPrompt, renderUserPrompt } from "../src/prompts.js";
import { createRunState } from "../src/state.js";
import { ConfigSchema } from "../src/types.js";

describe("prompts", () => {
  it("renders autonomous prompts without naming the supervisor", () => {
    const config = ConfigSchema.parse({});
    const run = createRunState({
      id: "run-prompts",
      target: "/tmp",
      config,
      mission: "Continue APP_VERCEL fixes",
      autonomyPolicy: "Choose reversible local work"
    });
    const nextSteps = {
      status: "continue" as const,
      summary: "next",
      next_steps: [{ id: "step-1", description: "Run tests", reason: "Validate", risk: "low" as const }],
      blocking_reason: null,
      human_question: null,
      transition_signal: null
    };

    const rendered = [
      renderNextStepsPrompt(run),
      renderExecuteStepsPrompt(run, nextSteps),
      renderDoneFollowupPrompt(run, { ...nextSteps, status: "done", next_steps: [] }),
      renderUserPrompt(run, "Focus on checkout")
    ];

    for (const prompt of rendered) {
      expect(prompt).toContain("Continue APP_VERCEL fixes");
      expect(prompt).toContain("Choose reversible local work");
      expect(prompt).not.toContain("OpenClaw");
    }
  });


  it("renders Gyroly audit context from run state", () => {
    const config = ConfigSchema.parse({});
    const run = createRunState({
      id: "run-gyroly-prompt",
      target: "/tmp",
      config,
      mission: "Audit production Gyroly",
      gyrolyAuditMode: "verify",
      gyrolyAuditContext: {
        auditDir: "docs/audit/current",
        checkpoint: "C9",
        activeFinding: "PROD-AUDIT-123",
        deploySha: "abc1234",
        deployTimeoutSec: 900
      }
    });

    const prompt = renderUserPrompt(run, "Switch to verify");

    expect(prompt).toContain("Mode audit Gyroly: verify");
    expect(prompt).toContain("Checkpoint autorisé: C9");
    expect(prompt).toContain("scripts/wait-deploy.sh prod abc1234 900");
    expect(prompt).toContain("PROD-AUDIT-123");
    expect(prompt).not.toContain("PROD-AUDIT-001");
  });

  it("allows git workflow commands when git ops are enabled", () => {
    const config = ConfigSchema.parse({});
    const run = createRunState({
      id: "run-git-ops",
      target: "/tmp",
      config,
      mission: "Deploy validated fixes",
      allowGitOps: true
    });
    const nextSteps = {
      status: "continue" as const,
      summary: "next",
      next_steps: [{ id: "step-1", description: "Run fix push", reason: "Deploy", risk: "medium" as const }],
      blocking_reason: null,
      human_question: null,
      transition_signal: null
    };

    const nextPrompt = renderNextStepsPrompt(run);
    const executePrompt = renderExecuteStepsPrompt(run, nextSteps);

    expect(nextPrompt).toContain("run fix push");
    expect(nextPrompt).not.toContain("push/merge");
    expect(executePrompt).toContain("run merge");
    expect(executePrompt).toContain("eval work");
    expect(executePrompt).not.toContain("Ne fais pas de push, merge");
  });
});
