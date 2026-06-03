import { z } from "zod";

export const NextStepSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  reason: z.string().min(1),
  risk: z.enum(["low", "medium", "high"])
});

export const NextStepsResponseSchema = z.object({
  status: z.enum(["continue", "blocked", "done", "needs_human_decision"]),
  summary: z.string(),
  next_steps: z.array(NextStepSchema).default([]),
  blocking_reason: z.string().nullable().default(null),
  human_question: z.string().nullable().default(null)
});

export type NextStepsResponse = z.infer<typeof NextStepsResponseSchema>;

export const ConfigSchema = z.object({
  project: z
    .object({
      name: z.string().default("openclaw-target"),
      repoPath: z.string().optional()
    })
    .default({ name: "openclaw-target" }),
  codex: z
    .object({
      command: z.string().default("codex"),
      sandbox: z.enum(["workspace-write", "read-only", "danger-full-access"]).default("workspace-write"),
      approvalPolicy: z.enum(["never", "on-request", "untrusted"]).default("never"),
      model: z.string().optional(),
      maxTurns: z.coerce.number().int().positive().default(20),
      turnTimeoutMinutes: z.coerce.number().positive().default(45)
    })
    .default({
      command: "codex",
      sandbox: "workspace-write",
      approvalPolicy: "never",
      maxTurns: 20,
      turnTimeoutMinutes: 45
    }),
  loop: z
    .object({
      maxStaleTurns: z.coerce.number().int().positive().default(3),
      maxRepeatedPlans: z.coerce.number().int().positive().default(2),
      maxConsecutiveDone: z.coerce.number().int().positive().default(3),
      minMeaningfulDiffLines: z.coerce.number().int().nonnegative().default(3),
      requireNextStepsJson: z.boolean().default(true)
    })
    .default({
      maxStaleTurns: 3,
      maxRepeatedPlans: 2,
      maxConsecutiveDone: 3,
      minMeaningfulDiffLines: 3,
      requireNextStepsJson: true
    }),
  notifications: z
    .object({
      channels: z.array(z.enum(["terminal", "file"])).default(["terminal"]),
      terminalBell: z.boolean().default(true),
      webhookUrl: z.string().nullable().default(null)
    })
    .default({
      channels: ["terminal"],
      terminalBell: true,
      webhookUrl: null
    })
});

export type OpenClawConfig = z.infer<typeof ConfigSchema>;

export const RunStatusSchema = z.enum(["running", "blocked", "done", "stopped", "failed"]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const BlockerSchema = z.object({
  reason: z.string(),
  message: z.string(),
  suggestedAction: z.string(),
  elapsedMs: z.number().int().nonnegative().optional(),
  elapsedHuman: z.string().optional()
});

export type Blocker = z.infer<typeof BlockerSchema>;

export const PromptRequestSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  requestedAt: z.string(),
  consumedAt: z.string().nullable().default(null)
});

export type PromptRequest = z.infer<typeof PromptRequestSchema>;

export const RunStateSchema = z.object({
  id: z.string(),
  source: z.enum(["start", "attach"]).default("start"),
  target: z.string(),
  status: RunStatusSchema,
  codexSessionId: z.string().nullable(),
  codexSandbox: z.enum(["workspace-write", "read-only", "danger-full-access"]).nullable().default(null),
  codexApprovalPolicy: z.enum(["never", "on-request", "untrusted"]).nullable().default(null),
  browserMode: z.boolean().default(false),
  allowGitOps: z.boolean().default(false),
  mission: z.string().nullable().default(null),
  continueAfterDone: z.boolean().default(false),
  doneCount: z.number().int().nonnegative().default(0),
  emptyDoneCount: z.number().int().nonnegative().default(0),
  maxConsecutiveDone: z.number().int().positive().default(3),
  autonomyPolicy: z.string().nullable().default(null),
  autoBlockerResponse: z.string().nullable().default(null),
  autoBlockerCount: z.number().int().nonnegative().default(0),
  attachedAt: z.string().nullable().default(null),
  blockedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
  elapsedMs: z.number().int().nonnegative().nullable().default(null),
  elapsedHuman: z.string().nullable().default(null),
  turn: z.number().int().nonnegative(),
  startedAt: z.string(),
  updatedAt: z.string(),
  blocker: BlockerSchema.nullable(),
  planHashes: z.array(z.string()),
  finalRenderHashes: z.array(z.string()),
  maxTurns: z.number().int().positive().nullable(),
  maxStaleTurns: z.number().int().positive(),
  maxRepeatedPlans: z.number().int().positive(),
  turnTimeoutMinutes: z.number().positive()
});

export type RunState = z.infer<typeof RunStateSchema>;

export type CodexTurnKind =
  | "initial"
  | "next_steps"
  | "repair_next_steps"
  | "execute_steps"
  | "auto_answer_blocker"
  | "done_followup"
  | "user_prompt";

export interface CodexTurnResult {
  exitCode: number;
  finalMessage: string;
  sessionId: string | null;
  stderr: string;
  stdout: string;
  timedOut: boolean;
}

export interface NotificationPayload {
  runId: string;
  level: "blocked" | "failed" | "done" | "stopped";
  reason: string;
  message: string;
  lastTurn: number;
  suggestedAction: string;
  elapsedMs: number;
  elapsedHuman: string;
  recoveryCount?: number;
  doneVerificationCount?: number;
  doneCount?: number;
  mission?: string | null;
  blockingReason?: string | null;
}
