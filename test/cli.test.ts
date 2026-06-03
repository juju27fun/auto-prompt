import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";
import { createRunState, loadConfig, loadRunState, runsDir, saveRunState } from "../src/state.js";

let previousResponsesEnv: string | undefined;
let previousStateEnv: string | undefined;

beforeEach(() => {
  previousResponsesEnv = process.env.OPENCLAW_FAKE_RESPONSES;
  previousStateEnv = process.env.OPENCLAW_FAKE_STATE;
});

afterEach(() => {
  process.env.OPENCLAW_FAKE_RESPONSES = previousResponsesEnv;
  process.env.OPENCLAW_FAKE_STATE = previousStateEnv;
  vi.restoreAllMocks();
});

describe("CLI attach", () => {
  it("rejects attach without an explicit session or --last", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-cli-"));
    const target = path.join(root, "target");
    await mkdir(target);

    await expect(
      main(["node", "openclaw", "attach", "--target", target, "--state-dir", path.join(root, ".openclaw")])
    ).rejects.toThrow("Attach requires exactly one");
  });

  it("rejects attach with both explicit session and --last", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-cli-"));
    const target = path.join(root, "target");
    await mkdir(target);

    await expect(
      main([
        "node",
        "openclaw",
        "attach",
        "--target",
        target,
        "--codex-session",
        "abc",
        "--last",
        "--state-dir",
        path.join(root, ".openclaw")
      ])
    ).rejects.toThrow("Attach requires exactly one");
  });

  it("requires a mission for autonomous attach", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-cli-"));
    const target = path.join(root, "target");
    await mkdir(target);

    await expect(
      main([
        "node",
        "openclaw",
        "attach",
        "--target",
        target,
        "--codex-session",
        "abc",
        "--continue-after-done",
        "--state-dir",
        path.join(root, ".openclaw")
      ])
    ).rejects.toThrow("requires --mission");
  });

  it("creates an attached run from the public command", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    expect(runIds).toHaveLength(1);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.source).toBe("attach");
    expect(run.codexSessionId).toBe("existing-session");
    expect(run.status).toBe("done");
  });

  it("persists allow-browser settings on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--allow-browser",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.browserMode).toBe(true);
    expect(run.codexSandbox).toBe("danger-full-access");
    expect(run.codexApprovalPolicy).toBe("never");
  });

  it("persists allow-git-ops settings on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--allow-git-ops",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.allowGitOps).toBe(true);
  });


  it("persists auto blocker answer on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--auto-answer-blockers",
      "fais ce qui te semble le plus pertinent",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.autoBlockerResponse).toBe("fais ce qui te semble le plus pertinent");
  });


  it("persists Gyroly fix mode on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--gyroly-mode",
      "fix",
      "--gyroly-checkpoint",
      "C9",
      "--gyroly-active-finding",
      "PROD-AUDIT-123",
      "--gyroly-audit-dir",
      "docs/audit/current",
      "--gyroly-fix-severity-threshold",
      "Grave",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.gyrolyAuditMode).toBe("fix");
    expect(run.gyrolyAuditContext?.checkpoint).toBe("C9");
    expect(run.gyrolyAuditContext?.activeFinding).toBe("PROD-AUDIT-123");
    expect(run.gyrolyFixSeverityThreshold).toBe("Grave");
  });

  it("rejects Gyroly verify mode without deploy inputs", async () => {
    const harness = await createCliHarness();

    await expect(
      main([
        "node",
        "openclaw",
        "attach",
        "--target",
        harness.target,
        "--codex-session",
        "existing-session",
        "--gyroly-mode",
        "verify",
        "--gyroly-checkpoint",
        "C1",
        "--state-dir",
        harness.stateDir
      ])
    ).rejects.toThrow("requires --deploy-sha");
  });

  it("switches a blocked run to Gyroly verify mode", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const config = await loadConfig(harness.stateDir);
    const run = createRunState({
      id: "gyroly-blocked-run",
      target: harness.target,
      config,
      codexSessionId: "existing-session",
      maxTurns: 4
    });
    run.status = "blocked";
    run.blocker = { reason: "manual", message: "manual", suggestedAction: "switch mode" };
    await saveRunState(harness.stateDir, run);

    await main([
      "node",
      "openclaw",
      "gyroly-mode",
      "gyroly-blocked-run",
      "--mode",
      "verify",
      "--checkpoint",
      "C2",
      "--deploy-sha",
      "abc1234",
      "--deploy-timeout-sec",
      "900",
      "--state-dir",
      harness.stateDir
    ]);

    const updated = await loadRunState(harness.stateDir, run.id);
    expect(updated.gyrolyAuditMode).toBe("verify");
    expect(updated.gyrolyAuditContext?.checkpoint).toBe("C2");
    expect(updated.gyrolyAuditContext?.deploySha).toBe("abc1234");
    expect(updated.status).toBe("done");

    const prompt = await readFile(path.join(harness.stateDir, "runs", run.id, "turn-001-prompt.md"), "utf8");
    expect(prompt).toContain("Le mode audit Gyroly vient de passer à verify");
    expect(prompt).toContain("abc1234");
  });

  it("persists relaxed loop thresholds on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--max-turns",
      "100",
      "--max-stale-turns",
      "12",
      "--max-repeated-plans",
      "8",
      "--max-consecutive-done",
      "6",
      "--state-dir",
      harness.stateDir
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.maxTurns).toBe(100);
    expect(run.maxStaleTurns).toBe(12);
    expect(run.maxRepeatedPlans).toBe(8);
    expect(run.maxConsecutiveDone).toBe(6);
  });

  it("allows unlimited turns on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--max-turns",
      "unlimited",
      "--state-dir",
      harness.stateDir
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.maxTurns).toBeNull();
  });

  it("persists mission and continue-after-done settings on attach", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);

    await main([
      "node",
      "openclaw",
      "attach",
      "--target",
      harness.target,
      "--codex-session",
      "existing-session",
      "--mission",
      "Continue APP_VERCEL fixes",
      "--continue-after-done",
      "--autonomy-policy",
      "Choose local reversible work",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "4"
    ]);

    const runIds = await listRunIds(harness.stateDir);
    const run = await loadRunState(harness.stateDir, runIds[0]);
    expect(run.mission).toBe("Continue APP_VERCEL fixes");
    expect(run.continueAfterDone).toBe(true);
    expect(run.autonomyPolicy).toBe("Choose local reversible work");
  });

  it("updates max turns when resuming a blocked run", async () => {
    const harness = await createCliHarness();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const config = await loadConfig(harness.stateDir);
    const run = createRunState({
      id: "blocked-run",
      target: harness.target,
      config,
      codexSessionId: "existing-session",
      maxTurns: 2
    });
    run.status = "blocked";
    run.blocker = {
      reason: "manual",
      message: "manual",
      suggestedAction: "resume"
    };
    await saveRunState(harness.stateDir, run);

    await main([
      "node",
      "openclaw",
      "resume",
      "blocked-run",
      "--state-dir",
      harness.stateDir,
      "--max-turns",
      "100",
      "--max-stale-turns",
      "12",
      "--max-repeated-plans",
      "8",
      "--max-consecutive-done",
      "6"
    ]);

    const resumed = await loadRunState(harness.stateDir, "blocked-run");
    expect(resumed.maxTurns).toBe(100);
    expect(resumed.maxStaleTurns).toBe(12);
    expect(resumed.maxRepeatedPlans).toBe(8);
    expect(resumed.maxConsecutiveDone).toBe(6);
    expect(resumed.status).toBe("done");
  });

  it("prints a handoff prompt", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await main(["node", "openclaw", "handoff-prompt"]);

    expect(log).toHaveBeenCalledWith(expect.stringContaining("openclaw attach --target"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("handoff.md"));
  });
});

