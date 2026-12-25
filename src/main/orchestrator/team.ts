import type { AgentStatus, RoleKind, StageRuntime, StageSpec } from '../../shared/contracts';
import {
  assignmentSchema, cappedBrain, ceoOf, workersOf,
  type Assignment, type Team, type TeamMember, type TeamRole, type WorkKind
} from '../../shared/team';

// ---------------------------------------------------------------------------
// Delegation. The CEO is the only model that always runs. It answers with a
// short plan, and only the members named in that plan get a stage. Everybody
// else has no stage, so no process is started and no token is spent for them.
// ---------------------------------------------------------------------------

export const CEO_STAGE_ID = 'ceo-plan';
export const MAX_ASSIGNMENTS = 6;
export const MAX_PARALLEL_READERS = 2;

const KIND_ROLE: Record<WorkKind, RoleKind> = { research: 'research', build: 'execute', test: 'test', review: 'review' };
/** Used when a worker's CLI cannot do the exact kind, for example tests without a shell. */
const KIND_FALLBACK: Record<WorkKind, RoleKind[]> = {
  research: ['plan', 'review'], build: [], test: ['review'], review: ['research', 'plan']
};

export function buildCeoStage(team: Team): StageSpec {
  const ceo = ceoOf(team);
  return {
    id: CEO_STAGE_ID, title: 'Read the task and split the work', role: 'plan', agentId: ceo.agentId,
    assigneeId: ceo.id, brain: ceo.brain, model: ceo.model, flexible: true,
    acceptanceCommands: [], allowedFiles: [], forbiddenFiles: [], retries: 1
  };
}

export function stageRoleFor(kind: WorkKind, supported: readonly string[] | undefined): RoleKind {
  const wanted = KIND_ROLE[kind];
  if (!supported || supported.includes(wanted)) return wanted;
  return KIND_FALLBACK[kind].find((role) => supported.includes(role)) ?? wanted;
}

/** Secrets are always off limits. Deployment files open up only when the user asks about them. */
export function protectedPaths(goal: string): string[] {
  const paths = ['.env*', '**/.env*'];
  if (!/\.github|github actions?|workflows?\b|\bci\b|pipeline|deploy/i.test(goal)) paths.push('.github/**');
  if (!/\binfra|terraform|deploy|kubernetes|docker/i.test(goal)) paths.push('infra/**');
  return paths;
}

function findWorker(team: Team, wanted: string): TeamMember | undefined {
  const key = wanted.trim().toLowerCase();
  const workers = workersOf(team);
  return workers.find((member) => member.id === key)
    ?? workers.find((member) => member.name.toLowerCase() === key)
    ?? workers.find((member) => member.role === key);
}

/** Accept what is usable in the CEO's answer; undefined means there is no plan at all. */
export function readAssignments(raw: unknown): Assignment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed = raw.slice(0, MAX_ASSIGNMENTS).map((item) => assignmentSchema.safeParse(item));
  const usable = parsed.flatMap((result) => (result.success ? [result.data] : []));
  return raw.length > 0 && usable.length === 0 ? undefined : usable;
}

export function stagesFromAssignments(
  assignments: Assignment[], team: Team, goal: string,
  rolesOf: (agentId: string) => readonly string[] | undefined
): StageSpec[] {
  const stageIds = new Map<string, string>();
  const stages: StageSpec[] = [];
  assignments.slice(0, MAX_ASSIGNMENTS).forEach((assignment, index) => {
    const worker = findWorker(team, assignment.assignee) ?? bestWorker(team, `${assignment.title} ${assignment.brief}`);
    const id = `task-${index + 1}`;
    const role = stageRoleFor(assignment.kind, rolesOf(worker.agentId));
    // Only earlier tasks can be waited for, which also makes cycles impossible.
    const dependsOn = [...new Set(assignment.dependsOn.flatMap((name) => stageIds.get(name.trim().toLowerCase()) ?? []))];
    for (const alias of [assignment.id, assignment.title, id, String(index + 1)]) {
      const key = alias.trim().toLowerCase();
      if (key && !stageIds.has(key)) stageIds.set(key, id);
    }
    stages.push({
      id, title: assignment.title, brief: assignment.brief, role, agentId: worker.agentId, assigneeId: worker.id,
      brain: cappedBrain(assignment.effort, worker.brain), model: worker.model, flexible: true, dependsOn,
      acceptanceCommands: [], allowedFiles: [], forbiddenFiles: role === 'execute' || role === 'test' ? protectedPaths(goal) : [],
      retries: 1
    });
  });
  return stages;
}

