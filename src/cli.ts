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
  requestStopRun,
  resolveStateDir,
  saveRunState,
  clearRunOutcome
} from "./state.js";
import type { OpenClawConfig, RunState } from "./types.js";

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
    .option("--autonomy-policy <text-or-file>", "Autonomy policy text or path to a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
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
      autonomyPolicy?: string;
      autoAnswerBlockers?: string;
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

      const run = createRunState({
        id: createRunId(),
        target,
        config,
        maxTurns: normalizeMaxTurns(options.maxTurns),
        maxStaleTurns: options.maxStaleTurns,
        maxRepeatedPlans: options.maxRepeatedPlans,
        maxConsecutiveDone: options.maxConsecutiveDone,
        mission,
        continueAfterDone: options.continueAfterDone ?? false,
        ...browserOverrides(options.allowBrowser),
        allowGitOps: options.allowGitOps ?? false,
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
    .option("--autonomy-policy <text-or-file>", "Autonomy policy text or path to a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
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
        autonomyPolicy?: string;
        autoAnswerBlockers?: string;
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
          continueAfterDone: options.continueAfterDone ?? false,
          ...browserOverrides(options.allowBrowser),
          allowGitOps: options.allowGitOps ?? false,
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
    .option("--autonomy-policy <text-or-file>", "Replace the autonomy policy with text or a policy file")
    .option("--auto-answer-blockers <text>", "Automatically answer blocking Codex questions with this text")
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
          autonomyPolicy?: string;
          autoAnswerBlockers?: string;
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
      }
      if (options.autonomyPolicy) {
        run.autonomyPolicy = await resolvePrompt(options.autonomyPolicy);
      }
      if (options.autoAnswerBlockers) {
        run.autoBlockerResponse = options.autoAnswerBlockers;
        run.autonomyPolicy = options.autoAnswerBlockers;
      }
      await saveRunState(stateDir, run);
      const finalRun = await runOpenClawLoop({ stateDir, run, config });
      printRunSummary(finalRun);
      }
    );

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
    .option("--automation-id <id>", "Codex automation id to show in the monitor")
    .option("--state-dir <path>", "OpenClaw state directory", ".openclaw")
    .action(
      async (
        runId: string | undefined,
        options: { host: string; port: number; open?: boolean; automationId?: string; stateDir: string }
      ) => {
        const stateDir = resolveStateDir(options.stateDir);
        await startMonitor({
          stateDir,
          runId,
          host: options.host,
          port: options.port,
          openBrowser: options.open ?? false,
          automationId: options.automationId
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
