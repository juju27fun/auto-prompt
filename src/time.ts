import type { RunState } from "./types.js";

export function elapsedMsSinceRunStart(run: RunState, now = new Date()): number {
  const started = Date.parse(run.startedAt);
  if (Number.isNaN(started)) {
    return 0;
  }

  return Math.max(0, now.getTime() - started);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours}h`);
  }
  if (minutes > 0 || hours > 0) {
    parts.push(`${minutes}m`);
  }
  parts.push(`${seconds}s`);
  return parts.join(" ");
}

export function stampElapsed(run: RunState, status: "blocked" | "done", now = new Date()): void {
  const elapsedMs = elapsedMsSinceRunStart(run, now);
  run.elapsedMs = elapsedMs;
  run.elapsedHuman = formatDuration(elapsedMs);

  if (status === "blocked") {
    run.blockedAt = now.toISOString();
  } else {
    run.completedAt = now.toISOString();
  }
}
