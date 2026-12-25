import type { Activity, AgentStatus, RunSnapshot, StageRuntime } from '../../shared/contracts';
import { ceoOf, ROLE_PROFILES, STARTER_ROLES, type Team, type TeamMember, type TeamRole, workersOf } from '../../shared/team';
import type { Mood, Order } from '../world/world';

// Turns real task data into what the office shows. Nothing here is invented:
// a person only walks to a desk when the engine has a stage for them.

export const isOpen = (run: RunSnapshot): boolean => ['pending', 'running', 'escalated'].includes(run.status);
export const isBusy = (run: RunSnapshot | undefined): boolean => run?.status === 'pending' || run?.status === 'running';

const isCeoStage = (stage: StageRuntime): boolean => stage.spec.role === 'plan';
export const memberOf = (team: Team, stage: StageRuntime): TeamMember | undefined =>
  isCeoStage(stage) ? ceoOf(team) : team.members.find((member) => member.id === stage.spec.assigneeId);
export const workerStages = (run: RunSnapshot): StageRuntime[] => run.stages.filter((stage) => !isCeoStage(stage));

function moodOf(stage: StageRuntime): Mood {
  switch (stage.status) {
    case 'escalated': case 'failed': return 'stuck';
    case 'queued': return 'wait';
    case 'passed': case 'skipped': case 'cancelled': return 'rest';
    default: return 'work';
  }
}
const URGENCY: Mood[] = ['stuck', 'work', 'wait', 'rest'];

export function ordersFor(team: Team, run: RunSnapshot | undefined, state: { party: boolean; listening: boolean; sleepy: boolean }): Map<string, Order> {
  const orders = new Map<string, Order>();
  const working = run && isOpen(run) ? run : undefined;
  if (!working) {
    for (const member of team.members) {
      const mood: Mood = state.party ? 'cheer' : state.listening ? 'listen' : state.sleepy && member.role !== 'ceo' ? 'asleep' : 'idle';
      orders.set(member.id, { spot: 'seat', mood });
    }
    return orders;
  }
  const plan = working.stages.find(isCeoStage);
  const planned = plan?.status === 'passed' || plan?.status === 'skipped';
  const ceoMood: Mood = !plan || !planned ? (plan && moodOf(plan) === 'stuck' ? 'stuck' : 'think') : 'rest';
  for (const member of team.members) {
    if (member.role === 'ceo') { orders.set(member.id, { spot: 'desk', mood: ceoMood }); continue; }
    if (!planned) { orders.set(member.id, { spot: 'seat', mood: 'listen' }); continue; }
    const moods = workerStages(working).filter((stage) => stage.spec.assigneeId === member.id).map(moodOf);
    const mood = URGENCY.find((candidate) => moods.includes(candidate));
    // No work, or all of it done: lights out. Nothing runs for this person, so nothing is spent.
    orders.set(member.id, !mood || mood === 'rest' ? { spot: 'seat', mood: 'asleep' } : { spot: 'desk', mood });
  }
  return orders;
}

const MOOD_WORDS: Record<Mood, string> = {
  idle: 'Waiting', listen: 'Listening', asleep: 'Asleep', think: 'Planning', work: 'Working', wait: 'Up next', stuck: 'Stuck', rest: 'Coffee', cheer: 'Party'
};
export const moodWord = (mood: Mood): string => MOOD_WORDS[mood];

export function stageWord(stage: StageRuntime): string {
  switch (stage.status) {
    case 'queued': return 'Waiting';
    case 'gated': return 'Checking';
    case 'retrying': return 'Trying again';
    case 'passed': return 'Done';
    case 'skipped': return 'Skipped';
    case 'escalated': case 'failed': return 'Needs you';
    case 'cancelled': return 'Stopped';
    default: return isCeoStage(stage) ? 'Planning' : 'Working';
  }
}

const CHECK_WORDS: Record<string, string> = {
  agent_exit: 'The AI tool stopped with an error', result_schema: 'The AI tool gave no usable answer', agent_status: 'The AI tool says it could not do it',
  read_only: 'This job may only read, but files changed', secret_scan: 'Something that looks like a password or key was found', evidence: 'The changes could not be checked',
  verification: 'The result could not be checked', scope: 'Files outside this job were changed', acceptance: 'A check on the result failed', packet_evidence: 'The result could not be saved', publish_outputs: 'A file you asked for is missing'
};

