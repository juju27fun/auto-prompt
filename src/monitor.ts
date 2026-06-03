import http from "node:http";
import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { runOpenClawLoop } from "./loop.js";
import { elapsedMsSinceRunStart, formatDuration } from "./time.js";
import { clearRunOutcome, listRunStates, loadConfig, loadRunState, requestPromptRun, requestStopRun, runDir, saveRunState } from "./state.js";
import type { RunState } from "./types.js";

const activeMonitorResumes = new Set<string>();

export interface MonitorPayload {
  id: string;
  status: RunState["status"];
  target: string;
  turn: number;
  startedAt: string;
  updatedAt: string;
  elapsedMs: number;
  elapsedHuman: string;
  elapsedMinutes: number;
  indicator: "green" | "red";
  blockerReason: string | null;
  blockerMessage: string | null;
  summary: string;
  summaryTurn: number | null;
  liveActivity: string;
  liveTurn: number | null;
}

export interface StartMonitorInput {
  stateDir: string;
  runId?: string;
  host: string;
  port: number;
  openBrowser?: boolean;
}

export function runToMonitorPayload(
  run: RunState,
  now = new Date(),
  summary = "",
  summaryTurn: number | null = null,
  liveActivity = "",
  liveTurn: number | null = null
): MonitorPayload {
  const elapsedMs = run.elapsedMs ?? elapsedMsSinceRunStart(run, now);
  return {
    id: run.id,
    status: run.status,
    target: run.target,
    turn: run.turn,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    elapsedMs,
    elapsedHuman: run.elapsedHuman ?? formatDuration(elapsedMs),
    elapsedMinutes: Math.floor(elapsedMs / 60_000),
    indicator: run.status === "running" ? "green" : "red",
    blockerReason: run.blocker?.reason ?? null,
    blockerMessage: run.blocker?.message ?? null,
    summary,
    summaryTurn,
    liveActivity,
    liveTurn
  };
}

