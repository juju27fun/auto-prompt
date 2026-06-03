import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runOpenClawLoop } from "../src/loop.js";
import { createRunState, requestPromptRun, saveRunState } from "../src/state.js";
import { ConfigSchema, type OpenClawConfig } from "../src/types.js";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
type HarnessOverrides = {
  codex?: Partial<OpenClawConfig["codex"]>;
  loop?: Partial<OpenClawConfig["loop"]>;
  notifications?: Partial<OpenClawConfig["notifications"]>;
};

let previousResponsesEnv: string | undefined;
let previousStateEnv: string | undefined;

beforeEach(() => {
  previousResponsesEnv = process.env.OPENCLAW_FAKE_RESPONSES;
  previousStateEnv = process.env.OPENCLAW_FAKE_STATE;
});

afterEach(() => {
  process.env.OPENCLAW_FAKE_RESPONSES = previousResponsesEnv;
  process.env.OPENCLAW_FAKE_STATE = previousStateEnv;
});

describe("OpenClaw loop integration", () => {
  it("runs a normal loop until Codex reports done", async () => {
    const harness = await createHarness([
      "initial render",
      nextSteps("continue", "fix one thing"),
      "executed step",
      nextSteps("done", "")
    ]);

    const run = createRunState({ id: "run-normal", target: harness.targetDir, config: harness.config, maxTurns: 8 });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("done");
    expect(finalRun.turn).toBe(4);
    expect(finalRun.codexSessionId).toBe(SESSION_ID);
  });

  it("blocks when Codex asks for a human decision", async () => {
    const harness = await createHarness([
      "initial render",
      JSON.stringify({
        status: "needs_human_decision",
        summary: "need a choice",
        next_steps: [],
        blocking_reason: "Auth credentials are required.",
        human_question: "Which account should be used?"
      })
    ]);

    const run = createRunState({ id: "run-human", target: harness.targetDir, config: harness.config, maxTurns: 5 });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("codex_blocked");
    expect(finalRun.blocker?.elapsedMs).toEqual(expect.any(Number));
    expect(finalRun.blocker?.elapsedHuman).toEqual(expect.any(String));
    const notification = JSON.parse(await readFile(path.join(harness.stateDir, "runs", run.id, "notification.json"), "utf8"));
    expect(notification.reason).toBe("codex_blocked");
    expect(notification.elapsedMs).toEqual(expect.any(Number));
    expect(notification.elapsedHuman).toEqual(expect.any(String));
  });

  it("auto-answers blocking human decisions when configured", async () => {
    const harness = await createHarness([
      "initial render",
      JSON.stringify({
        status: "needs_human_decision",
        summary: "need a choice",
        next_steps: [
          {
            id: "step-1",
            description: "Choose best option",
            reason: "Need direction",
            risk: "medium"
          }
        ],
        blocking_reason: null,
        human_question: "Which option should I choose?"
      }),
      "J'ai choisi l'option la plus pertinente.",
      nextSteps("done", "")
    ]);

    const run = createRunState({
      id: "run-auto-answer",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 8,
      autoBlockerResponse: "fais ce qui te semble le plus pertinent"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("done");
    expect(finalRun.autoBlockerCount).toBe(1);

    const autoPrompt = await readFile(path.join(harness.stateDir, "runs", run.id, "turn-003-prompt.md"), "utf8");
    expect(autoPrompt).toContain("fais ce qui te semble le plus pertinent");
  });

  it("does not auto-answer system permission blockers", async () => {
    const harness = await createHarness([
      "initial render",
      JSON.stringify({
        status: "blocked",
        summary: "sandbox unavailable",
        next_steps: [],
        blocking_reason: "bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted",
        human_question: null
      })
    ]);

    const run = createRunState({
      id: "run-system-permission-blocker",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 8,
      autoBlockerResponse: "fais ce qui te semble le plus pertinent"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("system_permission_blocked");
    expect(finalRun.autoBlockerCount).toBe(0);
    expect(finalRun.turn).toBe(2);

    const fakeState = await readFakeState(harness.fakeStatePath);
    expect(fakeState.index).toBe(2);
  });

  it("blocks when the same plan repeats too many times", async () => {
    const repeated = nextSteps("continue", "repeat this");
    const harness = await createHarness(["initial render", repeated, "executed one", repeated, "executed two", repeated], {
      loop: { maxStaleTurns: 10, maxRepeatedPlans: 2 }
    });

    const run = createRunState({ id: "run-repeat", target: harness.targetDir, config: harness.config, maxTurns: 10 });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("repeated_plan");
  });

  it("tries one JSON repair then blocks if the response is still invalid", async () => {
    const harness = await createHarness(["initial render", "not json", "still not json"]);
    const run = createRunState({ id: "run-invalid", target: harness.targetDir, config: harness.config, maxTurns: 5 });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config,
      initialPrompt: "start"
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("invalid_next_steps_json");
    expect(finalRun.turn).toBe(3);
  });


  it("consumes a queued user prompt before asking for new next steps", async () => {
    const harness = await createHarness(["user prompt handled", nextSteps("done", "")]);
    const run = createRunState({
      id: "run-queued-prompt",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "existing-session"
    });
    await saveRunState(harness.stateDir, run);
    await requestPromptRun(harness.stateDir, run.id, "Focus the next pass on checkout errors");

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    expect(finalRun.status).toBe("done");
    expect(finalRun.turn).toBe(2);

    const userPrompt = await readFile(path.join(harness.stateDir, "runs", run.id, "turn-001-prompt.md"), "utf8");
    expect(userPrompt).toContain("Focus the next pass on checkout errors");
    expect(userPrompt).toContain("Un message utilisateur vient d'être ajouté");
  });

  it("attaches by explicit Codex session and starts with next_steps", async () => {
    const harness = await createHarness([nextSteps("done", "")]);
    const run = createRunState({
      id: "run-attach-id",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "existing-session"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    expect(finalRun.status).toBe("done");
    expect(finalRun.turn).toBe(1);
    expect(finalRun.elapsedMs).toEqual(expect.any(Number));
    expect(finalRun.elapsedHuman).toEqual(expect.any(String));

    const fakeState = await readFakeState(harness.fakeStatePath);
    expect(fakeState.args[0]).toEqual(
      expect.arrayContaining(["exec", "resume", "existing-session", "--json"])
    );
    const prompt = await readFile(path.join(harness.stateDir, "runs", run.id, "turn-001-prompt.md"), "utf8");
    expect(prompt).toContain("Mission globale");
    expect(prompt).not.toContain("OpenClaw");
  });

  it("continues after done when autonomous mode is enabled", async () => {
    const harness = await createHarness([
      nextSteps("done", ""),
      "Je vais explorer le prochain axe utile.",
      nextSteps("continue", "run a validation"),
      "validation executed"
    ]);
    const run = createRunState({
      id: "run-continue-after-done",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 4,
      source: "attach",
      codexSessionId: "existing-session",
      mission: "Keep improving the target app",
      continueAfterDone: true
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("max_turns_reached");
    expect(finalRun.doneCount).toBe(1);
    expect(finalRun.emptyDoneCount).toBe(0);

    const doneFollowupPrompt = await readFile(
      path.join(harness.stateDir, "runs", run.id, "turn-002-prompt.md"),
      "utf8"
    );
    expect(doneFollowupPrompt).toContain("OK, cette sous-partie est terminée");
    expect(doneFollowupPrompt).toContain("Keep improving the target app");
    expect(doneFollowupPrompt).not.toContain("OpenClaw");

    const executePrompt = await readFile(path.join(harness.stateDir, "runs", run.id, "turn-004-prompt.md"), "utf8");
    expect(executePrompt).toContain("run a validation");
  });

  it("blocks after too many consecutive done answers in autonomous mode", async () => {
    const harness = await createHarness([nextSteps("done", ""), "no work left", nextSteps("done", "")], {
      loop: { maxConsecutiveDone: 1 }
    });
    const run = createRunState({
      id: "run-no-more-work",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 8,
      source: "attach",
      codexSessionId: "existing-session",
      mission: "Keep improving the target app",
      continueAfterDone: true
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("no_more_useful_work");
    expect(finalRun.doneCount).toBe(2);
    const notification = JSON.parse(await readFile(path.join(harness.stateDir, "runs", run.id, "notification.json"), "utf8"));
    expect(notification.reason).toBe("no_more_useful_work");
  });


  it("transitions Gyroly audit to writeup on the dedicated signal", async () => {
    const harness = await createHarness([transitionSteps("gyroly_audit_complete"), nextSteps("done", "")]);
    const run = createRunState({
      id: "run-gyroly-audit-transition",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "existing-session",
      gyrolyAuditMode: "audit",
      gyrolyAuditContext: {
        auditDir: "docs/audit/current",
        checkpoint: "C9",
        activeFinding: null,
        deploySha: null,
        deployTimeoutSec: null
      },
      gyrolyFixSeverityThreshold: "Grave"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({ stateDir: harness.stateDir, run, config: harness.config });

    expect(finalRun.status).toBe("done");
    expect(finalRun.gyrolyAuditMode).toBe("writeup");
    expect(finalRun.permissions).toEqual({ allowPush: false, allowDeployWait: false, allowCompact: true });
  });

  it("transitions Gyroly writeup to a sorted fix queue", async () => {
    const harness = await createHarness([transitionSteps("gyroly_writeup_complete"), nextSteps("done", "")]);
    await mkdir(path.join(harness.targetDir, "docs/audit/current"), { recursive: true });
    await writeFile(
      path.join(harness.targetDir, "docs/audit/current/classifications.md"),
      `| Finding | Checkpoint | Sévérité | Statut |
| --- | --- | --- | --- |
| PROD-AUDIT-200 | C9 | Moyen | pending |
| PROD-AUDIT-150 | C9 | Grave | pending |
| PROD-AUDIT-100 | C9 | Critique | pending |
`,
      "utf8"
    );
    const run = createRunState({
      id: "run-gyroly-writeup-transition",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "existing-session",
      gyrolyAuditMode: "writeup",
      gyrolyAuditContext: {
        auditDir: "docs/audit/current",
        checkpoint: "C9",
        activeFinding: null,
        deploySha: null,
        deployTimeoutSec: null
      },
      gyrolyFixSeverityThreshold: "Grave"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({ stateDir: harness.stateDir, run, config: harness.config });

    expect(finalRun.status).toBe("done");
    expect(finalRun.gyrolyAuditMode).toBe("fix");
    expect(finalRun.permissions).toEqual({ allowPush: true, allowDeployWait: true, allowCompact: true });
    expect(finalRun.gyrolyAuditContext?.activeFinding).toBe("PROD-AUDIT-100");
    expect(finalRun.gyrolyFixQueue.map((item) => item.findingId)).toEqual(["PROD-AUDIT-100", "PROD-AUDIT-150"]);
  });

  it("passes browser mode sandbox overrides to Codex", async () => {
    const harness = await createHarness([nextSteps("done", "")]);
    const run = createRunState({
      id: "run-browser-mode",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "existing-session",
      codexSandbox: "danger-full-access",
      codexApprovalPolicy: "never",
      browserMode: true
    });
    await saveRunState(harness.stateDir, run);

    await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    const fakeState = await readFakeState(harness.fakeStatePath);
    expect(fakeState.args[0]).toEqual(expect.arrayContaining(["-c", 'sandbox_mode="danger-full-access"']));
    expect(fakeState.args[0]).toEqual(expect.arrayContaining(["-c", 'approval_policy="never"']));
  });

  it("attaches by last session when no session id is stored", async () => {
    const harness = await createHarness([nextSteps("done", "")]);
    const run = createRunState({
      id: "run-attach-last",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: null
    });
    await saveRunState(harness.stateDir, run);

    await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    const fakeState = await readFakeState(harness.fakeStatePath);
    expect(fakeState.args[0]).toEqual(expect.arrayContaining(["exec", "resume", "--last", "--json"]));
  });

  it("blocks with an attach-specific message when first resume fails", async () => {
    const harness = await createHarness([""], {}, { exitCode: 9, stderr: "session not found" });
    const run = createRunState({
      id: "run-attach-fail",
      target: harness.targetDir,
      config: harness.config,
      maxTurns: 5,
      source: "attach",
      codexSessionId: "missing-session"
    });
    await saveRunState(harness.stateDir, run);

    const finalRun = await runOpenClawLoop({
      stateDir: harness.stateDir,
      run,
      config: harness.config
    });

    expect(finalRun.status).toBe("blocked");
    expect(finalRun.blocker?.reason).toBe("attach_resume_failed");
    const notification = JSON.parse(await readFile(path.join(harness.stateDir, "runs", run.id, "notification.json"), "utf8"));
    expect(notification.reason).toBe("attach_resume_failed");
  });
});

async function createHarness(
  responses: string[],
  configOverrides: HarnessOverrides = {},
  fakeOptions: { exitCode?: number; stderr?: string } = {}
): Promise<{ stateDir: string; targetDir: string; config: OpenClawConfig; fakeStatePath: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-loop-"));
  const stateDir = path.join(root, ".openclaw");
  const targetDir = path.join(root, "target");
  await mkdir(targetDir, { recursive: true });

  const fakeCodex = path.join(root, "fake-codex.cjs");
  const responsesPath = path.join(root, "responses.json");
  const fakeStatePath = path.join(root, "fake-state.json");

  await writeFile(responsesPath, JSON.stringify(responses), "utf8");
  await writeFile(fakeStatePath, JSON.stringify({ index: 0, args: [] }), "utf8");
  await writeFile(fakeCodex, fakeCodexScript(fakeOptions), "utf8");
  await chmod(fakeCodex, 0o755);

  process.env.OPENCLAW_FAKE_RESPONSES = responsesPath;
  process.env.OPENCLAW_FAKE_STATE = fakeStatePath;

  const config = ConfigSchema.parse({
    ...configOverrides,
    codex: {
      command: fakeCodex,
      sandbox: "workspace-write",
      approvalPolicy: "never",
      maxTurns: 10,
      turnTimeoutMinutes: 1,
      ...configOverrides.codex
    },
    notifications: {
      channels: ["file"],
      terminalBell: false,
      ...configOverrides.notifications
    }
  });

  return { stateDir, targetDir, config, fakeStatePath };
}

async function readFakeState(fakeStatePath: string): Promise<{ index: number; args: string[][] }> {
  return JSON.parse(await readFile(fakeStatePath, "utf8"));
}


function transitionSteps(transitionSignal: "gyroly_audit_complete" | "gyroly_writeup_complete"): string {
  return JSON.stringify({
    status: "continue",
    summary: transitionSignal,
    next_steps: [],
    blocking_reason: null,
    human_question: null,
    transition_signal: transitionSignal
  });
}

function nextSteps(status: "continue" | "done", description: string): string {
  return JSON.stringify({
    status,
    summary: status,
    next_steps:
      status === "continue"
        ? [{ id: "step-1", description, reason: "needed", risk: "low" }]
        : [],
    blocking_reason: null,
    human_question: null,
    transition_signal: null
  });
}

function fakeCodexScript(options: { exitCode?: number; stderr?: string }): string {
  return `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
fs.readFileSync(0, "utf8");

const responses = JSON.parse(fs.readFileSync(process.env.OPENCLAW_FAKE_RESPONSES, "utf8"));
const statePath = process.env.OPENCLAW_FAKE_STATE;
const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
const response = responses[state.index] ?? responses[responses.length - 1] ?? "";
state.index += 1;
state.args.push(args);
fs.writeFileSync(statePath, JSON.stringify(state));

const outputIndex = args.findIndex((arg) => arg === "-o" || arg === "--output-last-message");
if (outputIndex !== -1) {
  const outputPath = args[outputIndex + 1];
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, response);
}

console.log(JSON.stringify({ type: "session", session_id: "${SESSION_ID}" }));
${options.stderr ? `console.error(${JSON.stringify(options.stderr)});` : ""}
process.exit(${options.exitCode ?? 0});
`;
}
