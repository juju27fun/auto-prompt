import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runDir } from "./state.js";
import { elapsedMsSinceRunStart, formatDuration } from "./time.js";
import type { NotificationPayload, OpenClawConfig, RunState } from "./types.js";

export async function notify(input: {
  stateDir: string;
  run: RunState;
  config: OpenClawConfig;
  reason: string;
  message: string;
  suggestedAction: string;
  level?: NotificationPayload["level"];
}): Promise<NotificationPayload> {
  const elapsedMs = input.run.elapsedMs ?? elapsedMsSinceRunStart(input.run);
  const elapsedHuman = input.run.elapsedHuman ?? formatDuration(elapsedMs);
  const payload: NotificationPayload = {
    runId: input.run.id,
    level: input.level ?? "blocked",
    reason: input.reason,
    message: input.message,
    lastTurn: input.run.turn,
    suggestedAction: input.suggestedAction,
    elapsedMs,
    elapsedHuman,
    recoveryCount: 0,
    doneVerificationCount: input.run.doneCount,
    doneCount: input.run.doneCount,
    mission: input.run.mission,
    blockingReason: input.run.blocker?.message ?? null
  };

  const dir = runDir(input.stateDir, input.run.id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "notification.json"), `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  if (input.config.notifications.channels.includes("terminal")) {
    process.stderr.write(`OpenClaw ${payload.level}: ${payload.message}\n`);
    process.stderr.write(`Temps écoulé avant ${payload.level}: ${payload.elapsedHuman}\n`);
    process.stderr.write(`Action suggérée: ${payload.suggestedAction}\n`);
    if (input.config.notifications.terminalBell && process.stderr.isTTY) {
      process.stderr.write("\u0007");
    }
  }

  return payload;
}