/** Why someone is stuck, in words a person can act on. The full text stays in the log. */
export function plainReason(stage: StageRuntime, toolName: (id: string) => string): string {
  const raw = stage.failureReason || stage.gates.find((gate) => gate.result !== 'pass')?.reason || '';
  if (!raw) return 'The work stopped before it was finished.';
  const tool = stage.agentId ? toolName(stage.agentId) : 'The AI tool';
  if (raw.startsWith('quota: signed_out')) return `${tool} is not signed in, and nobody else could take over. Sign in to it in a terminal, then try again.`;
  if (raw.startsWith('quota:')) return `${tool} has used up its limit, and nobody else could take over. Wait for it to reset or use another AI.`;
  const [, check, detail] = /^([a-z_]+): ([\s\S]*)$/.exec(raw) ?? [];
  return check && CHECK_WORDS[check] ? `${CHECK_WORDS[check]}. ${detail}` : raw;
}

export function runWord(run: RunSnapshot): string {
  return { pending: 'Starting', running: 'In progress', escalated: 'Needs you', done: 'Done', failed: 'Failed', cancelled: 'Stopped' }[run.status];
}

/** One line for the sign at the top of the office. */
export function headline(team: Team, run: RunSnapshot | undefined): string {
  if (!run || !isOpen(run)) return 'The team is ready for a task';
  const ceo = ceoOf(team).name;
  if (run.status === 'escalated') return 'The team needs you';
  const work = workerStages(run);
  if (!work.length) return `${ceo} is reading the task`;
  const active = work.filter((stage) => moodOf(stage) === 'work').map((stage) => memberOf(team, stage)?.name).filter(Boolean);
  const finished = work.filter((stage) => moodOf(stage) === 'rest').length;
  return `${active.length ? `${[...new Set(active)].join(' and ')} working` : 'Handing over'} · ${finished} of ${work.length} done`;
}

export function activityLine({ kind, detail }: Activity): string {
  if (kind === 'writing') return detail ? `Writing ${detail}` : 'Writing code';
  if (kind === 'reading') return detail ? `Reading ${detail}` : 'Reading';
  if (kind === 'searching') return 'Searching the code';
  if (kind === 'running') return 'Running a command';
  return 'Thinking';
}

// ---------------------------------------------------------------------------
// Levels, tokens and badges, all counted from finished work
// ---------------------------------------------------------------------------

export interface Progress { xp: number; level: number; next: number; into: number; done: number; tokens: number }
const levelAt = (level: number): number => 25 * (level - 1) ** 2;

export function progressOf(xp: number): Pick<Progress, 'level' | 'next' | 'into'> {
  const level = Math.floor(Math.sqrt(xp / 25)) + 1;
  return { level, into: xp - levelAt(level), next: levelAt(level + 1) - levelAt(level) };
}

export function memberProgress(memberId: string, runs: RunSnapshot[]): Progress {
  let xp = 0; let done = 0; let tokens = 0;
  for (const run of runs) for (const stage of run.stages) {
    const owner = run.team ? memberOf(run.team, stage)?.id : undefined;
    if (owner !== memberId) continue;
    tokens += tokensOf(stage);
    if (stage.status !== 'passed') continue;
    done += 1;
    xp += (isCeoStage(stage) ? 15 : 20) + Math.min(20, (stage.filesChanged?.length ?? 0) * 2) + (stage.attempt > 1 ? 5 : 0);
  }
  return { xp, done, tokens, ...progressOf(xp) };
}

const tokensOf = (stage: StageRuntime): number => (stage.tokens?.input ?? 0) + (stage.tokens?.output ?? 0);
export const runTokens = (run: RunSnapshot): number => run.stages.reduce((sum, stage) => sum + tokensOf(stage), 0);
/** A plus sign means some tools did not say how much they used. */
export const tokenText = (runs: RunSnapshot[]): string => {
  const silent = runs.some((run) => run.stages.some((stage) => stage.status === 'passed' && !stage.tokens));
  return `${shortCount(runs.reduce((sum, run) => sum + runTokens(run), 0))}${silent ? '+' : ''} tokens`;
};
export const shortCount = (count: number): string =>
  count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : count >= 10_000 ? `${Math.round(count / 1000)}k` : count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);

const sleepers = (run: RunSnapshot): number =>
  run.team ? workersOf(run.team).filter((member) => !run.stages.some((stage) => stage.spec.assigneeId === member.id)).length : 0;

export interface Badge { id: string; name: string; hint: string; earned: boolean }

