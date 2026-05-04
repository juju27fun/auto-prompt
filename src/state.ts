import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { ConfigSchema, RunStateSchema, type Blocker, type OpenClawConfig, type RunState } from "./types.js";

export function resolveStateDir(stateDir: string, cwd = process.cwd()): string {
  return path.resolve(cwd, stateDir);
}

export function runsDir(stateDir: string): string {
  return path.join(stateDir, "runs");
}

export function runDir(stateDir: string, runId: string): string {
  return path.join(runsDir(stateDir), runId);
}

export function runStatePath(stateDir: string, runId: string): string {
  return path.join(runDir(stateDir, runId), "run.json");
}

export function stopRequestPath(stateDir: string, runId: string): string {
  return path.join(runDir(stateDir, runId), "stop-request.json");
}

export async function ensureStateDir(stateDir: string): Promise<void> {
  await mkdir(runsDir(stateDir), { recursive: true });
}

export async function loadConfig(stateDir: string): Promise<OpenClawConfig> {
  const configPath = path.join(stateDir, "config.yaml");
  if (!existsSync(configPath)) {
    return ConfigSchema.parse({});
  }

  const raw = await readFile(configPath, "utf8");
  const parsed = YAML.parse(raw) as unknown;
  return ConfigSchema.parse(parsed ?? {});
}

export function createRunState(input: {
  id: string;
  target: string;
  config: OpenClawConfig;
  maxTurns?: number | null;
  maxStaleTurns?: number;
  maxRepeatedPlans?: number;
  maxConsecutiveDone?: number;
  source?: "start" | "attach";
  codexSessionId?: string | null;
  codexSandbox?: OpenClawConfig["codex"]["sandbox"] | null;
  codexApprovalPolicy?: OpenClawConfig["codex"]["approvalPolicy"] | null;
  browserMode?: boolean;
  allowGitOps?: boolean;
  mission?: string | null;
  continueAfterDone?: boolean;
  autonomyPolicy?: string | null;
  autoBlockerResponse?: string | null;
}): RunState {
  const now = new Date().toISOString();
  return {
    id: input.id,
    source: input.source ?? "start",
    target: input.target,
    status: "running",
    codexSessionId: input.codexSessionId ?? null,
    codexSandbox: input.codexSandbox ?? null,
    codexApprovalPolicy: input.codexApprovalPolicy ?? null,
    browserMode: input.browserMode ?? false,
    allowGitOps: input.allowGitOps ?? false,
    mission: input.mission ?? null,
    continueAfterDone: input.continueAfterDone ?? false,
    doneCount: 0,
    emptyDoneCount: 0,
    maxConsecutiveDone: input.maxConsecutiveDone ?? input.config.loop.maxConsecutiveDone,
    autonomyPolicy: input.autonomyPolicy ?? input.autoBlockerResponse ?? null,
    autoBlockerResponse: input.autoBlockerResponse ?? null,
    autoBlockerCount: 0,
    attachedAt: input.source === "attach" ? now : null,
    blockedAt: null,
    completedAt: null,
    elapsedMs: null,
    elapsedHuman: null,
    turn: 0,
    startedAt: now,
    updatedAt: now,
    blocker: null,
    planHashes: [],
    finalRenderHashes: [],
    maxTurns: input.maxTurns !== undefined ? input.maxTurns : input.config.codex.maxTurns,
    maxStaleTurns: input.maxStaleTurns ?? input.config.loop.maxStaleTurns,
    maxRepeatedPlans: input.maxRepeatedPlans ?? input.config.loop.maxRepeatedPlans,
    turnTimeoutMinutes: input.config.codex.turnTimeoutMinutes
  };
}

export function clearRunOutcome(run: RunState): void {
  run.status = "running";
  run.blocker = null;
  run.blockedAt = null;
  run.completedAt = null;
  run.elapsedMs = null;
  run.elapsedHuman = null;
}

export async function saveRunState(stateDir: string, run: RunState): Promise<void> {
  await mkdir(runDir(stateDir, run.id), { recursive: true });
  run.updatedAt = new Date().toISOString();
  await writeFile(runStatePath(stateDir, run.id), `${JSON.stringify(run, null, 2)}\n`, "utf8");
}

export async function loadRunState(stateDir: string, runId: string): Promise<RunState> {
  const raw = await readFile(runStatePath(stateDir, runId), "utf8");
  return RunStateSchema.parse(JSON.parse(raw) as unknown);
}

export async function listRunStates(stateDir: string): Promise<RunState[]> {
  const dir = runsDir(stateDir);
  if (!existsSync(dir)) {
    return [];
  }

  const entries = await readdir(dir, { withFileTypes: true });
  const runs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        try {
          return await loadRunState(stateDir, entry.name);
        } catch {
          return null;
        }
      })
  );

  return runs.filter((run): run is RunState => run !== null).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function markBlocked(stateDir: string, run: RunState, blocker: Blocker): Promise<void> {
  run.status = "blocked";
  run.blocker = blocker;
  await saveRunState(stateDir, run);
}

export async function requestStopRun(stateDir: string, runId: string): Promise<RunState> {
  const run = await loadRunState(stateDir, runId);
  run.status = "stopped";
  run.blocker = {
    reason: "stopped_by_user",
    message: "Run stopped by user.",
    suggestedAction: "Resume the run if more work is needed."
  };
  await mkdir(runDir(stateDir, runId), { recursive: true });
  await writeFile(stopRequestPath(stateDir, runId), `${JSON.stringify({ requestedAt: new Date().toISOString() }, null, 2)}\n`, "utf8");
  await saveRunState(stateDir, run);
  return run;
}

export function isStopRequested(stateDir: string, runId: string): boolean {
  return existsSync(stopRequestPath(stateDir, runId));
}

export function createRunId(now = new Date()): string {
  return now.toISOString().replace(/[:.]/g, "-");
}