export function renderMonitorHtml(): string {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>OpenClaw Monitor</title>
  <style>
    :root {
      color-scheme: light dark;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #0f1115;
      color: #f6f7f9;
    }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0f1115;
    }
    main {
      width: min(520px, calc(100vw - 32px));
      border: 1px solid #2b3038;
      border-radius: 8px;
      padding: 20px;
      background: #171a21;
      box-shadow: 0 16px 48px rgb(0 0 0 / 32%);
    }
    .top {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .dot {
      width: 14px;
      height: 14px;
      border-radius: 999px;
      background: #24c06f;
      box-shadow: 0 0 0 6px rgb(36 192 111 / 12%);
      flex: 0 0 auto;
    }
    .dot.red {
      background: #ff4d4f;
      box-shadow: 0 0 0 6px rgb(255 77 79 / 12%);
    }
    .status {
      font-size: 13px;
      letter-spacing: .08em;
      text-transform: uppercase;
      color: #aab2c0;
      overflow-wrap: anywhere;
    }
    .timer {
      font-size: 64px;
      line-height: 1;
      font-weight: 700;
      letter-spacing: 0;
      margin: 0 0 6px;
    }
    .unit {
      font-size: 14px;
      color: #aab2c0;
      margin-bottom: 18px;
    }
    dl {
      display: grid;
      grid-template-columns: 72px 1fr;
      gap: 8px 12px;
      margin: 0;
      font-size: 13px;
    }
    dt {
      color: #7f8998;
    }
    dd {
      margin: 0;
      color: #d8dde6;
      overflow-wrap: anywhere;
    }
    .reason {
      margin-top: 14px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
      color: #ffb4b4;
      font-size: 13px;
      overflow-wrap: anywhere;
    }
    .summary {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
    }
    .live {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
    }
    .live-title {
      margin: 0 0 8px;
      color: #8fd4ff;
      font-size: 12px;
      letter-spacing: .08em;
      text-transform: uppercase;
    }
    .live-body {
      margin: 0;
      color: #d9efff;
      font-size: 13px;
      line-height: 1.45;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .summary-title {
      margin: 0 0 8px;
      color: #aab2c0;
      font-size: 12px;
      letter-spacing: .08em;
      text-transform: uppercase;
    }
    .summary-body {
      margin: 0;
      color: #eef1f6;
      font-size: 14px;
      line-height: 1.45;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .prompt {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      min-height: 96px;
      resize: vertical;
      border: 1px solid #303642;
      border-radius: 8px;
      background: #10131a;
      color: #f6f7f9;
      font: inherit;
      font-size: 14px;
      line-height: 1.45;
      padding: 10px 12px;
    }
    .prompt-status {
      min-height: 18px;
      margin: 8px 0 0;
      color: #aab2c0;
      font-size: 12px;
      overflow-wrap: anywhere;
    }
    .actions {
      margin-top: 18px;
      display: flex;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    button {
      appearance: none;
      border: 1px solid #334866;
      border-radius: 8px;
      background: #182538;
      color: #dbeaff;
      font: inherit;
      font-size: 14px;
      font-weight: 650;
      padding: 10px 14px;
      cursor: pointer;
    }
    button:hover {
      background: #20324d;
    }
    #stop {
      border-color: #743239;
      background: #3a171b;
      color: #ffd9dc;
    }
    #stop:hover {
      background: #4c1f24;
    }
    button:disabled {
      cursor: default;
      opacity: .55;
    }
  </style>
</head>
<body>
  <main>
    <div class="top">
      <div id="dot" class="dot"></div>
      <div id="status" class="status">Loading</div>
    </div>
    <div id="timer" class="timer">0</div>
    <div class="unit">minutes écoulées</div>
    <dl>
      <dt>Run</dt><dd id="run">-</dd>
      <dt>Turn</dt><dd id="turn">-</dd>
      <dt>Durée</dt><dd id="elapsed">-</dd>
      <dt>Target</dt><dd id="target">-</dd>
    </dl>
    <section class="summary">
      <p id="summaryTitle" class="summary-title">Résumé</p>
      <p id="summary" class="summary-body">-</p>
    </section>
    <section id="liveBlock" class="live" hidden>
      <p id="liveTitle" class="live-title">Activité live</p>
      <p id="live" class="live-body">-</p>
    </section>
    <div id="reason" class="reason" hidden></div>
    <section class="prompt">
      <textarea id="prompt" aria-label="Prompt conversation" placeholder="Envoyer un prompt à la conversation"></textarea>
      <p id="promptStatus" class="prompt-status"></p>
    </section>
    <div class="actions">
      <button id="sendPrompt" type="button">Envoyer le prompt</button>
      <button id="stop" type="button">Stopper la session</button>
    </div>
  </main>
  <script>
    async function refresh() {
      try {
        const response = await fetch('/api/run', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Monitor error');
        document.getElementById('dot').className = data.indicator === 'green' ? 'dot' : 'dot red';
        document.getElementById('status').textContent = data.status;
        document.getElementById('timer').textContent = String(data.elapsedMinutes);
        document.getElementById('run').textContent = data.id;
        document.getElementById('turn').textContent = String(data.turn);
        document.getElementById('elapsed').textContent = data.elapsedHuman;
        document.getElementById('target').textContent = data.target;
        document.getElementById('summaryTitle').textContent = data.summaryTurn ? 'Résumé · turn ' + data.summaryTurn : 'Résumé';
        document.getElementById('summary').textContent = data.summary || 'Aucun résumé disponible pour le moment.';
        const liveBlock = document.getElementById('liveBlock');
        liveBlock.hidden = !data.liveActivity;
        document.getElementById('liveTitle').textContent = data.liveTurn ? 'Activité live · turn ' + data.liveTurn : 'Activité live';
        document.getElementById('live').textContent = data.liveActivity || '-';
        document.getElementById('stop').disabled = data.status !== 'running';
        document.getElementById('sendPrompt').disabled = data.status === 'done' || data.status === 'stopped';
        const reason = document.getElementById('reason');
        reason.hidden = !data.blockerReason && data.status === 'running';
        reason.textContent = data.blockerReason ? data.blockerReason + ': ' + data.blockerMessage : 'Processus arrêté.';
      } catch (error) {
        document.getElementById('dot').className = 'dot red';
        document.getElementById('status').textContent = 'monitor_error';
        document.getElementById('reason').hidden = false;
        document.getElementById('reason').textContent = error instanceof Error ? error.message : String(error);
      }
    }
    async function sendPrompt() {
      const button = document.getElementById('sendPrompt');
      const textarea = document.getElementById('prompt');
      const status = document.getElementById('promptStatus');
      const prompt = textarea.value.trim();
      if (!prompt) {
        status.textContent = 'Prompt vide.';
        return;
      }
      button.disabled = true;
      status.textContent = 'Envoi en cours...';
      try {
        const response = await fetch('/api/prompt', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Prompt refused');
        textarea.value = '';
        status.textContent = data.resumed ? 'Prompt envoyé, reprise en cours.' : 'Prompt envoyé, il sera traité après le tour courant.';
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        await refresh();
        button.disabled = false;
      }
    }

    async function stopRun() {
      const button = document.getElementById('stop');
      button.disabled = true;
      button.textContent = 'Arrêt demandé...';
      try {
        await fetch('/api/stop', { method: 'POST' });
      } finally {
        await refresh();
        button.textContent = 'Stopper la session';
      }
    }
    document.getElementById('sendPrompt').addEventListener('click', sendPrompt);
    document.getElementById('stop').addEventListener('click', stopRun);
    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>`;
}

export async function startMonitor(input: StartMonitorInput): Promise<http.Server> {
  const server = http.createServer(async (request, response) => {
    try {
      if (request.url === "/" || request.url === "/index.html") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(renderMonitorHtml());
        return;
      }

      if (request.url === "/api/run") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        const latest = await readLatestSummary(input.stateDir, run.id);
        const live = await readLatestActivity(input.stateDir, run.id);
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify(runToMonitorPayload(run, new Date(), latest.summary, latest.turn, live.activity, live.turn)));
        return;
      }

      if (request.url === "/api/prompt" && request.method === "POST") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        if (run.status === "done" || run.status === "stopped") {
          response.writeHead(409, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({ error: `Cannot prompt a ${run.status} run.` }));
          return;
        }

        const body = await readJsonBody(request);
        const prompt = typeof body.prompt === "string" ? body.prompt : "";
        if (!prompt.trim()) {
          response.writeHead(400, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({ error: "Prompt cannot be empty." }));
          return;
        }
        const promptRequest = await requestPromptRun(input.stateDir, run.id, prompt);
        const resumed = run.status === "blocked";
        if (resumed) {
          await resumeRunFromMonitor(input.stateDir, run.id);
        }

        response.writeHead(202, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify({ status: "accepted", request: promptRequest, resumed }));
        return;
      }

      if (request.url === "/api/stop" && request.method === "POST") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        const stopped = await requestStopRun(input.stateDir, run.id);
        const latest = await readLatestSummary(input.stateDir, stopped.id);
        const live = await readLatestActivity(input.stateDir, stopped.id);
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify(runToMonitorPayload(stopped, new Date(), latest.summary, latest.turn, live.activity, live.turn)));
        return;
      }

      response.writeHead(404, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "not_found" }));
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(input.port, input.host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const url = `http://${input.host}:${input.port}`;
  console.log(`OpenClaw monitor: ${url}`);
  if (input.openBrowser) {
    openUrl(url);
  }

  return server;
}

async function readJsonBody(request: http.IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of request) {
    raw += chunk.toString();
    if (raw.length > 64_000) {
      throw new Error("Request body too large.");
    }
  }

  if (!raw.trim()) {
    return {};
  }

  return JSON.parse(raw) as Record<string, unknown>;
}

async function resumeRunFromMonitor(stateDir: string, runId: string): Promise<void> {
  if (activeMonitorResumes.has(runId)) {
    return;
  }

  const run = await loadRunState(stateDir, runId);
  clearRunOutcome(run);
  await saveRunState(stateDir, run);
  const config = await loadConfig(stateDir);
  activeMonitorResumes.add(runId);
  void runOpenClawLoop({ stateDir, run, config })
    .catch(() => undefined)
    .finally(() => {
      activeMonitorResumes.delete(runId);
    });
}

async function readLatestActivity(stateDir: string, runId: string): Promise<{ activity: string; turn: number | null }> {
  const entries = await readdir(runDir(stateDir, runId)).catch(() => []);
  const events = entries
    .map((entry) => {
      const match = /^turn-(\d+)-events\.jsonl$/.exec(entry);
      return match ? { file: entry, turn: Number.parseInt(match[1], 10) } : null;
    })
    .filter((entry): entry is { file: string; turn: number } => entry !== null)
    .sort((a, b) => b.turn - a.turn);

  for (const eventFile of events) {
    const raw = await readFile(path.join(runDir(stateDir, runId), eventFile.file), "utf8").catch(() => "");
    const activity = summarizeEvents(raw);
    if (activity) {
      return { activity, turn: eventFile.turn };
    }
  }

  return { activity: "", turn: null };
}

function summarizeEvents(raw: string): string {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  for (const line of lines.slice(-30).reverse()) {
    const summary = summarizeEventLine(line);
    if (summary) {
      return truncate(summary, 360);
    }
  }

  return "";
}

function summarizeEventLine(line: string): string {
  try {
    const parsed = JSON.parse(line) as Record<string, unknown>;
    const type = typeof parsed.type === "string" ? parsed.type : "event";
    const item = parsed.item && typeof parsed.item === "object" ? (parsed.item as Record<string, unknown>) : null;
    if (item) {
      const itemType = typeof item.type === "string" ? item.type : "item";
      const status = typeof item.status === "string" ? ` (${item.status})` : "";
      if (typeof item.command === "string") {
        return `${type}: ${itemType}${status} · ${item.command}`;
      }
      if (typeof item.text === "string") {
        return `${type}: ${itemType}${status} · ${item.text}`;
      }
      if (Array.isArray(item.items)) {
        const active = item.items
          .filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object")
          .find((value) => value.completed !== true);
        if (active && typeof active.text === "string") {
          return `${type}: todo · ${active.text}`;
        }
      }
      return `${type}: ${itemType}${status}`;
    }
    return type;
  } catch {
    return line;
  }
}

async function readLatestSummary(stateDir: string, runId: string): Promise<{ summary: string; turn: number | null }> {
  const entries = await readdir(runDir(stateDir, runId)).catch(() => []);
  const finals = entries
    .map((entry) => {
      const match = /^turn-(\d+)-final\.md$/.exec(entry);
      return match ? { file: entry, turn: Number.parseInt(match[1], 10) } : null;
    })
    .filter((entry): entry is { file: string; turn: number } => entry !== null)
    .sort((a, b) => b.turn - a.turn);

  for (const final of finals) {
    const raw = await readFile(path.join(runDir(stateDir, runId), final.file), "utf8");
    const summary = summarizeFinal(raw);
    if (summary) {
      return { summary, turn: final.turn };
    }
  }

  return { summary: "", turn: null };
}

function summarizeFinal(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) {
    return "";
  }

  const parsed = parseJsonSummary(text);
  if (parsed) {
    return truncate(parsed, 520);
  }

  return truncate(text, 520);
}

function parseJsonSummary(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as { summary?: unknown; blocking_reason?: unknown; human_question?: unknown };
    const parts = [parsed.summary, parsed.blocking_reason, parsed.human_question].filter(
      (value): value is string => typeof value === "string" && value.trim().length > 0
    );
    return parts.length > 0 ? parts.join(" ") : null;
  } catch {
    return null;
  }
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

async function resolveMonitorRun(stateDir: string, runId: string | undefined): Promise<RunState> {
  if (runId) {
    return loadRunState(stateDir, runId);
  }

  const runs = await listRunStates(stateDir);
  const latest = runs[0];
  if (!latest) {
    throw new Error("No OpenClaw runs found.");
  }
  return latest;
}

function openUrl(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}
