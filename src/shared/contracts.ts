import { z } from 'zod';
import { brainSchema, modelNameSchema, teamSchema, type Team } from './team';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const logLevelSchema = z.enum(['debug', 'info', 'warn', 'error']);
export type LogLevel = z.infer<typeof logLevelSchema>;

export const errorClassSchema = z.enum(['transient', 'permanent', 'input', 'environment', 'cancelled']);
export type ErrorClass = z.infer<typeof errorClassSchema>;

export const stageSchema = z.enum(['dispatch', 'orchestrate']);
export type Stage = z.infer<typeof stageSchema>;

export class PipelineError extends Error {
  readonly name = 'PipelineError';
  constructor(
    public readonly cls: ErrorClass,
    public readonly stage: Stage,
    public readonly userMessage: string,
    public readonly retryAfterMs?: number
  ) {
    super(userMessage);
  }
}

export const pipelineLogSchema = z.object({
  timestamp: z.string(),
  level: logLevelSchema,
  event: z.string(),
  message: z.string(),
  jobId: z.string().optional(),
  runId: z.string().optional(),
  stage: stageSchema.optional(),
  provider: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  errorClass: errorClassSchema.optional(),
  data: z.record(z.string(), z.string()).optional()
});
export type PipelineLog = z.infer<typeof pipelineLogSchema>;

// ---------------------------------------------------------------------------
// Roles, stages, pipelines
// ---------------------------------------------------------------------------

export const roleKindSchema = z.enum(['research', 'plan', 'execute', 'test', 'review', 'deliver']);
export type RoleKind = z.infer<typeof roleKindSchema>;

export const stageStatusSchema = z.enum([
  'queued', 'routed', 'contract_ready', 'running', 'gated',
  'passed', 'failed', 'retrying', 'escalated', 'skipped', 'cancelled'
]);
export type StageStatus = z.infer<typeof stageStatusSchema>;

export const stageSpecSchema = z.object({
  id: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+(?![\s\S])/, 'Stage IDs may contain only ASCII letters, digits, underscores and hyphens.'),
  title: z.string().min(1).default(''),
  role: roleKindSchema,
  agentId: z.string().nullable().default(null),
  acceptanceCommands: z.array(z.string()).default([]),
  allowedFiles: z.array(z.string()).default([]),
  forbiddenFiles: z.array(z.string()).default([]),
  retries: z.number().int().min(0).max(5).default(2),
  // Office runs: which team member owns the stage and what the CEO told them.
  assigneeId: z.string().max(32).optional(),
  brief: z.string().max(6000).optional(),
  dependsOn: z.array(z.string()).optional(),
  brain: brainSchema.optional(),
  model: modelNameSchema.optional(),
  // A flexible stage prefers its agent but may be covered by another one.
  flexible: z.boolean().optional()
});
export type StageSpec = z.infer<typeof stageSpecSchema>;

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export const agentTierSchema = z.enum(['A', 'B', 'C']);
export type AgentTier = z.infer<typeof agentTierSchema>;

export const agentStatusSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  tier: agentTierSchema,
  family: z.enum(['anthropic', 'openai', 'google', 'cursor', 'other', 'human']),
  detected: z.boolean(),
  version: z.string().default(''),
  installHint: z.string().default(''),
  health: z.enum(['ready', 'not_installed', 'probe_failed']).default('ready'),
  costClass: z.number().min(0).max(1).default(0.5),
  latencyClass: z.number().min(0).max(1).default(0.5),
  roles: z.array(roleKindSchema).default([]),
  authenticated: z.boolean().optional(),
  remainingRequests: z.number().nonnegative().optional()
});
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const agentResultsSchema = z.object({
  status: z.enum(['completed', 'failed']),
  summary: z.string(),
  filesChanged: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  unresolved: z.array(z.string()).default([]),
  confidence: z.enum(['low', 'medium', 'high']).default('medium'),
  // Only the CEO's plan carries assignments; the engine validates each entry.
  assignments: z.array(z.unknown()).optional()
});
export type AgentResult = z.infer<typeof agentResultsSchema>;

// ---------------------------------------------------------------------------
// Memory ledger (shared between agents)
// ---------------------------------------------------------------------------

export const memoryCategorySchema = z.enum(['conventions', 'decisions', 'failures', 'interfaces']);
export type MemoryCategory = z.infer<typeof memoryCategorySchema>;

export const memoryEntrySchema = z.object({
  id: z.string(),
  category: memoryCategorySchema,
  content: z.string().min(1),
  sourceRunId: z.string().default(''),
  createdAt: z.string(),
  confidence: z.number().min(0).max(1).default(0.9)
});
export type MemoryEntry = z.infer<typeof memoryEntrySchema>;

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

