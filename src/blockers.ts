import type { NextStepsResponse, RunState } from "./types.js";

export function countOccurrences(values: string[], target: string): number {
  return values.filter((value) => value === target).length;
}

export function isRepeatedPlan(run: RunState, planHash: string): boolean {
  return countOccurrences(run.planHashes, planHash) > run.maxRepeatedPlans;
}

export function hasStaleFinalRenders(run: RunState): boolean {
  if (run.finalRenderHashes.length < run.maxStaleTurns) {
    return false;
  }

  const recent = run.finalRenderHashes.slice(-run.maxStaleTurns);
  return recent.every((hash) => hash === recent[0]);
}

export function nextStepsBlocker(nextSteps: NextStepsResponse): string | null {
  if (nextSteps.status === "blocked") {
    return nextSteps.blocking_reason ?? "Codex indique être bloqué.";
  }

  if (nextSteps.status === "needs_human_decision") {
    return nextSteps.human_question ?? nextSteps.blocking_reason ?? "Codex demande une décision humaine.";
  }

  return null;
}

export function detectsHumanNeed(text: string): boolean {
  const patterns = [
    /needs_human_decision/i,
    /(needs?|requires?|require|besoin|nécessite|necessite|demande|bloqu[ée]?|blocked|cannot continue|impossible de continuer).{0,100}(human|humain|decision|décision|secret|credential|credentials|identifiant|permission|approval|migration|production|payment|paiement|access|accès)/i
  ];

  return patterns.some((pattern) => pattern.test(text));
}

export function isSystemPermissionBlocker(text: string): boolean {
  const patterns = [
    /\bbwrap\b/i,
    /bubblewrap/i,
    /sandbox helper failed/i,
    /failed rtm_newaddr/i,
    /operation not permitted/i,
    /(permission|autorisation).{0,80}(syst[eè]me|system|sandbox)/i,
    /(system|syst[eè]me|sandbox).{0,80}(permission|autorisation)/i
  ];

  return patterns.some((pattern) => pattern.test(text));
}