export function badgesOf(runs: RunSnapshot[]): Badge[] {
  const done = runs.filter((run) => run.status === 'done' && run.team);
  const stages = done.flatMap((run) => workerStages(run).map((stage) => ({ run, stage })));
  const ended = (run: RunSnapshot): Date => new Date(run.updatedAt ?? run.createdAt);
  const files = stages.reduce((sum, { stage }) => sum + (stage.filesChanged?.length ?? 0), 0);
  const list: Array<[string, string, string, boolean]> = [
    ['first', 'First quest', 'Finish one task', done.length >= 1],
    ['nap', 'Power nap', 'Let people sleep through 5 jobs they were not needed for', done.reduce((sum, run) => sum + sleepers(run), 0) >= 5],
    ['solo', 'Big brain', 'The CEO answers a task alone', done.some((run) => !workerStages(run).length)],
    ['full', 'Full house', 'Everyone gets work in one task', done.some((run) => workerStages(run).length > 0 && sleepers(run) === 0)],
    ['grit', 'Second try', 'Someone fails a check, tries again and makes it', stages.some(({ stage }) => stage.status === 'passed' && stage.attempt > 1)],
    ['cover', 'Got your back', 'One AI steps in for another', stages.some(({ run, stage }) => stage.status === 'passed' && stage.agentId !== run.team?.members.find((member) => member.id === stage.spec.assigneeId)?.agentId)],
    ['night', 'Night shift', 'Finish a task between midnight and 5', done.some((run) => ended(run).getHours() < 5)],
    ['friday', 'Friday deploy', 'Finish a task on a Friday after 4 pm. Brave.', done.some((run) => ended(run).getDay() === 5 && ended(run).getHours() >= 16)],
    ['files', 'Keyboard smasher', 'Change 50 files', files >= 50],
    ['ten', 'Regulars', 'Finish 10 tasks', done.length >= 10]
  ];
  return list.map(([id, name, hint, earned]) => ({ id, name, hint, earned }));
}

// ---------------------------------------------------------------------------
// Hiring
// ---------------------------------------------------------------------------

const STRONG = ['claude-code', 'codex', 'cursor-agent', 'gemini-cli', 'opencode', 'antigravity', 'qwen-code'];
const LIGHT = ['opencode', 'gemini-cli', 'qwen-code', 'antigravity', 'codex', 'claude-code', 'cursor-agent'];
const TESTER = ['codex', 'claude-code', 'cursor-agent', 'gemini-cli', 'opencode', 'antigravity', 'qwen-code'];
const LIKES: Record<TeamRole, string[]> = {
  ceo: STRONG, senior: TESTER, junior: LIGHT, frontend: STRONG, backend: TESTER, marketing: LIGHT, qa: TESTER, research: LIGHT
};

/** AI tools a team member can use. The CEO needs one that can plan. */
export const toolsFor = (role: TeamRole, agents: AgentStatus[]): AgentStatus[] =>
  agents.filter((agent) => agent.family !== 'human' && (role !== 'ceo' || agent.roles.includes('plan')));

export function favouriteTool(role: TeamRole, agents: AgentStatus[]): string {
  const ready = toolsFor(role, agents).filter((agent) => agent.detected);
  return LIKES[role].find((id) => ready.some((agent) => agent.id === id)) ?? ready[0]?.id ?? 'claude-code';
}

export function hire(role: TeamRole, agents: AgentStatus[], team: TeamMember[]): TeamMember {
  const profile = ROLE_PROFILES[role];
  const taken = new Set(team.map((member) => member.name.toLowerCase()));
  const spare = ['Zoe', 'Bo', 'Kit', 'Ravi', 'Ivy', 'Gus', 'Ana', 'Theo', 'Suki'];
  const name = [profile.defaultName, ...spare].find((candidate) => !taken.has(candidate.toLowerCase())) ?? 'New hire';
  let number = 1; while (team.some((member) => member.id === `${role}-${number}`)) number += 1;
  const twins = team.filter((member) => member.role === role).length;
  return { id: `${role}-${number}`, name, role, agentId: favouriteTool(role, agents), brain: profile.brain, model: '', look: (profile.look + twins * 11) % 1000 };
}

export const starterTeam = (agents: AgentStatus[]): Team =>
  ({ version: 1, members: STARTER_ROLES.reduce<TeamMember[]>((team, role) => [...team, hire(role, agents, team)], []) });