export const runStatusSchema = z.enum(['pending', 'running', 'escalated', 'done', 'failed', 'cancelled']);

export const gateResultSchema = z.object({
  gate: z.string(),
  result: z.enum(['pass', 'fail', 'error']),
  reason: z.string().default(''),
  durationMs: z.number().nonnegative().default(0)
});
export type GateResult = z.infer<typeof gateResultSchema>;

export const artifactRefSchema = z.object({
  name: z.string(),
  path: z.string()
});
export type ArtifactRef = z.infer<typeof artifactRefSchema>;

export const tokenUsageSchema = z.object({
  input: z.number().int().nonnegative(),
  output: z.number().int().nonnegative()
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

export const stageRuntimeSchema = z.object({
  spec: stageSpecSchema,
  status: stageStatusSchema.default('queued'),
  agentId: z.string().nullable().default(null),
  attempt: z.number().int().min(1).default(1),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  summary: z.string().default(''),
  failureReason: z.string().default(''),
  gates: z.array(gateResultSchema).default([]),
  artifacts: z.array(artifactRefSchema).default([]),
  filesChanged: z.array(z.string()).optional(),
  tokens: tokenUsageSchema.optional()
});
export type StageRuntime = z.infer<typeof stageRuntimeSchema>;

export const runSnapshotSchema = z.object({
  id: z.string().min(1),
  goal: z.string().min(1),
  projectPath: z.string().min(1),
  projectName: z.string().default(''),
  templateId: z.string().default(''),
  branchPrefix: z.string().default('tawny-orch'),
  requestedOutputs: z.array(z.string()).default([]),
  publishedOutputs: z.array(z.string()).default([]),
  publicationIssues: z.array(z.string()).default([]),
  status: runStatusSchema.default('pending'),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
  team: teamSchema.optional(),
  stages: z.array(stageRuntimeSchema)
});
export type RunSnapshot = z.infer<typeof runSnapshotSchema>;

export const baseBranchSchema = z.object({
  branch: z.string().default('main'),
  detachedHead: z.boolean().default(false)
});

// ---------------------------------------------------------------------------
// Orchestration events (append-only ledger streamed to the renderer)
// ---------------------------------------------------------------------------

export const orchEventSchema = z.object({
  ts: z.string(),
  level: logLevelSchema.default('info'),
  type: z.string(),
  runId: z.string().optional(),
  stageId: z.string().optional(),
  agentId: z.string().optional(),
  message: z.string(),
  data: z.record(z.string(), z.string()).optional()
});
export type OrchEvent = z.infer<typeof orchEventSchema>;

// ---------------------------------------------------------------------------
// Task contract (handoff between stages/agents)
// ---------------------------------------------------------------------------

export const taskContractSchema = z.object({
  runId: z.string(),
  stageId: z.string(),
  role: roleKindSchema,
  agentId: z.string(),
  goal: z.string(),
  projectPath: z.string(),
  projectName: z.string().default(''),
  worktreePath: z.string().default(''),
  requestedOutputs: z.array(z.string()).default([]),
  baseBranch: z.string().default('main'),
  planSummary: z.string().default(''),
  researchSummary: z.string().default(''),
  diffSoFar: z.array(z.string()).default([]),
  testReport: z.string().default(''),
  reviewFindings: z.string().default(''),
  // Verified prior-stage packets are embedded into the next contract so an
  // agent never needs filesystem access to Tawny's private app-data directory.
  verifiedHandoffs: z.array(z.string()).default([]),
  memory: z.array(memoryEntrySchema).default([]),
  constraints: z.object({
    allowedFiles: z.array(z.string()).default([]),
    forbiddenFiles: z.array(z.string()).default([]),
    acceptanceCommands: z.array(z.string()).default([]),
    timeoutMinutes: z.number().int().min(1).max(180).default(15)
  }).default({ allowedFiles: [], forbiddenFiles: [], acceptanceCommands: [], timeoutMinutes: 15 }),
  previousFailure: z.object({
    gate: z.string(),
    reason: z.string()
  }).optional(),
  attempts: z.object({
    attempt: z.number().int().min(1),
    maxAttempts: z.number().int().min(1)
  }).default({ attempt: 1, maxAttempts: 3 }),
  brain: brainSchema.optional(),
  model: modelNameSchema.optional(),
  // Present on office runs. The CEO sees the roster; a worker sees its brief.
  office: z.object({
    you: z.string(),
    title: z.string(),
    brief: z.string().default(''),
    roster: z.array(z.object({ id: z.string(), name: z.string(), title: z.string(), skills: z.string() })).default([])
  }).optional(),
  strictOutput: z.object({
    path: z.string(),
    hint: z.string()
  }).optional()
});
export type TaskContract = z.infer<typeof taskContractSchema>;

export const artifactBundleSchema = z.object({
  stdoutSummary: z.string().default(''),
  result: agentResultsSchema.nullable().default(null),
  stderrTail: z.array(z.string()).default([]),
  exitCode: z.number().int().nullable().default(null),
  timedOut: z.boolean().default(false),
  sessionId: z.string().optional(),
  tokens: tokenUsageSchema.optional()
});
export type ArtifactBundle = z.infer<typeof artifactBundleSchema>;

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export const agentScoreRowSchema = z.object({
  agent: z.string(),
  role: roleKindSchema,
  attempts: z.number().int().min(0).default(0),
  passes: z.number().int().min(0).default(0),
  avgLatencyMs: z.number().nonnegative().default(0)
});
export type AgentScoreRow = z.infer<typeof agentScoreRowSchema>;

// ---------------------------------------------------------------------------
// App preferences and updates
// ---------------------------------------------------------------------------

export const preferencesSchema = z.object({
  fullscreen: z.boolean().default(true),
  sound: z.boolean().default(true)
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const appUpdateStateSchema = z.object({
  status: z.enum(['idle', 'checking', 'current', 'available', 'downloading', 'downloaded', 'installing', 'error']).default('idle'),
  currentVersion: z.string().default(''),
  version: z.string().default(''),
  releaseUrl: z.string().url().optional(),
  releaseNotes: z.string().default(''),
  percent: z.number().min(0).max(100).optional(),
  bytesPerSecond: z.number().nonnegative().optional(),
  publishedAt: z.string().optional(),
  checkedAt: z.string().optional(),
  message: z.string().optional()
});
export type AppUpdateState = z.infer<typeof appUpdateStateSchema>;

// ---------------------------------------------------------------------------
// Projects and offices
// ---------------------------------------------------------------------------

export const projectAttachmentSchema = z.object({
  path: z.string(),
  name: z.string(),
  isGit: z.boolean()
});
export type ProjectAttachment = z.infer<typeof projectAttachmentSchema>;

/** A project folder plus the team that works there, as shown on the title screen. */
export const officeSchema = projectAttachmentSchema.extend({
  available: z.boolean(),
  team: teamSchema.nullable(),
  openedAt: z.string().default('')
});
export type Office = z.infer<typeof officeSchema>;

export const projectConfigSchema = z.object({
  version: z.literal(1).default(1),
  team: teamSchema.optional(),
  openedAt: z.string().optional(),
  updatedAt: z.string().optional()
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

/** A worker's current action, reduced from CLI output for the speech bubble. */
export interface Activity {
  runId: string;
  stageId: string;
  kind: 'thinking' | 'reading' | 'searching' | 'writing' | 'running';
  detail: string;
}

/** Files the renderer may ask the shell to open. Main maps each one to a checked path. */
export const openTargetSchema = z.enum(['folder', 'report', 'contract', 'session']);
export type OpenTarget = z.infer<typeof openTargetSchema>;

export interface AppInfo {
  version: string;
  fullscreen: boolean;
}

export interface TawnyBridge {
  getInfo(): Promise<AppInfo>;
  listOffices(): Promise<Office[]>;
  pickOffice(): Promise<Office | null>;
  openOffice(path: string): Promise<Office>;
  prepareGit(path: string): Promise<void>;
  saveTeam(path: string, team: Team): Promise<void>;
  forgetOffice(path: string): Promise<void>;
  getAgents(force?: boolean): Promise<AgentStatus[]>;
  startTask(path: string, goal: string): Promise<RunSnapshot>;
  listTasks(path: string): Promise<RunSnapshot[]>;
  cancelTask(runId: string): Promise<void>;
  decide(input: { runId: string; stageId: string; action: 'retry' | 'skip'; agentId?: string }): Promise<void>;
  open(input: { runId: string; stageId?: string; target: OpenTarget }): Promise<void>;
  openSession(input: { runId: string; stageId: string }): Promise<void>;
  getPreferences(): Promise<Preferences>;
  savePreferences(next: Preferences): Promise<Preferences>;
  getUpdateState(): Promise<AppUpdateState>;
  checkForUpdates(): Promise<AppUpdateState>;
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<void>;
  openReleases(): Promise<void>;
  exportDiagnostics(): Promise<boolean>;
  minimize(): void;
  toggleFullscreen(): void;
  quit(): void;
  onRun(listener: (run: RunSnapshot) => void): () => void;
  onEvent(listener: (event: OrchEvent) => void): () => void;
  onActivity(listener: (activity: Activity) => void): () => void;
  onUpdateState(listener: (state: AppUpdateState) => void): () => void;
  onFullscreen(listener: (fullscreen: boolean) => void): () => void;
  /** The engine process stopped or came back. */
  onEngine(listener: (state: { ready: boolean; message: string }) => void): () => void;
}
