import { createHash } from "node:crypto";
import type { NextStepsResponse } from "./types.js";

export function stableHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function hashText(value: string): string {
  return stableHash(normalizeText(value));
}

export function normalizePlan(plan: NextStepsResponse): string {
  return JSON.stringify({
    status: plan.status,
    next_steps: plan.next_steps.map((step) => ({
      description: normalizeText(step.description),
      reason: normalizeText(step.reason),
      risk: step.risk
    }))
  });
}

export function hashPlan(plan: NextStepsResponse): string {
  return stableHash(normalizePlan(plan));
}
