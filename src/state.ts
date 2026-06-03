import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { ConfigSchema, PromptRequestSchema, RunStateSchema, type Blocker, type GyrolyAuditContext, type GyrolyAuditMode, type GyrolyFixQueueItem, type OpenClawConfig, type PromptRequest, type RunPermissions, type RunState } from "./types.js";

let promptRequestSequence = 0;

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

export function promptRequestPath(stateDir: string, runId: string, requestId = "pending"): string {
  return path.join(runDir(stateDir, runId), `prompt-request-${requestId}.json`);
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


export function defaultRunPermissions(mode: GyrolyAuditMode | null = null): RunPermissions {
  if (mode === "fix") {
    return { allowPush: true, allowDeployWait: true, allowCompact: true };
  }
  if (mode === "verify") {
    return { allowPush: false, allowDeployWait: true, allowCompact: true };
  }
  if (mode === "audit" || mode === "writeup") {
    return { allowPush: false, allowDeployWait: false, allowCompact: true };
  }
  return { allowPush: false, allowDeployWait: true, allowCompact: true };
}

export function resolveRunPermissions(
  mode: GyrolyAuditMode | null,
  allowGitOps: boolean,
  overrides: Partial<RunPermissions> | undefined
): RunPermissions {
  return {
    ...defaultRunPermissions(mode),
    ...(allowGitOps ? { allowPush: true } : {}),
    ...(overrides ?? {})
  };
}

export function applyGyrolyModeDefaults(run: RunState, mode: GyrolyAuditMode): void {
  run.gyrolyAuditMode = mode;
  run.permissions = resolveRunPermissions(mode, run.allowGitOps, undefined);
}

const GYROLY_SEVERITY_RANK = new Map<string, number>([
  ["Critique", 0],
  ["Grave", 1],
  ["Moyen", 2],
  ["Faible", 3]
]);

export function gyrolySeverityRank(severity: GyrolyFixQueueItem["severity"]): number {
  return GYROLY_SEVERITY_RANK.get(severity) ?? 99;
}

export function isGyrolySeverityAllowed(
  severity: GyrolyFixQueueItem["severity"],
  threshold: GyrolyFixQueueItem["severity"]
): boolean {
  return gyrolySeverityRank(severity) <= gyrolySeverityRank(threshold);
}

export function sortGyrolyFixQueue(queue: GyrolyFixQueueItem[]): GyrolyFixQueueItem[] {
  return [...queue].sort((a, b) => {
    const severityDiff = gyrolySeverityRank(a.severity) - gyrolySeverityRank(b.severity);
    return severityDiff || a.checkpoint.localeCompare(b.checkpoint) || a.findingId.localeCompare(b.findingId);
  });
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
  permissions?: Partial<RunPermissions>;
  mission?: string | null;
  gyrolyAuditMode?: GyrolyAuditMode | null;
  gyrolyAuditContext?: GyrolyAuditContext | null;
  gyrolyFixSeverityThreshold?: GyrolyFixQueueItem["severity"];
  gyrolyFixQueue?: GyrolyFixQueueItem[];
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
    permissions: resolveRunPermissions(input.gyrolyAuditMode ?? null, input.allowGitOps ?? false, input.permissions),
    mission: input.mission ?? null,
    gyrolyAuditMode: input.gyrolyAuditMode ?? null,
    gyrolyAuditContext: input.gyrolyAuditContext ?? null,
    gyrolyFixSeverityThreshold: input.gyrolyFixSeverityThreshold ?? "Faible",
    gyrolyFixQueue: input.gyrolyFixQueue ?? [],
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

export async function requestPromptRun(stateDir: string, runId: string, prompt: string): Promise<PromptRequest> {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error("Prompt cannot be empty.");
  }

  await mkdir(runDir(stateDir, runId), { recursive: true });
  const now = new Date().toISOString();
  const request = PromptRequestSchema.parse({
    id: createPromptRequestId(now),
    prompt: trimmed,
    requestedAt: now,
    consumedAt: null
  });
  await writeFile(promptRequestPath(stateDir, runId, request.id), `${JSON.stringify(request, null, 2)}\n`, "utf8");
  return request;
}

export async function listPendingPromptRequests(stateDir: string, runId: string): Promise<PromptRequest[]> {
  const dir = runDir(stateDir, runId);
  const entries = await readdir(dir).catch(() => []);
  const requests = await Promise.all(
    entries
      .filter((entry) => /^prompt-request-.+\.json$/.test(entry))
      .map(async (entry) => {
        try {
          const raw = await readFile(path.join(dir, entry), "utf8");
          const parsed = PromptRequestSchema.parse(JSON.parse(raw) as unknown);
          return parsed.consumedAt ? null : parsed;
        } catch {
          return null;
        }
      })
  );

  return requests
    .filter((request): request is PromptRequest => request !== null)
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id.localeCompare(b.id));
}

export async function consumeNextPromptRequest(stateDir: string, runId: string): Promise<PromptRequest | null> {
  const [request] = await listPendingPromptRequests(stateDir, runId);
  if (!request) {
    return null;
  }

  const consumed = PromptRequestSchema.parse({ ...request, consumedAt: new Date().toISOString() });
  const source = promptRequestPath(stateDir, runId, request.id);
  const target = promptRequestPath(stateDir, runId, `${request.id}-consumed`);
  await writeFile(source, `${JSON.stringify(consumed, null, 2)}\n`, "utf8");
  await rename(source, target).catch(async () => {
    await writeFile(target, `${JSON.stringify(consumed, null, 2)}\n`, "utf8");
  });
  return consumed;
}

function createPromptRequestId(now: string): string {
  promptRequestSequence = (promptRequestSequence + 1) % 1_000_000;
  return `${now.replace(/[:.]/g, "-")}-${String(promptRequestSequence).padStart(6, "0")}-${randomUUID()}`;
}

export function createRunId(now = new Date()): string {
  return now.toISOString().replace(/[:.]/g, "-");
}
