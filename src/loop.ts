import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  detectsHumanNeed,
  hasStaleFinalRenders,
  isRepeatedPlan,
  isSystemPermissionBlocker,
  nextStepsBlocker
} from "./blockers.js";
import { runCodexTurn } from "./codex-runner.js";
import { hashPlan, hashText } from "./hash.js";
import { notify } from "./notify.js";
import { parseNextStepsResponse } from "./parse.js";
import {
  renderAutoAnswerBlockerPrompt,
  renderDoneFollowupPrompt,
  renderExecuteStepsPrompt,
  renderNextStepsPrompt,
  renderRepairNextStepsPrompt,
  renderUserPrompt
} from "./prompts.js";
import { applyGyrolyModeDefaults, consumeNextPromptRequest, isStopRequested, loadRunState, markBlocked, runDir, saveRunState, isGyrolySeverityAllowed, sortGyrolyFixQueue } from "./state.js";
import { stampElapsed } from "./time.js";
import type { CodexTurnKind, GyrolyFixQueueItem, NextStepsResponse, OpenClawConfig, RunState } from "./types.js";

export interface LoopInput {
  stateDir: string;
  run: RunState;
  config: OpenClawConfig;
  initialPrompt?: string;
}

export async function runOpenClawLoop(input: LoopInput): Promise<RunState> {
  const { stateDir, config } = input;
  const run = input.run;

  if (run.status !== "running") {
    return run;
  }

  if (input.initialPrompt && run.turn === 0) {
    const initial = await executeCodexTurn(stateDir, run, config, input.initialPrompt, "initial");
    const blocked = await blockIfCodexTurnFailed(stateDir, run, config, initial.exitCode, initial.stderr, initial.timedOut);
    if (blocked) {
      return run;
    }
  }

  while (run.status === "running") {
    if (await stopIfRequested(stateDir, run)) {
      break;
    }

    const consumedBeforePlanning = await consumePendingUserPrompts(stateDir, run, config);
    if (run.status !== "running") {
      break;
    }
    if (consumedBeforePlanning) {
      continue;
    }

    if (await blockIfMaxTurnsReached(stateDir, run, config)) {
      break;
    }

    const nextSteps = await askNextSteps(stateDir, run, config);
    if (!nextSteps) {
      break;
    }

    const consumedAfterPlanning = await consumePendingUserPrompts(stateDir, run, config);
    if (run.status !== "running") {
      break;
    }
    if (consumedAfterPlanning) {
      continue;
    }

    if (await handleGyrolyTransitionSignal(stateDir, run, config, nextSteps)) {
      continue;
    }

    if (nextSteps.status === "done") {
      run.doneCount += 1;
      run.emptyDoneCount += 1;
      await saveRunState(stateDir, run);

      if (run.continueAfterDone) {
        if (run.emptyDoneCount > run.maxConsecutiveDone) {
          await blockRun(
            stateDir,
            run,
            config,
            "no_more_useful_work",
            `Codex a répondu done ${run.emptyDoneCount} fois sans nouveau travail utile.`,
            "Lire les derniers rendus et fournir une nouvelle mission si un autre axe doit être exploré."
          );
          break;
        }

        if (await blockIfMaxTurnsReached(stateDir, run, config)) {
          break;
        }

        const doneFollowup = await executeCodexTurn(
          stateDir,
          run,
          config,
          renderDoneFollowupPrompt(run, nextSteps),
          "done_followup"
        );
        const failed = await blockIfCodexTurnFailed(
          stateDir,
          run,
          config,
          doneFollowup.exitCode,
          doneFollowup.stderr,
          doneFollowup.timedOut
        );
        if (failed) {
          break;
        }
        if (await stopIfRequested(stateDir, run)) {
          break;
        }
        continue;
      }

      run.status = "done";
      run.blocker = null;
      stampElapsed(run, "done");
      await saveRunState(stateDir, run);
      await notify({
        stateDir,
        run,
        config,
        level: "done",
        reason: "done",
        message: "Codex indique que le travail est terminé.",
        suggestedAction: "Lire le dernier rendu pour vérifier l'état final."
      });
      break;
    }

    run.emptyDoneCount = 0;

    const blocker = nextStepsBlocker(nextSteps);
    if (blocker) {
      if (isSystemPermissionBlocker(blocker)) {
        await blockRun(
          stateDir,
          run,
          config,
          "system_permission_blocked",
          blocker,
          "Corriger la permission système ou le sandbox Codex avant de reprendre; l'auto-réponse ne peut pas résoudre ce blocage."
        );
        break;
      }

      if (run.autoBlockerResponse) {
        if (await blockIfMaxTurnsReached(stateDir, run, config)) {
          break;
        }

        run.autoBlockerCount += 1;
        await saveRunState(stateDir, run);
        const autoPrompt = renderAutoAnswerBlockerPrompt(run, nextSteps, blocker, run.autoBlockerResponse);
        const autoAnswer = await executeCodexTurn(stateDir, run, config, autoPrompt, "auto_answer_blocker");
        const failed = await blockIfCodexTurnFailed(stateDir, run, config, autoAnswer.exitCode, autoAnswer.stderr, autoAnswer.timedOut);
        if (failed) {
          break;
        }
        if (await stopIfRequested(stateDir, run)) {
          break;
        }
        continue;
      }

      await blockRun(stateDir, run, config, "codex_blocked", blocker, "Répondre à la décision ou au blocage indiqué par Codex.");
      break;
    }

    const planHash = hashPlan(nextSteps);
    run.planHashes.push(planHash);
    await saveRunState(stateDir, run);
    if (isRepeatedPlan(run, planHash)) {
      await blockRun(
        stateDir,
        run,
        config,
        "repeated_plan",
        `Le même plan next_steps est revenu plus de ${run.maxRepeatedPlans} fois.`,
        "Lire les derniers next_steps et relancer avec une instruction plus spécifique."
      );
      break;
    }

    if (await blockIfMaxTurnsReached(stateDir, run, config)) {
      break;
    }

    const executePrompt = renderExecuteStepsPrompt(run, nextSteps);
    const execution = await executeCodexTurn(stateDir, run, config, executePrompt, "execute_steps");
    const failed = await blockIfCodexTurnFailed(stateDir, run, config, execution.exitCode, execution.stderr, execution.timedOut);
    if (failed) {
      break;
    }
    if (await stopIfRequested(stateDir, run)) {
      break;
    }

    const consumedAfterExecution = await consumePendingUserPrompts(stateDir, run, config);
    if (run.status !== "running") {
      break;
    }
    if (consumedAfterExecution) {
      continue;
    }

    if (detectsHumanNeed(execution.finalMessage)) {
      if (isSystemPermissionBlocker(execution.finalMessage)) {
        await blockRun(
          stateDir,
          run,
          config,
          "system_permission_blocked",
          "Le rendu Codex indique un blocage de permission système ou de sandbox.",
          "Corriger la permission système ou le sandbox Codex avant de reprendre; l'auto-réponse ne peut pas résoudre ce blocage."
        );
        break;
      }

      if (run.autoBlockerResponse) {
        continue;
      }

      await blockRun(
        stateDir,
        run,
        config,
        "human_need_detected",
        "Le rendu Codex semble demander une décision humaine, une permission ou un accès.",
        "Lire le dernier rendu et fournir la décision demandée."
      );
      break;
    }

    if (hasStaleFinalRenders(run)) {
      await blockRun(
        stateDir,
        run,
        config,
        "stale_loop",
        `Les ${run.maxStaleTurns} derniers rendus Codex sont trop similaires.`,
        "Lire les derniers rendus et relancer avec un prompt plus précis."
      );
      break;
    }
  }

  return run;
}


