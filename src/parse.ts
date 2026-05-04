import { NextStepsResponseSchema, type NextStepsResponse } from "./types.js";

export interface ParseResult {
  ok: boolean;
  data?: NextStepsResponse;
  error?: string;
}

export function parseNextStepsResponse(input: string): ParseResult {
  const candidates = collectJsonCandidates(input);

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      const result = NextStepsResponseSchema.safeParse(parsed);
      if (result.success) {
        return { ok: true, data: result.data };
      }
    } catch {
      // Try the next candidate.
    }
  }

  return {
    ok: false,
    error: "No valid next_steps JSON object found in Codex response."
  };
}

function collectJsonCandidates(input: string): string[] {
  const candidates: string[] = [input.trim()];

  for (const match of input.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]) {
      candidates.push(match[1].trim());
    }
  }

  const objectCandidate = extractFirstJsonObject(input);
  if (objectCandidate) {
    candidates.push(objectCandidate);
  }

  return [...new Set(candidates.filter(Boolean))];
}

function extractFirstJsonObject(input: string): string | null {
  const start = input.indexOf("{");
  if (start === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < input.length; i += 1) {
    const char = input[i];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === "\"") {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return input.slice(start, i + 1);
      }
    }
  }

  return null;
}
