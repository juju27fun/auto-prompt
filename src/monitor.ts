import http from "node:http";
import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { runOpenClawLoop } from "./loop.js";
import { elapsedMsSinceRunStart, formatDuration } from "./time.js";
import { clearRunOutcome, listRunStates, loadConfig, loadRunState, requestPromptRun, requestStopRun, resolveRunPermissions, runDir, saveRunState } from "./state.js";
import type { GyrolyAuditContext, GyrolyAuditMode, GyrolySeverity, RunPermissions, RunState } from "./types.js";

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
  gyrolyAuditMode: GyrolyAuditMode | null;
  gyrolyAuditContext: GyrolyAuditContext | null;
  gyrolyFixSeverityThreshold: GyrolySeverity;
  permissions: RunPermissions;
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
    liveTurn,
    gyrolyAuditMode: run.gyrolyAuditMode,
    gyrolyAuditContext: run.gyrolyAuditContext,
    gyrolyFixSeverityThreshold: run.gyrolyFixSeverityThreshold,
    permissions: run.permissions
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
      width: min(760px, calc(100vw - 32px));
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
    .mode {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
    }
    .section-title {
      margin: 0 0 10px;
      color: #aab2c0;
      font-size: 12px;
      letter-spacing: .08em;
      text-transform: uppercase;
    }
    .workflow-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .severity-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 10px;
    }
    .choice-button {
      min-height: 40px;
      padding: 9px 10px;
      border-color: #394354;
      background: #111720;
      color: #dbe4f0;
      overflow-wrap: anywhere;
    }
    .choice-button.active {
      border-color: #3f8cff;
      background: #10294a;
      color: #e3f0ff;
      box-shadow: inset 0 0 0 1px rgb(63 140 255 / 36%);
    }
    .choice-button.severity-critical.active {
      border-color: #ff5c67;
      background: #3a151b;
      color: #ffe1e4;
    }
    .choice-button.severity-high.active {
      border-color: #ff9f43;
      background: #352414;
      color: #ffe8c8;
    }
    .choice-button.severity-medium.active {
      border-color: #d6c35d;
      background: #2d2a15;
      color: #fff5b8;
    }
    .choice-button.severity-low.active {
      border-color: #58c07a;
      background: #16331f;
      color: #dfffea;
    }
    .mode-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 8px;
    }
    input, select {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid #303642;
      border-radius: 8px;
      background: #10131a;
      color: #f6f7f9;
      font: inherit;
      font-size: 13px;
      padding: 9px 10px;
    }
    .mode-status {
      min-height: 18px;
      margin: 8px 0 0;
      color: #aab2c0;
      font-size: 12px;
      overflow-wrap: anywhere;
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
    .prompt-controls {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 8px;
      margin-top: 8px;
    }
    .plan-toggle {
      min-height: 40px;
      border-color: #394354;
      background: #111720;
      color: #dbe4f0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .plan-toggle.active {
      border-color: #3f8cff;
      background: #10294a;
      color: #e3f0ff;
    }
    .prompt-status {
      min-height: 18px;
      margin: 8px 0 0;
      color: #aab2c0;
      font-size: 12px;
      overflow-wrap: anywhere;
    }
    .permissions {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid #2b3038;
    }
    .permissions-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .permission-toggle {
      min-height: 46px;
      border-color: #237447;
      background: #12351f;
      color: #d7ffe6;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .permission-state {
      font-size: 11px;
      letter-spacing: .08em;
      text-transform: uppercase;
      color: inherit;
      opacity: .85;
    }
    .permission-toggle.off {
      border-color: #743239;
      background: #3a171b;
      color: #ffd9dc;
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
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    @media (max-width: 640px) {
      .workflow-strip,
      .severity-strip,
      .permissions-grid,
      .mode-row,
      .prompt-controls {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .timer {
        font-size: 52px;
      }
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
      <dt>Mode</dt><dd id="gyrolyModeSummary">-</dd>
      <dt>Seuil</dt><dd id="gyrolySeveritySummary">-</dd>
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
    <section class="mode">
      <p class="section-title">Workflow Gyroly</p>
      <div class="workflow-strip" aria-label="Mode audit Gyroly">
        <button class="choice-button mode-choice" type="button" data-mode="audit">Audit</button>
        <button class="choice-button mode-choice" type="button" data-mode="writeup">Rédaction</button>
        <button class="choice-button mode-choice" type="button" data-mode="fix">Fix</button>
        <button class="choice-button mode-choice" type="button" data-mode="verify">Verify</button>
      </div>
      <select id="gyrolyMode" class="visually-hidden" aria-label="Mode audit Gyroly">
        <option value="">Mode Gyroly désactivé</option>
        <option value="audit">Audit</option>
        <option value="writeup">Rédaction</option>
        <option value="fix">Fix</option>
        <option value="verify">Verify</option>
      </select>
      <p class="section-title">Seuil fix</p>
      <div class="severity-strip" aria-label="Seuil fix Gyroly">
        <button class="choice-button severity-choice severity-critical" type="button" data-severity="Critique">Critique</button>
        <button class="choice-button severity-choice severity-high" type="button" data-severity="Grave">Grave</button>
        <button class="choice-button severity-choice severity-medium" type="button" data-severity="Moyen">Moyen</button>
        <button class="choice-button severity-choice severity-low" type="button" data-severity="Faible">Faible</button>
      </div>
      <select id="gyrolyFixSeverityThreshold" class="visually-hidden" aria-label="Seuil fix Gyroly">
        <option value="Critique">Critique</option>
        <option value="Grave">Grave</option>
        <option value="Moyen">Moyen</option>
        <option value="Faible">Faible</option>
      </select>
      <div class="mode-row">
        <input id="gyrolyCheckpoint" aria-label="Checkpoint Gyroly" placeholder="Checkpoint, ex: C1">
        <input id="gyrolyAuditDir" aria-label="Dossier audit Gyroly" placeholder="docs/audit/production-2026-05-30">
      </div>
      <div class="mode-row">
        <input id="gyrolyActiveFinding" aria-label="Finding actif" placeholder="Finding, ex: PROD-AUDIT-001">
        <button id="setGyrolyMode" type="button">Appliquer le workflow</button>
      </div>
      <p id="gyrolyModeStatus" class="mode-status"></p>
    </section>
    <section class="permissions" aria-label="Autorisations">
      <p class="section-title">Autorisations</p>
      <div class="permissions-grid">
        <button id="allowPush" class="permission-toggle off" type="button" data-permission="allowPush"><span>Push</span><span class="permission-state">Off</span></button>
        <button id="allowDeployWait" class="permission-toggle off" type="button" data-permission="allowDeployWait"><span>Wait deploy</span><span class="permission-state">Off</span></button>
        <button id="allowCompact" class="permission-toggle off" type="button" data-permission="allowCompact"><span>/compact</span><span class="permission-state">Off</span></button>
      </div>
    </section>
    <section class="prompt">
      <textarea id="prompt" aria-label="Prompt conversation" placeholder="Envoyer un prompt à la conversation"></textarea>
      <div class="prompt-controls">
        <button id="promptPlanMode" class="plan-toggle" type="button" data-enabled="false"><span>Mode plan</span><span class="permission-state">Off</span></button>
        <select id="reflectionLevel" aria-label="Niveau de réflexion">
          <option value="standard">Réflexion standard</option>
          <option value="low">Réflexion basse</option>
          <option value="medium">Réflexion moyenne</option>
          <option value="high">Réflexion haute</option>
        </select>
      </div>
      <p id="promptStatus" class="prompt-status"></p>
    </section>
    <div class="actions">
      <button id="sendPrompt" type="button">Envoyer le prompt</button>
      <button id="stop" type="button">Stopper la session</button>
    </div>
  </main>
  <script>
    let currentRunStatus = 'running';
    let workflowDirty = false;

    async function refresh() {
      try {
        const response = await fetch('/api/run', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Monitor error');
        currentRunStatus = data.status;
        document.getElementById('dot').className = data.indicator === 'green' ? 'dot' : 'dot red';
        document.getElementById('status').textContent = data.status;
        document.getElementById('timer').textContent = String(data.elapsedMinutes);
        document.getElementById('run').textContent = data.id;
        document.getElementById('turn').textContent = String(data.turn);
        document.getElementById('elapsed').textContent = data.elapsedHuman;
        document.getElementById('target').textContent = data.target;
        const gyrolyContext = data.gyrolyAuditContext || {};
        document.getElementById('gyrolyModeSummary').textContent = data.gyrolyAuditMode ? data.gyrolyAuditMode + ' · ' + (gyrolyContext.checkpoint || '-') : 'désactivé';
        document.getElementById('gyrolySeveritySummary').textContent = data.gyrolyFixSeverityThreshold || 'Faible';
        document.getElementById('summaryTitle').textContent = data.summaryTurn ? 'Résumé · turn ' + data.summaryTurn : 'Résumé';
        document.getElementById('summary').textContent = data.summary || 'Aucun résumé disponible pour le moment.';
        const liveBlock = document.getElementById('liveBlock');
        liveBlock.hidden = !data.liveActivity;
        document.getElementById('liveTitle').textContent = data.liveTurn ? 'Activité live · turn ' + data.liveTurn : 'Activité live';
        document.getElementById('live').textContent = data.liveActivity || '-';
        document.getElementById('stop').disabled = data.status !== 'running';
        document.getElementById('sendPrompt').disabled = data.status === 'done' || data.status === 'stopped';
        document.getElementById('setGyrolyMode').disabled = data.status === 'done' || data.status === 'stopped';
        if (!workflowDirty) {
          document.getElementById('gyrolyMode').value = data.gyrolyAuditMode || '';
          document.getElementById('gyrolyAuditDir').value = gyrolyContext.auditDir || 'docs/audit/production-2026-05-30';
          document.getElementById('gyrolyCheckpoint').value = gyrolyContext.checkpoint || '';
          document.getElementById('gyrolyActiveFinding').value = gyrolyContext.activeFinding || '';
          document.getElementById('gyrolyFixSeverityThreshold').value = data.gyrolyFixSeverityThreshold || 'Faible';
          updateModeButtons(data.gyrolyAuditMode || '', data.status);
          updateSeverityButtons(data.gyrolyFixSeverityThreshold || 'Faible', data.status);
        } else {
          updateModeButtons(document.getElementById('gyrolyMode').value, data.status);
          updateSeverityButtons(document.getElementById('gyrolyFixSeverityThreshold').value || 'Faible', data.status);
        }
        updatePermissionButton('allowPush', data.permissions && data.permissions.allowPush, data.status);
        updatePermissionButton('allowDeployWait', data.permissions && data.permissions.allowDeployWait, data.status);
        updatePermissionButton('allowCompact', data.permissions && data.permissions.allowCompact, data.status);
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
    function terminalStatus(status) {
      return status === 'done' || status === 'stopped';
    }

    function updateModeButtons(activeMode, status) {
      for (const button of document.querySelectorAll('.mode-choice')) {
        const active = button.dataset.mode === activeMode;
        button.classList.toggle('active', active);
        button.disabled = terminalStatus(status);
      }
    }

    function updateSeverityButtons(activeSeverity, status) {
      for (const button of document.querySelectorAll('.severity-choice')) {
        const active = button.dataset.severity === activeSeverity;
        button.classList.toggle('active', active);
        button.disabled = terminalStatus(status);
      }
    }

    function updatePermissionButton(id, enabled, status) {
      const button = document.getElementById(id);
      button.dataset.enabled = enabled ? 'true' : 'false';
      button.className = enabled ? 'permission-toggle' : 'permission-toggle off';
      const state = button.querySelector('.permission-state');
      if (state) state.textContent = enabled ? 'On' : 'Off';
      button.disabled = terminalStatus(status);
    }

    function markWorkflowDirty() {
      workflowDirty = true;
      const status = document.getElementById('gyrolyModeStatus');
      if (status && !status.textContent) status.textContent = 'Changements non appliqués.';
    }

    function chooseMode(event) {
      const mode = event.currentTarget.dataset.mode;
      document.getElementById('gyrolyMode').value = mode;
      markWorkflowDirty();
      updateModeButtons(mode, currentRunStatus);
    }

    async function chooseSeverity(event) {
      const severity = event.currentTarget.dataset.severity;
      document.getElementById('gyrolyFixSeverityThreshold').value = severity;
      updateSeverityButtons(severity, currentRunStatus);
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const response = await fetch('/api/gyroly-fix-threshold', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ fixSeverityThreshold: severity })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Severity refused');
      } finally {
        await refresh();
      }
    }

    async function togglePermission(event) {
      const button = event.currentTarget;
      const permission = button.dataset.permission;
      const enabled = button.dataset.enabled !== 'true';
      button.disabled = true;
      try {
        const response = await fetch('/api/permissions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ [permission]: enabled })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Permission refused');
      } finally {
        await refresh();
      }
    }

    async function setGyrolyMode() {
      const button = document.getElementById('setGyrolyMode');
      const status = document.getElementById('gyrolyModeStatus');
      const payload = {
        mode: document.getElementById('gyrolyMode').value,
        auditDir: document.getElementById('gyrolyAuditDir').value.trim(),
        checkpoint: document.getElementById('gyrolyCheckpoint').value.trim(),
        activeFinding: document.getElementById('gyrolyActiveFinding').value.trim(),
        fixSeverityThreshold: document.getElementById('gyrolyFixSeverityThreshold').value
      };
      if (!payload.mode) {
        status.textContent = 'Choisis audit, rédaction, fix ou verify.';
        return;
      }
      button.disabled = true;
      status.textContent = 'Changement en cours...';
      try {
        const response = await fetch('/api/gyroly-mode', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Mode refused');
        workflowDirty = false;
        if (data.changed === false) {
          status.textContent = 'Même config, pas de changements.';
        } else {
          status.textContent = data.resumed ? 'Workflow appliqué, reprise en cours.' : 'Workflow appliqué.';
        }
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        await refresh();
        button.disabled = false;
      }
    }

    function togglePromptPlanMode() {
      const button = document.getElementById('promptPlanMode');
      const enabled = button.dataset.enabled !== 'true';
      button.dataset.enabled = enabled ? 'true' : 'false';
      button.classList.toggle('active', enabled);
      const state = button.querySelector('.permission-state');
      if (state) state.textContent = enabled ? 'On' : 'Off';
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
          body: JSON.stringify({
            prompt,
            planMode: document.getElementById('promptPlanMode').dataset.enabled === 'true',
            reflectionLevel: document.getElementById('reflectionLevel').value
          })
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
    document.getElementById('setGyrolyMode').addEventListener('click', setGyrolyMode);
    for (const input of [document.getElementById('gyrolyCheckpoint'), document.getElementById('gyrolyAuditDir'), document.getElementById('gyrolyActiveFinding')]) {
      input.addEventListener('input', markWorkflowDirty);
    }
    for (const button of document.querySelectorAll('.mode-choice')) button.addEventListener('click', chooseMode);
    for (const button of document.querySelectorAll('.severity-choice')) button.addEventListener('click', chooseSeverity);
    document.getElementById('allowPush').addEventListener('click', togglePermission);
    document.getElementById('allowDeployWait').addEventListener('click', togglePermission);
    document.getElementById('allowCompact').addEventListener('click', togglePermission);
    document.getElementById('promptPlanMode').addEventListener('click', togglePromptPlanMode);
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

      if (request.url === "/api/gyroly-mode" && request.method === "POST") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        if (run.status === "done" || run.status === "stopped") {
          response.writeHead(409, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({ error: `Cannot switch Gyroly mode for a ${run.status} run.` }));
          return;
        }

        const body = await readJsonBody(request);
        const gyrolyAudit = resolveGyrolyAuditPayload(body, run.gyrolyAuditContext);
        const nextThreshold = resolveGyrolySeverityPayload(body, run.gyrolyFixSeverityThreshold);
        const nextPermissions = resolveRunPermissions(gyrolyAudit.mode, run.allowGitOps, undefined);
        const changed =
          run.gyrolyAuditMode !== gyrolyAudit.mode ||
          JSON.stringify(run.gyrolyAuditContext) !== JSON.stringify(gyrolyAudit.context) ||
          run.gyrolyFixSeverityThreshold !== nextThreshold ||
          JSON.stringify(run.permissions) !== JSON.stringify(nextPermissions);

        if (!changed) {
          response.writeHead(202, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({
            status: "accepted",
            changed: false,
            resumed: false,
            message: "Même config, pas de changements.",
            gyrolyAuditMode: run.gyrolyAuditMode,
            gyrolyAuditContext: run.gyrolyAuditContext,
            gyrolyFixSeverityThreshold: run.gyrolyFixSeverityThreshold
          }));
          return;
        }

        run.gyrolyAuditMode = gyrolyAudit.mode;
        run.gyrolyAuditContext = gyrolyAudit.context;
        run.gyrolyFixSeverityThreshold = nextThreshold;
        run.permissions = nextPermissions;
        const resumed = run.status === "blocked";
        if (resumed) {
          clearRunOutcome(run);
        }
        await saveRunState(input.stateDir, run);
        await requestPromptRun(input.stateDir, run.id, renderGyrolyModeSwitchPrompt(run));
        if (resumed) {
          await resumeRunFromMonitor(input.stateDir, run.id);
        }

        response.writeHead(202, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify({
          status: "accepted",
          changed: true,
          resumed,
          message: resumed ? "Workflow appliqué, reprise en cours." : "Workflow appliqué.",
          gyrolyAuditMode: run.gyrolyAuditMode,
          gyrolyAuditContext: run.gyrolyAuditContext,
          gyrolyFixSeverityThreshold: run.gyrolyFixSeverityThreshold
        }));
        return;
      }



      if (request.url === "/api/gyroly-fix-threshold" && request.method === "POST") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        if (run.status === "done" || run.status === "stopped") {
          response.writeHead(409, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({ error: `Cannot change Gyroly fix threshold for a ${run.status} run.` }));
          return;
        }

        const body = await readJsonBody(request);
        run.gyrolyFixSeverityThreshold = resolveGyrolySeverityPayload(body, run.gyrolyFixSeverityThreshold);
        const resumed = run.status === "blocked";
        if (resumed) {
          clearRunOutcome(run);
        }
        await saveRunState(input.stateDir, run);
        await requestPromptRun(input.stateDir, run.id, renderGyrolyThresholdSwitchPrompt(run));
        if (resumed) {
          await resumeRunFromMonitor(input.stateDir, run.id);
        }

        response.writeHead(202, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify({ status: "accepted", resumed, gyrolyFixSeverityThreshold: run.gyrolyFixSeverityThreshold }));
        return;
      }

      if (request.url === "/api/permissions" && request.method === "POST") {
        const run = await resolveMonitorRun(input.stateDir, input.runId);
        if (run.status === "done" || run.status === "stopped") {
          response.writeHead(409, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          response.end(JSON.stringify({ error: `Cannot change permissions for a ${run.status} run.` }));
          return;
        }

        const body = await readJsonBody(request);
        run.permissions = resolvePermissionsPayload(body, run.permissions);
        if (run.permissions.allowPush) {
          run.allowGitOps = true;
        }
        const resumed = run.status === "blocked";
        if (resumed) {
          clearRunOutcome(run);
        }
        await saveRunState(input.stateDir, run);
        await requestPromptRun(input.stateDir, run.id, renderPermissionSwitchPrompt(run));
        if (resumed) {
          await resumeRunFromMonitor(input.stateDir, run.id);
        }

        response.writeHead(202, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify({ status: "accepted", resumed, permissions: run.permissions }));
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
        const promptRequest = await requestPromptRun(input.stateDir, run.id, renderMonitorPromptRequest(body, prompt));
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


function resolveGyrolyAuditPayload(
  body: Record<string, unknown>,
  currentContext: GyrolyAuditContext | null
): { mode: GyrolyAuditMode; context: GyrolyAuditContext } {
  const modeValue = typeof body.mode === "string" ? body.mode : "";
  const mode = parseGyrolyAuditMode(modeValue);
  const auditDir = typeof body.auditDir === "string" && body.auditDir.trim() ? body.auditDir.trim() : "docs/audit/production-2026-05-30";
  const checkpoint = typeof body.checkpoint === "string" ? body.checkpoint.trim() : "";
  if (!checkpoint) {
    throw new Error("Gyroly audit mode requires checkpoint.");
  }

  const activeFinding = typeof body.activeFinding === "string" && body.activeFinding.trim() ? body.activeFinding.trim() : null;
  const deploySha = typeof body.deploySha === "string" && body.deploySha.trim() ? body.deploySha.trim() : currentContext?.deploySha ?? null;
  const deployTimeoutRaw = typeof body.deployTimeoutSec === "string" ? body.deployTimeoutSec.trim() : body.deployTimeoutSec;
  const parsedDeployTimeoutSec = typeof deployTimeoutRaw === "number" ? deployTimeoutRaw : deployTimeoutRaw ? Number.parseInt(String(deployTimeoutRaw), 10) : null;
  const deployTimeoutSec = parsedDeployTimeoutSec ?? currentContext?.deployTimeoutSec ?? null;

  if (mode === "audit" || mode === "writeup") {
    return { mode, context: { auditDir, checkpoint, activeFinding, deploySha: null, deployTimeoutSec: null } };
  }

  if (mode === "fix") {
    if (!activeFinding) {
      throw new Error("Gyroly fix mode requires activeFinding.");
    }
    return { mode, context: { auditDir, checkpoint, activeFinding, deploySha: null, deployTimeoutSec: null } };
  }

  if (!deploySha) {
    throw new Error("Gyroly verify mode requires deploySha.");
  }
  if (!deployTimeoutSec || !Number.isFinite(deployTimeoutSec) || deployTimeoutSec <= 0) {
    throw new Error("Gyroly verify mode requires a positive deployTimeoutSec.");
  }
  return { mode, context: { auditDir, checkpoint, activeFinding, deploySha, deployTimeoutSec } };
}

function parseGyrolyAuditMode(value: string): GyrolyAuditMode {
  if (value === "audit" || value === "writeup" || value === "fix" || value === "verify") {
    return value;
  }
  throw new Error(`Expected Gyroly mode audit, writeup, fix or verify, got: ${value}`);
}




function renderMonitorPromptRequest(body: Record<string, unknown>, prompt: string): string {
  const planMode = body.planMode === true;
  const reflectionLevel = parseReflectionLevel(body.reflectionLevel);
  const lines = [prompt.trim()];
  if (planMode) {
    lines.push(
      "",
      "Instruction monitor: traite ce prompt en mode plan. Ne modifie pas de fichiers; produis un plan décisionnel clair et attends une instruction explicite avant exécution."
    );
  }
  if (reflectionLevel !== "standard") {
    lines.push("", `Instruction monitor: niveau de réflexion demandé: ${reflectionLevel}.`);
  }
  return lines.join("\n");
}

function parseReflectionLevel(value: unknown): "standard" | "low" | "medium" | "high" {
  if (value === "low" || value === "medium" || value === "high") {
    return value;
  }
  return "standard";
}

function resolveGyrolySeverityPayload(body: Record<string, unknown>, current: GyrolySeverity): GyrolySeverity {
  const value = typeof body.fixSeverityThreshold === "string" ? body.fixSeverityThreshold : null;
  if (!value) {
    return current;
  }
  return parseGyrolySeverity(value);
}

function parseGyrolySeverity(value: string): GyrolySeverity {
  if (value === "Critique" || value === "Grave" || value === "Moyen" || value === "Faible") {
    return value;
  }
  throw new Error(`Expected Gyroly severity Critique, Grave, Moyen or Faible, got: ${value}`);
}

function resolvePermissionsPayload(body: Record<string, unknown>, current: RunPermissions): RunPermissions {
  const next = { ...current };
  for (const key of ["allowPush", "allowDeployWait", "allowCompact"] as const) {
    if (typeof body[key] === "boolean") {
      next[key] = body[key];
    }
  }
  return next;
}


function renderGyrolyThresholdSwitchPrompt(run: RunState): string {
  return `Le seuil de fix Gyroly vient de passer à ${run.gyrolyFixSeverityThreshold}.
En mode fix, ne traite que les findings de sévérité au moins égale à ce seuil.`;
}

function renderPermissionSwitchPrompt(run: RunState): string {
  return `Les autorisations OpenClaw viennent de changer.
Push/merge/run fix push/run merge: ${run.permissions.allowPush ? "autorisé" : "interdit"}
Wait deploy: ${run.permissions.allowDeployWait ? "autorisé" : "interdit"}
/compact: ${run.permissions.allowCompact ? "autorisé" : "interdit"}
Respecte strictement ces autorisations avant toute prochaine action.`;
}

function renderGyrolyModeSwitchPrompt(run: RunState): string {
  const context = run.gyrolyAuditContext;
  if (!run.gyrolyAuditMode || !context) {
    return "Le mode audit Gyroly a été retiré. Reviens à la mission globale courante.";
  }
  return `Le mode audit Gyroly vient de passer à ${run.gyrolyAuditMode}.
Checkpoint autorisé: ${context.checkpoint}
Dossier audit: ${context.auditDir}
Finding actif: ${context.activeFinding ?? "aucun"}
Commit déploiement attendu: ${context.deploySha ?? "non applicable"}
Timeout déploiement: ${context.deployTimeoutSec ?? "non applicable"}
Seuil fix: ${run.gyrolyFixSeverityThreshold}
Respecte strictement ce mode avant toute prochaine action.`;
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