const ROLE_HINTS: Array<{ role: TeamRole; pattern: RegExp }> = [
  { role: 'marketing', pattern: /\b(readme|copy|marketing|landing text|slogan|blog|release notes?|announce\w*|docs?|documentation|naming)\b/i },
  { role: 'frontend', pattern: /\b(ui|ux|css|html|style\w*|layout|page|button|screen|design|react|vue|component|frontend|colou?rs?|responsive)\b/i },
  { role: 'qa', pattern: /\b(tests?|testing|review|audit|verify|coverage)\b/i },
  { role: 'research', pattern: /\b(research|compare|investigate|explain|find out|analy[sz]e|why)\b/i },
  { role: 'backend', pattern: /\b(api|server|database|sql|endpoint|backend|auth\w*|script|cron)\b/i },
  { role: 'junior', pattern: /\b(rename|typo|comment|small|tiny|simple|chore)\b/i }
];

/** No-model routing, used when the CEO names nobody we know or cannot answer. */
export function bestWorker(team: Team, text: string): TeamMember {
  const workers = workersOf(team);
  for (const { role, pattern } of ROLE_HINTS) {
    const match = workers.find((member) => member.role === role);
    if (match && pattern.test(text)) return match;
  }
  for (const role of ['senior', 'backend', 'frontend', 'junior'] as TeamRole[]) {
    const match = workers.find((member) => member.role === role);
    if (match) return match;
  }
  return workers[0];
}

/** The office keeps working when the CEO model is down: one worker takes the task as written. */
export function fallbackAssignments(goal: string, team: Team): Assignment[] {
  const worker = bestWorker(team, goal);
  const kind: WorkKind = worker.role === 'research' ? 'research'
    : worker.role === 'qa' && !/\b(write|add|create)\b/i.test(goal) ? 'review' : 'build';
  return [{
    id: 'task-1', assignee: worker.id, title: goal.replace(/\s+/g, ' ').trim().slice(0, 80), brief: goal.slice(0, 6000), kind, dependsOn: [], effort: worker.brain
  }];
}

export function isReader(spec: StageSpec): boolean {
  return spec.role !== 'execute' && spec.role !== 'test';
}

/**
 * Pick what may run now. Readers can share the folder. A writer always works
 * alone, because the engine proves who changed what by comparing the folder
 * before and after each stage.
 */
export function nextBatch(stages: StageRuntime[]): number[] {
  const done = new Set(stages.filter((stage) => stage.status === 'passed' || stage.status === 'skipped').map((stage) => stage.spec.id));
  const open = stages.flatMap((stage, index) => (done.has(stage.spec.id) ? [] : [index]));
  const ready = open.filter((index) => {
    const wanted = stages[index].spec.dependsOn;
    return wanted ? wanted.every((id) => done.has(id)) : index === open[0];
  });
  if (!ready.length) return open.slice(0, 1);
  const readers = ready.filter((index) => stages[index].spec.dependsOn && isReader(stages[index].spec));
  return readers.length > 1 ? readers.slice(0, MAX_PARALLEL_READERS) : ready.slice(0, 1);
}

export function readyForWork(status: AgentStatus | undefined, role: RoleKind): boolean {
  return Boolean(status?.detected && status.health === 'ready' && status.authenticated !== false &&
    status.remainingRequests !== 0 && status.roles.includes(role));
}
