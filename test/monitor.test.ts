import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderMonitorHtml, runToMonitorPayload, startMonitor } from "../src/monitor.js";
import { createRunState, runDir, saveRunState, stopRequestPath } from "../src/state.js";
import { ConfigSchema } from "../src/types.js";

describe("monitor", () => {
  it("renders a small visual monitor page", () => {
    const html = renderMonitorHtml();

    expect(html).toContain("minutes écoulées");
    expect(html).toContain("/api/run");
    expect(html).toContain("/api/stop");
    expect(html).toContain("Stopper la session");
    expect(html).toContain("Activité live");
    expect(html).toContain("dot red");
  });

  it("uses a green indicator while running and red after stop", () => {
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-monitor", target: "/tmp/target", config });
    run.startedAt = "2026-05-03T10:00:00.000Z";
    run.updatedAt = "2026-05-03T10:02:00.000Z";

    const running = runToMonitorPayload(run, new Date("2026-05-03T10:05:00.000Z"));
    expect(running.indicator).toBe("green");
    expect(running.elapsedMinutes).toBe(5);

    run.status = "blocked";
    run.blocker = {
      reason: "codex_failed",
      message: "Codex failed",
      suggestedAction: "Inspect logs"
    };
    const stopped = runToMonitorPayload(run, new Date("2026-05-03T10:06:00.000Z"));
    expect(stopped.indicator).toBe("red");
    expect(stopped.blockerReason).toBe("codex_failed");
  });

  it("serves a lightweight summary and can request stop", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-monitor-"));
    const stateDir = path.join(root, ".openclaw");
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-monitor-server", target: "/tmp/target", config });
    await saveRunState(stateDir, run);
    await writeFile(
      path.join(runDir(stateDir, run.id), "turn-002-final.md"),
      "Publication testee, diagnostic en cours sur le flux vendeur.",
      "utf8"
    );
    await writeFile(
      path.join(runDir(stateDir, run.id), "turn-003-events.jsonl"),
      `${JSON.stringify({
        type: "item.started",
        item: {
          type: "command_execution",
          command: "npm run build",
          status: "in_progress"
        }
      })}\n`,
      "utf8"
    );

    const server = await startMonitor({ stateDir, runId: run.id, host: "127.0.0.1", port: 0 });
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Expected TCP server address");
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const beforeStop = await fetchJson(`${baseUrl}/api/run`);
      expect(beforeStop.summary).toContain("Publication testee");
      expect(beforeStop.summaryTurn).toBe(2);
      expect(beforeStop.liveActivity).toContain("npm run build");
      expect(beforeStop.liveTurn).toBe(3);
      expect(beforeStop.indicator).toBe("green");

      const afterStop = await fetchJson(`${baseUrl}/api/stop`, { method: "POST" });
      expect(afterStop.status).toBe("stopped");
      expect(afterStop.indicator).toBe("red");

      const stopRequest = await fetchJsonFile(stopRequestPath(stateDir, run.id));
      expect(stopRequest.requestedAt).toEqual(expect.any(String));
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("includes supervisor automation metadata when requested", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-monitor-"));
    const stateDir = path.join(root, ".openclaw");
    const automationRoot = path.join(root, "automations");
    const automationId = "auto-prod-watch";
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-monitor-supervisor", target: "/tmp/target", config });
    await saveRunState(stateDir, run);
    await mkdir(path.join(automationRoot, automationId), { recursive: true });
    await writeFile(
      path.join(automationRoot, automationId, "automation.toml"),
      [
        `id = "${automationId}"`,
        'kind = "heartbeat"',
        'name = "Production watch"',
        'status = "ACTIVE"',
        'rrule = "FREQ=MINUTELY;INTERVAL=15"',
        'target_thread_id = "thread-123"',
        "updated_at = 1782833039000"
      ].join("\n"),
      "utf8"
    );

    const server = await startMonitor({
      stateDir,
      runId: run.id,
      host: "127.0.0.1",
      port: 0,
      automationId,
      automationRoot
    });
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Expected TCP server address");
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const payload = await fetchJson(`${baseUrl}/api/run`);

      expect(payload.supervisor).toMatchObject({
        id: automationId,
        kind: "heartbeat",
        name: "Production watch",
        status: "ACTIVE",
        schedule: "toutes les 15 min",
        targetThreadId: "thread-123"
      });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

async function fetchJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, init);
  return response.json() as Promise<Record<string, unknown>>;
}

async function fetchJsonFile(filePath: string): Promise<Record<string, unknown>> {
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
}