async function handleGyrolyTransitionSignal(
  stateDir: string,
  run: RunState,
  config: OpenClawConfig,
  nextSteps: NextStepsResponse
): Promise<boolean> {
  if (!nextSteps.transition_signal || !run.gyrolyAuditMode || !run.gyrolyAuditContext) {
    return false;
  }

  if (nextSteps.transition_signal === "gyroly_audit_complete" && run.gyrolyAuditMode === "audit") {
    applyGyrolyModeDefaults(run, "writeup");
    await saveRunState(stateDir, run);
    await notify({
      stateDir,
      run,
      config,
      level: "done",
      reason: "gyroly_audit_complete",
      message: "Audit Gyroly terminé, passage en phase rédaction.",
      suggestedAction: "Surveiller la rédaction des documents d'audit."
    });
    return true;
  }

  if (nextSteps.transition_signal === "gyroly_writeup_complete" && run.gyrolyAuditMode === "writeup") {
    const queue = await loadGyrolyFixQueue(run);
    run.gyrolyFixQueue = queue;
    const [firstPending] = queue.filter((item) => item.status !== "done");
    if (firstPending) {
      run.gyrolyAuditContext = { ...run.gyrolyAuditContext, activeFinding: firstPending.findingId, deploySha: null, deployTimeoutSec: null };
    }
    applyGyrolyModeDefaults(run, "fix");
    await saveRunState(stateDir, run);
    await notify({
      stateDir,
      run,
      config,
      level: "done",
      reason: "gyroly_writeup_complete",
      message: `Rédaction Gyroly terminée, passage en phase fix avec ${queue.length} finding(s).`,
      suggestedAction: "Surveiller l'exécution de la file de fixes."
    });
    return true;
  }

  return false;
}

