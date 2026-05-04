import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execa } from "execa";
import { runDir } from "./state.js";
import type { CodexTurnKind, CodexTurnResult, OpenClawConfig, RunState } from "./types.js";

export async function runCodexTurn(input: {
  stateDir: string;
  run: RunState;
  config: OpenClawConfig;
  prompt: string;
  turn: number;
  kind: CodexTurnKind;
}): Promise<CodexTurnResult> {
  const dir = runDir(input.stateDir, input.run.id);
  await mkdir(dir, { recursive: true });

  const prefix = `turn-${String(input.turn).padStart(3, "0")}`;
  const promptPath = path.join(dir, `${prefix}-prompt.md`);
  const eventsPath = path.join(dir, `${prefix}-events.jsonl`);
  const finalPath = path.join(dir, `${prefix}-final.md`);
  const stderrPath = path.join(dir, `${prefix}-stderr.log`);

  await writeFile(promptPath, input.prompt, "utf8");

  const args = buildCodexArgs(input.run, input.config, finalPath, input.kind);
  const eventsStream = createWriteStream(eventsPath, { flags: "w" });
  const stderrStream = createWriteStream(stderrPath, { flags: "w" });
  const subprocess = execa(input.config.codex.command, args, {
    cwd: input.run.target,
    input: input.prompt,
    timeout: input.run.turnTimeoutMinutes * 60_000,
    reject: false,
    all: false
  });

  let stdout = "";
  let stderr = "";
  subprocess.stdout?.on("data", (chunk: Buffer | string) => {
    const text = chunk.toString();
    stdout += text;
    eventsStream.write(text);
  });
  subprocess.stderr?.on("data", (chunk: Buffer | string) => {
    const text = chunk.toString();
    stderr += text;
    stderrStream.write(text);
  });

  const result = await subprocess;
  await closeStream(eventsStream);
  await closeStream(stderrStream);

  let finalMessage = "";
  try {
    finalMessage = await readFile(finalPath, "utf8");
  } catch {
    finalMessage = extractFinalMessageFromJsonl(stdout) ?? "";
    await writeFile(finalPath, finalMessage, "utf8");
  }

  return {
    exitCode: result.exitCode ?? 1,
    finalMessage,
    sessionId: extractSessionIdFromJsonl(stdout),
    stderr,
    stdout,
    timedOut: result.timedOut
  };
}

async function closeStream(stream: NodeJS.WritableStream): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    stream.once("error", reject);
    stream.end(() => {
      stream.off("error", reject);
      resolve();
    });
  });
}

function buildCodexArgs(run: RunState, config: OpenClawConfig, finalPath: string, kind: CodexTurnKind): string[] {
  const sandbox = run.codexSandbox ?? config.codex.sandbox;
  const approvalPolicy = run.codexApprovalPolicy ?? config.codex.approvalPolicy;
  const sharedConfig = ["-c", `approval_policy="${approvalPolicy}"`];
  const model = config.codex.model ? ["--model", config.codex.model] : [];

  if (kind === "initial") {
    return [
      "exec",
      "--cd",
      run.target,
      "--json",
      "--output-last-message",
      finalPath,
      "--sandbox",
      sandbox,
      ...sharedConfig,
      ...model,
      "-"
    ];
  }

  const resumeTarget = run.codexSessionId ? [run.codexSessionId] : ["--last"];
  return [
    "exec",
    "resume",
    ...resumeTarget,
    "--json",
    "--output-last-message",
    finalPath,
    "-c",
    `sandbox_mode="${sandbox}"`,
    ...sharedConfig,
    ...model,
    "-"
  ];
}

export function extractSessionIdFromJsonl(jsonl: string): string | null {
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }

    try {
      const parsed = JSON.parse(line) as unknown;
      const found = findSessionLikeValue(parsed);
      if (found) {
        return found;
      }
    } catch {
      // Ignore non-JSON output from Codex.
    }
  }

  return null;
}

function findSessionLikeValue(value: unknown, keyPath = ""): string | null {
  if (typeof value === "string") {
    if (/session|thread|conversation/i.test(keyPath) && looksLikeSessionId(value)) {
      return value;
    }
    return null;
  }

  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSessionLikeValue(item, keyPath);
      if (found) {
        return found;
      }
    }
    return null;
  }

  for (const [key, nested] of Object.entries(value)) {
    const found = findSessionLikeValue(nested, `${keyPath}.${key}`);
    if (found) {
      return found;
    }
  }

  return null;
}

function looksLikeSessionId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) || value.length >= 8;
}

function extractFinalMessageFromJsonl(jsonl: string): string | null {
  let latest: string | null = null;

  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }

    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      const text = findTextValue(parsed);
      if (text) {
        latest = text;
      }
    } catch {
      // Ignore non-JSON output.
    }
  }

  return latest;
}

function findTextValue(value: unknown): string | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTextValue(item);
      if (found) {
        return found;
      }
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  for (const key of ["final_message", "message", "text", "content"]) {
    if (typeof record[key] === "string") {
      return record[key];
    }
  }

  for (const nested of Object.values(record)) {
    const found = findTextValue(nested);
    if (found) {
      return found;
    }
  }

  return null;
}
