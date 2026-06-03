import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderMonitorHtml, runToMonitorPayload, startMonitor } from "../src/monitor.js";
import { createRunState, listPendingPromptRequests, loadRunState, runDir, saveRunState, stopRequestPath } from "../src/state.js";
import { ConfigSchema } from "../src/types.js";

describe("monitor", () => {
  it("renders a small visual monitor page", () => {
    const html = renderMonitorHtml();

    expect(html).toContain("minutes écoulées");
    expect(html).toContain("/api/run");
    expect(html).toContain("/api/stop");
    expect(html).toContain("/api/prompt");
    expect(html).toContain("Envoyer le prompt");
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


  it("clears a blocked run and starts monitor resume when prompted", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "openclaw-monitor-"));
    const stateDir = path.join(root, ".openclaw");
    const config = ConfigSchema.parse({ codex: { command: "node", maxTurns: 2 } });
    const run = createRunState({ id: "run-monitor-blocked", target: root, config });
    run.status = "blocked";
    run.blocker = {
      reason: "codex_blocked",
      message: "Need a decision",
      suggestedAction: "Answer"
    };
    await saveRunState(stateDir, run);

    const server = await startMonitor({ stateDir, runId: run.id, host: "127.0.0.1", port: 0 });
    try {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Expected TCP server address");
      }
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const response = await fetchJson(`${baseUrl}/api/prompt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Use option A" })
      });

      expect(response.status).toBe("accepted");
      expect(response.resumed).toBe(true);
      const updated = await loadRunState(stateDir, run.id);
      expect(updated.status).toBe("running");
      expect(updated.blocker).toBeNull();
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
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

      const promptResponse = await fetchJson(`${baseUrl}/api/prompt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "Inspecte le flux vendeur avant de continuer" })
      });
      expect(promptResponse.status).toBe("accepted");
      expect(promptResponse.resumed).toBe(false);
      const pendingPrompts = await listPendingPromptRequests(stateDir, run.id);
      expect(pendingPrompts.map((request) => request.prompt)).toEqual(["Inspecte le flux vendeur avant de continuer"]);

      const emptyPrompt = await fetchJsonWithStatus(`${baseUrl}/api/prompt`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "  " })
      });
      expect(emptyPrompt.statusCode).toBe(400);
      expect(emptyPrompt.body.error).toContain("Prompt cannot be empty");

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
});

async function fetchJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, init);
  return response.json() as Promise<Record<string, unknown>>;
}

async function fetchJsonWithStatus(url: string, init?: RequestInit): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const response = await fetch(url, init);
  return { statusCode: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function fetchJsonFile(filePath: string): Promise<Record<string, unknown>> {
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
}