async function loadGyrolyFixQueue(run: RunState): Promise<GyrolyFixQueueItem[]> {
  if (!run.gyrolyAuditContext) {
    return [];
  }

  const classificationsPath = path.resolve(run.target, run.gyrolyAuditContext.auditDir, "classifications.md");
  const raw = await readFile(classificationsPath, "utf8").catch(() => "");
  const parsed = parseGyrolyClassifications(raw, run.gyrolyAuditContext.checkpoint).filter((item) =>
    isGyrolySeverityAllowed(item.severity, run.gyrolyFixSeverityThreshold)
  );
  if (parsed.length > 0) {
    return sortGyrolyFixQueue(parsed);
  }

  if (run.gyrolyAuditContext.activeFinding && isGyrolySeverityAllowed("Grave", run.gyrolyFixSeverityThreshold)) {
    return [
      {
        findingId: run.gyrolyAuditContext.activeFinding,
        severity: "Grave",
        checkpoint: run.gyrolyAuditContext.checkpoint,
        planPath: `fix-plans/${run.gyrolyAuditContext.activeFinding}.md`,
        status: "pending"
      }
    ];
  }

  return [];
}

function parseGyrolyClassifications(raw: string, fallbackCheckpoint: string): GyrolyFixQueueItem[] {
  const severities = new Set(["Critique", "Grave", "Moyen", "Faible"]);
  const items = new Map<string, GyrolyFixQueueItem>();

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("|")) {
      continue;
    }

    const cells = trimmed
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean);
    if (cells.length < 2 || cells.some((cell) => /^-+$/.test(cell))) {
      continue;
    }

    const severity = cells.find((cell) => severities.has(cell)) as GyrolyFixQueueItem["severity"] | undefined;
    const findingId = cells.find((cell) => /^[A-Z]+-[A-Z]+-\d+$/i.test(cell) || /AUDIT-\d+/i.test(cell));
    if (!severity || !findingId) {
      continue;
    }

    const statusCell = cells.find((cell) => /^(pending|todo|open|in_progress|done|fixed|closed|résolu|resolu)$/i.test(cell));
    const status = statusCell && /^(done|fixed|closed|résolu|resolu)$/i.test(statusCell) ? "done" : "pending";
    const checkpoint = cells.find((cell) => /^C\d+/i.test(cell)) ?? fallbackCheckpoint;
    items.set(findingId, {
      findingId,
      severity,
      checkpoint,
      planPath: `fix-plans/${findingId}.md`,
      status
    });
  }

  return [...items.values()];
}

async function consumePendingUserPrompts(stateDir: string, run: RunState, config: OpenClawConfig): Promise<boolean> {
  const request = await consumeNextPromptRequest(stateDir, run.id);
  if (!request) {
    return false;
  }

  const userTurn = await executeCodexTurn(stateDir, run, config, renderUserPrompt(run, request.prompt), "user_prompt");
  await blockIfCodexTurnFailed(stateDir, run, config, userTurn.exitCode, userTurn.stderr, userTurn.timedOut);
  if (await stopIfRequested(stateDir, run)) {
    return false;
  }
  return run.status === "running";
}

