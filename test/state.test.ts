import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectsHumanNeed, hasStaleFinalRenders, isRepeatedPlan, isSystemPermissionBlocker } from "../src/blockers.js";
import { ConfigSchema, RunStateSchema } from "../src/types.js";
import { consumeNextPromptRequest, createRunState, listPendingPromptRequests, loadConfig, saveRunState, loadRunState, requestPromptRun } from "../src/state.js";

describe("state and config", () => {
  it("loads defaults when config is absent", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "openclaw-state-"));
    const config = await loadConfig(dir);

    expect(config.codex.command).toBe("codex");
    expect(config.codex.maxTurns).toBe(20);
    expect(config.loop.maxStaleTurns).toBe(3);
    expect(config.loop.maxConsecutiveDone).toBe(3);
  });

  it("loads yaml config with defaults", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "openclaw-state-"));
    await writeFile(
      path.join(dir, "config.yaml"),
      "codex:\n  command: fake-codex\nloop:\n  maxRepeatedPlans: 4\n",
      "utf8"
    );

    const config = await loadConfig(dir);
    expect(config.codex.command).toBe("fake-codex");
    expect(config.codex.sandbox).toBe("workspace-write");
    expect(config.loop.maxRepeatedPlans).toBe(4);
  });

  it("persists run transitions", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "openclaw-state-"));
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-1", target: dir, config });
    run.status = "stopped";
    await saveRunState(dir, run);

    const loaded = await loadRunState(dir, "run-1");
    expect(loaded.status).toBe("stopped");
    expect(loaded.continueAfterDone).toBe(false);
    expect(loaded.maxConsecutiveDone).toBe(3);
    expect(loaded.gyrolyAuditMode).toBeNull();
    expect(loaded.gyrolyAuditContext).toBeNull();
    expect(loaded.permissions).toEqual({ allowPush: false, allowDeployWait: true, allowCompact: true });
    expect(loaded.gyrolyFixSeverityThreshold).toBe("Faible");
    expect(loaded.gyrolyFixQueue).toEqual([]);
  });


  it("persists Gyroly audit mode context", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "openclaw-state-"));
    const config = ConfigSchema.parse({});
    const run = createRunState({
      id: "run-gyroly-mode",
      target: dir,
      config,
      gyrolyAuditMode: "fix",
      gyrolyAuditContext: {
        auditDir: "docs/audit/current",
        checkpoint: "C4",
        activeFinding: "PROD-AUDIT-999",
        deploySha: null,
        deployTimeoutSec: null
      }
    });
    await saveRunState(dir, run);

    const loaded = await loadRunState(dir, run.id);
    expect(loaded.gyrolyAuditMode).toBe("fix");
    expect(loaded.gyrolyAuditContext?.checkpoint).toBe("C4");
    expect(loaded.gyrolyAuditContext?.activeFinding).toBe("PROD-AUDIT-999");
  });


  it("uses Gyroly permission defaults by mode", () => {
    const config = ConfigSchema.parse({});

    expect(createRunState({ id: "audit", target: "/tmp", config, gyrolyAuditMode: "audit" }).permissions).toEqual({
      allowPush: false,
      allowDeployWait: false,
      allowCompact: true
    });
    expect(createRunState({ id: "fix", target: "/tmp", config, gyrolyAuditMode: "fix", allowGitOps: true }).permissions).toEqual({
      allowPush: true,
      allowDeployWait: true,
      allowCompact: true
    });
    expect(createRunState({ id: "verify", target: "/tmp", config, gyrolyAuditMode: "verify" }).permissions).toEqual({
      allowPush: false,
      allowDeployWait: true,
      allowCompact: true
    });
  });

  it("loads older run states with permission and queue defaults", () => {
    const parsed = RunStateSchema.parse({
      id: "old-run",
      source: "start",
      target: "/tmp",
      status: "running",
      codexSessionId: null,
      browserMode: false,
      allowGitOps: false,
      mission: null,
      gyrolyAuditMode: null,
      gyrolyAuditContext: null,
      continueAfterDone: false,
      doneCount: 0,
      emptyDoneCount: 0,
      maxConsecutiveDone: 3,
      autonomyPolicy: null,
      autoBlockerResponse: null,
      autoBlockerCount: 0,
      attachedAt: null,
      blockedAt: null,
      completedAt: null,
      elapsedMs: null,
      elapsedHuman: null,
      turn: 0,
      startedAt: "2026-05-03T10:00:00.000Z",
      updatedAt: "2026-05-03T10:00:00.000Z",
      blocker: null,
      planHashes: [],
      finalRenderHashes: [],
      maxTurns: 20,
      maxStaleTurns: 3,
      maxRepeatedPlans: 2,
      turnTimeoutMinutes: 45
    });

    expect(parsed.permissions).toEqual({ allowPush: false, allowDeployWait: true, allowCompact: true });
    expect(parsed.gyrolyFixSeverityThreshold).toBe("Faible");
    expect(parsed.gyrolyFixQueue).toEqual([]);
  });

  it("persists and consumes prompt requests in FIFO order", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "openclaw-state-"));
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-prompts", target: dir, config });
    await saveRunState(dir, run);

    const first = await requestPromptRun(dir, run.id, " first prompt ");
    const second = await requestPromptRun(dir, run.id, "second prompt");

    const pending = await listPendingPromptRequests(dir, run.id);
    expect(pending.map((request) => request.prompt)).toEqual(["first prompt", "second prompt"]);

    const consumed = await consumeNextPromptRequest(dir, run.id);
    expect(consumed?.id).toBe(first.id);
    expect(consumed?.consumedAt).toEqual(expect.any(String));

    const remaining = await listPendingPromptRequests(dir, run.id);
    expect(remaining.map((request) => request.id)).toEqual([second.id]);
  });
});

describe("blocker detection", () => {
  it("detects repeated plans after the configured threshold", () => {
    const config = ConfigSchema.parse({ loop: { maxRepeatedPlans: 2 } });
    const run = createRunState({ id: "run-1", target: "/tmp", config });
    run.planHashes.push("a", "b", "a", "a");

    expect(isRepeatedPlan(run, "a")).toBe(true);
  });

  it("detects stale final renders", () => {
    const config = ConfigSchema.parse({ loop: { maxStaleTurns: 3 } });
    const run = createRunState({ id: "run-1", target: "/tmp", config });
    run.finalRenderHashes.push("same", "same", "same");

    expect(hasStaleFinalRenders(run)).toBe(true);
  });

  it("detects explicit human needs", () => {
    expect(detectsHumanNeed("I cannot continue without a human decision about credentials.")).toBe(true);
    expect(detectsHumanNeed("All files were updated successfully.")).toBe(false);
  });

  it("detects system permission blockers that auto-answer cannot resolve", () => {
    expect(isSystemPermissionBlocker("bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted")).toBe(true);
    expect(isSystemPermissionBlocker("fs sandbox helper failed with status exit status: 1")).toBe(true);
    expect(isSystemPermissionBlocker("Which implementation option should I choose?")).toBe(false);
  });
});
