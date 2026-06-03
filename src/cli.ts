#!/usr/bin/env node
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { renderHandoffPrompt } from "./handoff.js";
import { runOpenClawLoop } from "./loop.js";
import { startMonitor } from "./monitor.js";
import {
  createRunId,
  createRunState,
  ensureStateDir,
  listRunStates,
  loadConfig,
  loadRunState,
  requestPromptRun,
  requestStopRun,
  resolveStateDir,
  saveRunState,
  clearRunOutcome,
  resolveRunPermissions
} from "./state.js";
import type { GyrolyAuditContext, GyrolyAuditMode, GyrolySeverity, OpenClawConfig, RunPermissions, RunState } from "./types.js";

export async function main(argv = process.argv): Promise<void> {
  const program = new Command();

  program
    .name("openclaw")
    .description("Minimal Codex loop supervisor")
    .version("0.0.0");

  program
    .command("start")
    .requiredOption("--target <path>", "Target repository path")
    .requiredOption("--prompt <text-or-file>", "Initial prompt text or path to a prompt file")
    .option("--max-turns <value>", "Maximum Codex turns, or unlimited")
    .option("--max-stale-turns <number>", "Maximum similar final renders before blocking", parseInteger)
    .option("--max-repeated-plans <number>", "Maximum repeated next_steps plans before blocking", parseInteger)
    .option("--max-consecutive-done <number>", "Maximum consecutive done answers before blocking in continue-after-done mode", parseInteger)
    .option("--mission <text-or-file>", "Long-running mission text or path to a mission file")
    .option("--continue-after-done", "Treat done as a transition and ask for the next useful axis")
    .option("--allow-browser", "Run Codex with danger-full-access for browser automation")
    .option("--allow-git-ops", "Allow Codex to commit, push, merge, and run Git workflow commands")
    .option("--allow-push", "Allow push, merge, run fix push, and run merge")
    .option("--deny-push", "Disallow push, merge, run fix push, and run merge")
    .option("--allow-deploy-wait", "Allow deployment wait commands")
    .option("--deny-deploy-wait", "Disallow deployment wait commands")
    .option("--allow-compact", "Allow /compact")
    .option("--deny-compact", "Disallow /compact")
    .option("--autonomy-policy <text-or-file>", "Autonomy policy text or path to a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
    .option("--gyroly-mode <audit|writeup|fix|verify>", "Gyroly production audit mode")
    .option("--gyroly-audit-dir <path>", "Gyroly audit folder", "docs/audit/production-2026-05-30")
    .option("--gyroly-checkpoint <id>", "Gyroly audit checkpoint, for example C1")
    .option("--gyroly-active-finding <id>", "Gyroly active finding for fix mode")
    .option("--gyroly-fix-severity-threshold <severity>", "Minimum Gyroly severity to fix: Critique, Grave, Moyen, or Faible", parseGyrolySeverity)
    .option("--deploy-sha <sha>", "Expected deployed SHA for Gyroly verify mode")
    .option("--deploy-timeout-sec <seconds>", "Deploy wait timeout in seconds", parseInteger)
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(async (options: {
      target: string;
      prompt: string;
      maxTurns?: number | string | null;
      maxStaleTurns?: number;
      maxRepeatedPlans?: number;
      maxConsecutiveDone?: number;
      mission?: string;
      continueAfterDone?: boolean;
      allowBrowser?: boolean;
      allowGitOps?: boolean;
      allowPush?: boolean;
      denyPush?: boolean;
      allowDeployWait?: boolean;
      denyDeployWait?: boolean;
      allowCompact?: boolean;
      denyCompact?: boolean;
      autonomyPolicy?: string;
      autoAnswerBlockers?: string;
      gyrolyMode?: string;
      gyrolyAuditDir?: string;
      gyrolyCheckpoint?: string;
      gyrolyActiveFinding?: string;
      gyrolyFixSeverityThreshold?: GyrolySeverity;
      deploySha?: string;
      deployTimeoutSec?: number;
      stateDir: string;
    }) => {
      const stateDir = resolveStateDir(options.stateDir);
      await ensureStateDir(stateDir);
      const config = await loadConfig(stateDir);
      const target = path.resolve(options.target);
      assertTargetExists(target);
      const initialPrompt = await resolvePrompt(options.prompt);
      const mission = options.mission ? await resolvePrompt(options.mission) : initialPrompt;
      const autonomyPolicy = await resolveAutonomyPolicy(options.autonomyPolicy, options.autoAnswerBlockers);
      const gyrolyAudit = resolveGyrolyAuditOptions(options);

      const run = createRunState({
        id: createRunId(),
        target,
        config,
        maxTurns: normalizeMaxTurns(options.maxTurns),
        maxStaleTurns: options.maxStaleTurns,
        maxRepeatedPlans: options.maxRepeatedPlans,
        maxConsecutiveDone: options.maxConsecutiveDone,
        mission,
        gyrolyAuditMode: gyrolyAudit.mode,
        gyrolyAuditContext: gyrolyAudit.context,
        gyrolyFixSeverityThreshold: options.gyrolyFixSeverityThreshold,
        continueAfterDone: options.continueAfterDone ?? false,
        ...browserOverrides(options.allowBrowser),
        allowGitOps: options.allowGitOps ?? false,
        permissions: collectPermissionOverrides(options),
        autonomyPolicy,
        autoBlockerResponse: options.autoAnswerBlockers ?? null
      });
      await saveRunState(stateDir, run);

      const finalRun = await runOpenClawLoop({ stateDir, run, config, initialPrompt });
      printRunSummary(finalRun);
    });

  program
    .command("attach")
    .requiredOption("--target <path>", "Target repository path")
    .option("--codex-session <id>", "Existing Codex conversation/session id")
    .option("--last", "Resume the most recent Codex session for the target cwd")
    .option("--max-turns <value>", "Maximum Codex turns, or unlimited")
    .option("--max-stale-turns <number>", "Maximum similar final renders before blocking", parseInteger)
    .option("--max-repeated-plans <number>", "Maximum repeated next_steps plans before blocking", parseInteger)
    .option("--max-consecutive-done <number>", "Maximum consecutive done answers before blocking in continue-after-done mode", parseInteger)
    .option("--mission <text-or-file>", "Long-running mission text or path to a mission file")
    .option("--continue-after-done", "Treat done as a transition and ask for the next useful axis")
    .option("--allow-browser", "Run Codex with danger-full-access for browser automation")
    .option("--allow-git-ops", "Allow Codex to commit, push, merge, and run Git workflow commands")
    .option("--allow-push", "Allow push, merge, run fix push, and run merge")
    .option("--deny-push", "Disallow push, merge, run fix push, and run merge")
    .option("--allow-deploy-wait", "Allow deployment wait commands")
    .option("--deny-deploy-wait", "Disallow deployment wait commands")
    .option("--allow-compact", "Allow /compact")
    .option("--deny-compact", "Disallow /compact")
    .option("--autonomy-policy <text-or-file>", "Autonomy policy text or path to a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
    .option("--gyroly-mode <audit|writeup|fix|verify>", "Gyroly production audit mode")
    .option("--gyroly-audit-dir <path>", "Gyroly audit folder", "docs/audit/production-2026-05-30")
    .option("--gyroly-checkpoint <id>", "Gyroly audit checkpoint, for example C1")
    .option("--gyroly-active-finding <id>", "Gyroly active finding for fix mode")
    .option("--gyroly-fix-severity-threshold <severity>", "Minimum Gyroly severity to fix: Critique, Grave, Moyen, or Faible", parseGyrolySeverity)
    .option("--deploy-sha <sha>", "Expected deployed SHA for Gyroly verify mode")
    .option("--deploy-timeout-sec <seconds>", "Deploy wait timeout in seconds", parseInteger)
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(
      async (options: {
        target: string;
        codexSession?: string;
        last?: boolean;
        maxTurns?: number | string | null;
        maxStaleTurns?: number;
        maxRepeatedPlans?: number;
        maxConsecutiveDone?: number;
        mission?: string;
        continueAfterDone?: boolean;
        allowBrowser?: boolean;
        allowGitOps?: boolean;
        allowPush?: boolean;
        denyPush?: boolean;
        allowDeployWait?: boolean;
        denyDeployWait?: boolean;
        allowCompact?: boolean;
        denyCompact?: boolean;
        autonomyPolicy?: string;
        autoAnswerBlockers?: string;
        gyrolyMode?: string;
        gyrolyAuditDir?: string;
        gyrolyCheckpoint?: string;
        gyrolyActiveFinding?: string;
        gyrolyFixSeverityThreshold?: GyrolySeverity;
        deploySha?: string;
        deployTimeoutSec?: number;
        stateDir: string;
      }) => {
        validateAttachOptions(options);
        validateAutonomousAttachOptions(options);

        const stateDir = resolveStateDir(options.stateDir);
        await ensureStateDir(stateDir);
        const config = await loadConfig(stateDir);
        const target = path.resolve(options.target);
        assertTargetExists(target);
        const mission = options.mission ? await resolvePrompt(options.mission) : null;
        const autonomyPolicy = await resolveAutonomyPolicy(options.autonomyPolicy, options.autoAnswerBlockers);
        const gyrolyAudit = resolveGyrolyAuditOptions(options);

        if (options.last) {
          console.warn(
            "Warning: --last reprend la dernière session Codex enregistrée pour le cwd cible. Utilise --codex-session <id> si tu veux éviter toute ambiguïté."
          );
        }

        const run = createRunState({
          id: createRunId(),
          target,
          config,
          maxTurns: normalizeMaxTurns(options.maxTurns),
          maxStaleTurns: options.maxStaleTurns,
          maxRepeatedPlans: options.maxRepeatedPlans,
          maxConsecutiveDone: options.maxConsecutiveDone,
          source: "attach",
          codexSessionId: options.last ? null : options.codexSession ?? null,
          mission,
          gyrolyAuditMode: gyrolyAudit.mode,
          gyrolyAuditContext: gyrolyAudit.context,
          gyrolyFixSeverityThreshold: options.gyrolyFixSeverityThreshold,
          continueAfterDone: options.continueAfterDone ?? false,
          ...browserOverrides(options.allowBrowser),
          allowGitOps: options.allowGitOps ?? false,
          permissions: collectPermissionOverrides(options),
          autonomyPolicy,
          autoBlockerResponse: options.autoAnswerBlockers ?? null
        });
        await saveRunState(stateDir, run);

        const finalRun = await runOpenClawLoop({ stateDir, run, config });
        printRunSummary(finalRun);
      }
    );

  program
    .command("resume")
    .argument("<run-id>", "Run id to resume")
    .option("--max-turns <value>", "Override the maximum Codex turns for this run, or unlimited")
    .option("--max-stale-turns <number>", "Override maximum similar final renders before blocking", parseInteger)
    .option("--max-repeated-plans <number>", "Override maximum repeated next_steps plans before blocking", parseInteger)
    .option("--max-consecutive-done <number>", "Override maximum consecutive done answers before blocking", parseInteger)
    .option("--mission <text-or-file>", "Replace the run mission with text or a mission file")
    .option("--continue-after-done", "Treat done as a transition and ask for the next useful axis")
    .option("--allow-browser", "Run Codex with danger-full-access for browser automation")
    .option("--allow-git-ops", "Allow Codex to commit, push, merge, and run Git workflow commands")
    .option("--allow-push", "Allow push, merge, run fix push, and run merge")
    .option("--deny-push", "Disallow push, merge, run fix push, and run merge")
    .option("--allow-deploy-wait", "Allow deployment wait commands")
    .option("--deny-deploy-wait", "Disallow deployment wait commands")
    .option("--allow-compact", "Allow /compact")
    .option("--deny-compact", "Disallow /compact")
    .option("--autonomy-policy <text-or-file>", "Replace the autonomy policy with text or a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
    .option("--gyroly-mode <audit|writeup|fix|verify>", "Gyroly production audit mode")
    .option("--gyroly-audit-dir <path>", "Gyroly audit folder", "docs/audit/production-2026-05-30")
    .option("--gyroly-checkpoint <id>", "Gyroly audit checkpoint, for example C1")
    .option("--gyroly-active-finding <id>", "Gyroly active finding for fix mode")
    .option("--gyroly-fix-severity-threshold <severity>", "Minimum Gyroly severity to fix: Critique, Grave, Moyen, or Faible", parseGyrolySeverity)
    .option("--deploy-sha <sha>", "Expected deployed SHA for Gyroly verify mode")
    .option("--deploy-timeout-sec <seconds>", "Deploy wait timeout in seconds", parseInteger)
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(
      async (
        runId: string,
        options: {
          maxTurns?: number | string | null;
          maxStaleTurns?: number;
          maxRepeatedPlans?: number;
          maxConsecutiveDone?: number;
          mission?: string;
          continueAfterDone?: boolean;
          allowBrowser?: boolean;
          allowGitOps?: boolean;
          allowPush?: boolean;
          denyPush?: boolean;
          allowDeployWait?: boolean;
          denyDeployWait?: boolean;
          allowCompact?: boolean;
          denyCompact?: boolean;
          autonomyPolicy?: string;
          autoAnswerBlockers?: string;
          gyrolyMode?: string;
          gyrolyAuditDir?: string;
          gyrolyCheckpoint?: string;
          gyrolyActiveFinding?: string;
          gyrolyFixSeverityThreshold?: GyrolySeverity;
          deploySha?: string;
          deployTimeoutSec?: number;
          stateDir: string;
        }
      ) => {
      const stateDir = resolveStateDir(options.stateDir);
      const config = await loadConfig(stateDir);
      const run = await loadRunState(stateDir, runId);

      if (run.status === "stopped" || (run.status === "done" && !options.continueAfterDone)) {
        printRunSummary(run);
        return;
      }

      clearRunOutcome(run);
      if (options.maxTurns !== undefined) {
        const maxTurns = normalizeMaxTurns(options.maxTurns);
        if (maxTurns !== undefined) {
          run.maxTurns = maxTurns;
        }
      }
      if (options.maxStaleTurns) {
        run.maxStaleTurns = options.maxStaleTurns;
      }
      if (options.maxRepeatedPlans) {
        run.maxRepeatedPlans = options.maxRepeatedPlans;
      }
      if (options.maxConsecutiveDone) {
        run.maxConsecutiveDone = options.maxConsecutiveDone;
      }
      if (options.mission) {
        run.mission = await resolvePrompt(options.mission);
      }
      if (options.continueAfterDone) {
        run.continueAfterDone = true;
      }
      if (options.allowBrowser) {
        applyBrowserMode(run);
      }
      if (options.allowGitOps) {
        run.allowGitOps = true;
        run.permissions.allowPush = true;
      }
      const permissionOverrides = collectPermissionOverrides(options);
      if (permissionOverrides) {
        run.permissions = { ...run.permissions, ...permissionOverrides };
      }
      if (options.autonomyPolicy) {
        run.autonomyPolicy = await resolvePrompt(options.autonomyPolicy);
      }
      if (options.autoAnswerBlockers) {
        run.autoBlockerResponse = options.autoAnswerBlockers;
        run.autonomyPolicy = options.autoAnswerBlockers;
      }
      if (options.gyrolyFixSeverityThreshold) {
        run.gyrolyFixSeverityThreshold = options.gyrolyFixSeverityThreshold;
      }
      const gyrolyAudit = resolveGyrolyAuditOptions(options, { allowAbsent: true });
      if (gyrolyAudit.mode) {
        run.gyrolyAuditMode = gyrolyAudit.mode;
        run.gyrolyAuditContext = gyrolyAudit.context;
        run.permissions = resolveRunPermissions(gyrolyAudit.mode, run.allowGitOps, permissionOverrides ?? undefined);
      }
      await saveRunState(stateDir, run);
      const finalRun = await runOpenClawLoop({ stateDir, run, config });
      printRunSummary(finalRun);
      }
    );

  program
    .command("gyroly-mode")
    .argument("<run-id>", "Run id to update")
    .requiredOption("--mode <audit|writeup|fix|verify>", "Gyroly production audit mode")
    .option("--audit-dir <path>", "Gyroly audit folder", "docs/audit/production-2026-05-30")
    .requiredOption("--checkpoint <id>", "Gyroly audit checkpoint")
    .option("--active-finding <id>", "Gyroly active finding for fix mode")
    .option("--gyroly-fix-severity-threshold <severity>", "Minimum Gyroly severity to fix: Critique, Grave, Moyen, or Faible", parseGyrolySeverity)
    .option("--deploy-sha <sha>", "Expected deployed SHA for verify mode")
    .option("--deploy-timeout-sec <seconds>", "Deploy wait timeout in seconds", parseInteger)
    .option("--allow-push", "Allow push, merge, run fix push, and run merge")
    .option("--deny-push", "Disallow push, merge, run fix push, and run merge")
    .option("--allow-deploy-wait", "Allow deployment wait commands")
    .option("--deny-deploy-wait", "Disallow deployment wait commands")
    .option("--allow-compact", "Allow /compact")
    .option("--deny-compact", "Disallow /compact")
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(async (runId: string, options: {
      mode: string;
      auditDir?: string;
      checkpoint: string;
      activeFinding?: string;
      gyrolyFixSeverityThreshold?: GyrolySeverity;
      deploySha?: string;
      deployTimeoutSec?: number;
      allowPush?: boolean;
      denyPush?: boolean;
      allowDeployWait?: boolean;
      denyDeployWait?: boolean;
      allowCompact?: boolean;
      denyCompact?: boolean;
      stateDir: string;
    }) => {
      const stateDir = resolveStateDir(options.stateDir);
      const config = await loadConfig(stateDir);
      const run = await loadRunState(stateDir, runId);
      if (run.status === "done" || run.status === "stopped") {
        throw new Error(`Cannot switch Gyroly mode for a ${run.status} run.`);
      }

      const gyrolyAudit = resolveGyrolyAuditOptions({
        gyrolyMode: options.mode,
        gyrolyAuditDir: options.auditDir,
        gyrolyCheckpoint: options.checkpoint,
        gyrolyActiveFinding: options.activeFinding,
        gyrolyFixSeverityThreshold: options.gyrolyFixSeverityThreshold,
        deploySha: options.deploySha,
        deployTimeoutSec: options.deployTimeoutSec
      });
      run.gyrolyAuditMode = gyrolyAudit.mode;
      run.gyrolyAuditContext = gyrolyAudit.context;
      run.permissions = resolveRunPermissions(gyrolyAudit.mode, run.allowGitOps, collectPermissionOverrides(options));
      run.gyrolyFixSeverityThreshold = options.gyrolyFixSeverityThreshold ?? run.gyrolyFixSeverityThreshold;
      const wasBlocked = run.status === "blocked";
      if (wasBlocked) {
        clearRunOutcome(run);
      }
      await saveRunState(stateDir, run);
      await requestPromptRun(stateDir, run.id, renderGyrolyModeSwitchPrompt(run));
      const finalRun = wasBlocked ? await runOpenClawLoop({ stateDir, run, config }) : run;
      printRunSummary(finalRun);
    });

  program
    .command("status")
    .argument("[run-id]", "Optional run id")
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(async (runId: string | undefined, options: { stateDir: string }) => {
      const stateDir = resolveStateDir(options.stateDir);
      if (runId) {
        printRunSummary(await loadRunState(stateDir, runId));
        return;
      }

      const runs = await listRunStates(stateDir);
      if (runs.length === 0) {
        console.log("No OpenClaw runs found.");
        return;
      }

      for (const run of runs) {
        console.log(`${run.id}\t${run.status}\tturn=${run.turn}\ttarget=${run.target}`);
      }
    });

  program
    .command("stop")
    .argument("<run-id>", "Run id to stop")
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(async (runId: string, options: { stateDir: string }) => {
      const stateDir = resolveStateDir(options.stateDir);
      const run = await requestStopRun(stateDir, runId);
      printRunSummary(run);
    });

  program
    .command("monitor")
    .argument("[run-id]", "Run id to monitor. Defaults to the latest run.")
    .option("--host <host>", "Monitor host", "127.0.0.1")
    .option("--port <number>", "Monitor port", parseInteger, 8787)
    .option("--open", "Open the monitor in the default browser")
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(
      async (
        runId: string | undefined,
        options: { host: string; port: number; open?: boolean; stateDir: string }
      ) => {
        const stateDir = resolveStateDir(options.stateDir);
        await startMonitor({
          stateDir,
          runId,
          host: options.host,
          port: options.port,
          openBrowser: options.open ?? false
        });
      }
    );

  program
    .command("handoff-prompt")
    .description("Print a prompt to paste into Codex Desktop/App before attaching or falling back to a handoff summary")
    .action(() => {
      console.log(renderHandoffPrompt());
    });

  await program.parseAsync(argv);
}

async function resolvePrompt(value: string): Promise<string> {
  const maybePath = path.resolve(value);
  if (existsSync(maybePath)) {
    return readFile(maybePath, "utf8");
  }

  return value;
}

function assertTargetExists(target: string): void {
  if (!existsSync(target)) {
    throw new Error(`Target path does not exist: ${target}`);
  }
}

function parseInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Expected a positive integer, got: ${value}`);
  }
  return parsed;
}

function parseMaxTurns(value: string): number | null {
  if (["unlimited", "none", "infinite", "inf", "0"].includes(value.trim().toLowerCase())) {
    return null;
  }

  return parseInteger(value);
}

function normalizeMaxTurns(value: number | string | null | undefined): number | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === "string") {
    return parseMaxTurns(value);
  }

  return value;
}

function validateAttachOptions(options: { codexSession?: string; last?: boolean }): void {
  const hasSession = Boolean(options.codexSession);
  const hasLast = Boolean(options.last);

  if (hasSession === hasLast) {
    throw new Error("Attach requires exactly one of --codex-session <id> or --last.");
  }
}

function validateAutonomousAttachOptions(options: { continueAfterDone?: boolean; mission?: string }): void {
  if (options.continueAfterDone && !options.mission) {
    throw new Error("Attach with --continue-after-done requires --mission <text-or-file>.");
  }
}

async function resolveAutonomyPolicy(policy: string | undefined, autoAnswerBlockers: string | undefined): Promise<string | null> {
  if (policy) {
    return resolvePrompt(policy);
  }

  return autoAnswerBlockers ?? null;
}


function collectPermissionOverrides(options: {
  allowPush?: boolean;
  denyPush?: boolean;
  allowDeployWait?: boolean;
  denyDeployWait?: boolean;
  allowCompact?: boolean;
  denyCompact?: boolean;
}): Partial<RunPermissions> | undefined {
  const overrides: Partial<RunPermissions> = {};
  if (options.allowPush && options.denyPush) {
    throw new Error("Use only one of --allow-push or --deny-push.");
  }
  if (options.allowDeployWait && options.denyDeployWait) {
    throw new Error("Use only one of --allow-deploy-wait or --deny-deploy-wait.");
  }
  if (options.allowCompact && options.denyCompact) {
    throw new Error("Use only one of --allow-compact or --deny-compact.");
  }
  if (options.allowPush) overrides.allowPush = true;
  if (options.denyPush) overrides.allowPush = false;
  if (options.allowDeployWait) overrides.allowDeployWait = true;
  if (options.denyDeployWait) overrides.allowDeployWait = false;
  if (options.allowCompact) overrides.allowCompact = true;
  if (options.denyCompact) overrides.allowCompact = false;
  return Object.keys(overrides).length > 0 ? overrides : undefined;
}


function parseGyrolySeverity(value: string): GyrolySeverity {
  if (value === "Critique" || value === "Grave" || value === "Moyen" || value === "Faible") {
    return value;
  }
  throw new Error(`Expected Gyroly severity Critique, Grave, Moyen or Faible, got: ${value}`);
}

function resolveGyrolyAuditOptions(
  options: {
    gyrolyMode?: string;
    gyrolyAuditDir?: string;
    gyrolyCheckpoint?: string;
    gyrolyActiveFinding?: string;
    gyrolyFixSeverityThreshold?: GyrolySeverity;
    deploySha?: string;
    deployTimeoutSec?: number;
  },
  settings: { allowAbsent?: boolean } = {}
): { mode: GyrolyAuditMode | null; context: GyrolyAuditContext | null } {
  if (!options.gyrolyMode) {
    if (settings.allowAbsent) {
      return { mode: null, context: null };
    }
    return { mode: null, context: null };
  }

  const mode = parseGyrolyAuditMode(options.gyrolyMode);
  const auditDir = options.gyrolyAuditDir ?? "docs/audit/production-2026-05-30";
  if (!options.gyrolyCheckpoint) {
    throw new Error("Gyroly audit mode requires --gyroly-checkpoint <id>.");
  }

  if (mode === "audit" || mode === "writeup") {
    return {
      mode,
      context: {
        auditDir,
        checkpoint: options.gyrolyCheckpoint,
        activeFinding: options.gyrolyActiveFinding ?? null,
        deploySha: null,
        deployTimeoutSec: null
      }
    };
  }

  if (mode === "fix") {
    if (!options.gyrolyActiveFinding) {
      throw new Error("Gyroly fix mode requires --gyroly-active-finding <id>.");
    }
    return {
      mode,
      context: {
        auditDir,
        checkpoint: options.gyrolyCheckpoint,
        activeFinding: options.gyrolyActiveFinding,
        deploySha: null,
        deployTimeoutSec: null
      }
    };
  }

  if (!options.deploySha) {
    throw new Error("Gyroly verify mode requires --deploy-sha <sha>.");
  }
  if (!options.deployTimeoutSec) {
    throw new Error("Gyroly verify mode requires --deploy-timeout-sec <seconds>.");
  }
  return {
    mode,
    context: {
      auditDir,
      checkpoint: options.gyrolyCheckpoint,
      activeFinding: options.gyrolyActiveFinding ?? null,
      deploySha: options.deploySha,
      deployTimeoutSec: options.deployTimeoutSec
    }
  };
}

function parseGyrolyAuditMode(value: string): GyrolyAuditMode {
  if (value === "audit" || value === "writeup" || value === "fix" || value === "verify") {
    return value;
  }
  throw new Error(`Expected Gyroly mode audit, writeup, fix or verify, got: ${value}`);
}

function renderGyrolyModeSwitchPrompt(run: RunState): string {
  if (!run.gyrolyAuditMode || !run.gyrolyAuditContext) {
    return "Le mode audit Gyroly a été retiré. Reviens à la mission globale courante.";
  }
  const context = run.gyrolyAuditContext;
  return `Le mode audit Gyroly vient de passer à ${run.gyrolyAuditMode}.
Checkpoint autorisé: ${context.checkpoint}
Dossier audit: ${context.auditDir}
Finding actif: ${context.activeFinding ?? "aucun"}
Commit déploiement attendu: ${context.deploySha ?? "non applicable"}
Timeout déploiement: ${context.deployTimeoutSec ?? "non applicable"}
Respecte strictement ce mode avant toute prochaine action.`;
}

function browserOverrides(allowBrowser: boolean | undefined): {
  codexSandbox?: OpenClawConfig["codex"]["sandbox"];
  codexApprovalPolicy?: OpenClawConfig["codex"]["approvalPolicy"];
  browserMode?: boolean;
} {
  if (!allowBrowser) {
    return {};
  }

  console.warn("Warning: --allow-browser uses Codex danger-full-access for browser automation. Use only with trusted repos/sessions.");
  return {
    codexSandbox: "danger-full-access",
    codexApprovalPolicy: "never",
    browserMode: true
  };
}

function applyBrowserMode(run: RunState): void {
  console.warn("Warning: --allow-browser uses Codex danger-full-access for browser automation. Use only with trusted repos/sessions.");
  run.codexSandbox = "danger-full-access";
  run.codexApprovalPolicy = "never";
  run.browserMode = true;
}

function printRunSummary(run: RunState): void {
  console.log(`OpenClaw run ${run.id}: ${run.status} after ${run.turn} turn(s)`);
  if (run.gyrolyAuditMode && run.gyrolyAuditContext) {
    console.log(`Gyroly mode: ${run.gyrolyAuditMode} checkpoint=${run.gyrolyAuditContext.checkpoint}`);
  }
  if (run.blocker) {
    console.log(`Blocker: ${run.blocker.reason} - ${run.blocker.message}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`OpenClaw error: ${message}`);
    process.exitCode = 1;
  });
}

export type { OpenClawConfig };