async function askNextSteps(stateDir: string, run: RunState, config: OpenClawConfig): Promise<NextStepsResponse | null> {
  const firstAttempt = await executeCodexTurn(stateDir, run, config, renderNextStepsPrompt(run), "next_steps");
  if (await blockIfCodexTurnFailed(stateDir, run, config, firstAttempt.exitCode, firstAttempt.stderr, firstAttempt.timedOut)) {
    return null;
  }

  let parsed = parseNextStepsResponse(firstAttempt.finalMessage);
  if (!parsed.ok) {
    if (await blockIfMaxTurnsReached(stateDir, run, config)) {
      return null;
    }

    const repairPrompt = renderRepairNextStepsPrompt(firstAttempt.finalMessage);
    const repairAttempt = await executeCodexTurn(stateDir, run, config, repairPrompt, "repair_next_steps");
    if (await blockIfCodexTurnFailed(stateDir, run, config, repairAttempt.exitCode, repairAttempt.stderr, repairAttempt.timedOut)) {
      return null;
    }
    parsed = parseNextStepsResponse(repairAttempt.finalMessage);
  }

  if (!parsed.ok || !parsed.data) {
    await blockRun(
      stateDir,
      run,
      config,
      "invalid_next_steps_json",
      parsed.error ?? "Codex n'a pas produit un JSON next_steps valide.",
      "Lire le dernier rendu et relancer avec une consigne de JSON strict."
    );
    return null;
  }

  const nextStepsPath = path.join(runDir(stateDir, run.id), `turn-${String(run.turn).padStart(3, "0")}-next-steps.json`);
  await writeFile(nextStepsPath, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
  return parsed.data;
}

async function executeCodexTurn(
  stateDir: string,
  run: RunState,
  config: OpenClawConfig,
  prompt: string,
  kind: CodexTurnKind
) {
  const turn = run.turn + 1;
  const result = await runCodexTurn({ stateDir, run, config, prompt, turn, kind });

  run.turn = turn;
  if (!run.codexSessionId && result.sessionId) {
    run.codexSessionId = result.sessionId;
  }
  run.finalRenderHashes.push(hashText(result.finalMessage));
  if (isStopRequested(stateDir, run.id)) {
    run.status = "stopped";
    run.blocker = {
      reason: "stopped_by_user",
      message: "Run stopped by user.",
      suggestedAction: "Resume the run if more work is needed."
    };
    stampElapsed(run, "blocked");
  }
  await saveRunState(stateDir, run);

  return result;
}

async function stopIfRequested(stateDir: string, run: RunState): Promise<boolean> {
  if (!isStopRequested(stateDir, run.id)) {
    return false;
  }

  const latest = await loadRunState(stateDir, run.id);
  Object.assign(run, latest);
  return run.status === "stopped";
}

async function blockIfCodexTurnFailed(
  stateDir: string,
  run: RunState,
  config: OpenClawConfig,
  exitCode: number,
  stderr: string,
  timedOut: boolean
): Promise<boolean> {
  if (exitCode === 0) {
    return false;
  }

  if (timedOut) {
    await blockRun(
      stateDir,
      run,
      config,
      "codex_timeout",
      `Codex a dépassé le timeout de ${run.turnTimeoutMinutes} minute(s).`,
      "Lire le dernier tour et reprendre avec un scope plus petit."
    );
    return true;
  }

  if (run.source === "attach" && run.turn === 1) {
    await blockRun(
      stateDir,
      run,
      config,
      "attach_resume_failed",
      "Cette session n'est pas reprenable par `codex exec resume`; utilise une session CLI compatible ou relance avec un résumé.",
      "Vérifier l'identifiant de session ou utiliser `openclaw handoff-prompt` puis `openclaw start --prompt handoff.md`."
    );
    return true;
  }

  await blockRun(
    stateDir,
    run,
    config,
    "codex_failed",
    `Codex a terminé avec le code ${exitCode}.${stderr ? ` ${stderr.slice(0, 500)}` : ""}`,
    "Lire le stderr du dernier tour et corriger la cause avant de reprendre."
  );
  return true;
}

async function blockIfMaxTurnsReached(stateDir: string, run: RunState, config: OpenClawConfig): Promise<boolean> {
  if (run.maxTurns === null) {
    return false;
  }

  if (run.turn < run.maxTurns) {
    return false;
  }

  await blockRun(
    stateDir,
    run,
    config,
    "max_turns_reached",
    `Le nombre maximum de tours (${run.maxTurns}) est atteint.`,
    "Lire le dernier rendu et relancer un nouveau run si nécessaire."
  );
  return true;
}

async function blockRun(
  stateDir: string,
  run: RunState,
  config: OpenClawConfig,
  reason: string,
  message: string,
  suggestedAction: string
): Promise<void> {
  stampElapsed(run, "blocked");
  const blocker = {
    reason,
    message,
    suggestedAction,
    elapsedMs: run.elapsedMs ?? undefined,
    elapsedHuman: run.elapsedHuman ?? undefined
  };
  await markBlocked(stateDir, run, blocker);
  await notify({ stateDir, run, config, reason, message, suggestedAction });
}