async function createCliHarness(): Promise<{ root: string; stateDir: string; target: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-cli-"));
  const stateDir = path.join(root, ".openclaw");
  const target = path.join(root, "target");
  await mkdir(target);

  const fakeCodex = path.join(root, "fake-codex.cjs");
  const responsesPath = path.join(root, "responses.json");
  const fakeStatePath = path.join(root, "fake-state.json");

  await writeFile(
    responsesPath,
    JSON.stringify([
      JSON.stringify({
        status: "done",
        summary: "done",
        next_steps: [],
        blocking_reason: null,
        human_question: null
      })
    ]),
    "utf8"
  );
  await writeFile(fakeStatePath, JSON.stringify({ index: 0, args: [] }), "utf8");
  await writeFile(fakeCodex, fakeCodexScript(), "utf8");
  await chmod(fakeCodex, 0o755);
  await mkdir(stateDir, { recursive: true });
  await writeFile(
    path.join(stateDir, "config.yaml"),
    `codex:\n  command: ${JSON.stringify(fakeCodex)}\n  turnTimeoutMinutes: 1\nnotifications:\n  channels:\n    - file\n`,
    "utf8"
  );

  process.env.OPENCLAW_FAKE_RESPONSES = responsesPath;
  process.env.OPENCLAW_FAKE_STATE = fakeStatePath;

  return { root, stateDir, target };
}

async function listRunIds(stateDir: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  return readdir(runsDir(stateDir));
}

function fakeCodexScript(): string {
  return `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

fs.readFileSync(0, "utf8");
const args = process.argv.slice(2);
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

console.log(JSON.stringify({ type: "session", session_id: "22222222-2222-4222-8222-222222222222" }));
`;
}
