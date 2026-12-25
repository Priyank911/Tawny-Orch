import type { AgentScoreRow, AgentStatus, RoleKind, StageSpec } from '../../shared/contracts';
import { eligibility } from './eligibility';

// Capability + score routing. Pins override ranking, never hard eligibility checks.

export const WEIGHTS = {
  pass: 0.55,
  cost: 0.15,
  speed: 0.15,
  load: 0.1,
  family: 0.3
} as const;

const PRIOR_PASS_RATE = 0.75;

const FAMILY_OF: Record<string, string> = {
  'claude-code': 'anthropic',
  codex: 'openai',
  'gemini-cli': 'google',
  'cursor-agent': 'cursor',
  opencode: 'other',
  antigravity: 'google',
  'muse-code': 'other',
  'qwen-code': 'other',
  manual: 'human'
};

export interface RouterAgent {
  status: AgentStatus;
  currentLoad: number;
}

export function independentVerificationPenalty(
  candidateAgentId: string,
  authorFamily: string | undefined,
  loadBearers: Map<string, string>,
  candidateFamily = FAMILY_OF[candidateAgentId] ?? 'other'
): number {
  if (!authorFamily || authorFamily === 'human') return 0;

  // The family that wrote or last touched the code must not verify it.
  if (candidateFamily === authorFamily) return WEIGHTS.family;
  const upstreamByLoad = loadBearers.get(candidateAgentId);
  if (upstreamByLoad && upstreamByLoad === authorFamily) return WEIGHTS.family / 2;
  return 0;
}

export function authorFamilyFor(agentId: string | null | undefined): string | undefined {
  if (!agentId) return undefined;
  return FAMILY_OF[agentId];
}

export function priorPassRate(row: AgentScoreRow | undefined): number {
  if (!row || row.attempts < 5) return PRIOR_PASS_RATE;
  return row.passes / Math.max(1, row.attempts);
}

export interface RouteChoice { agentId: string; score: number; reasons: string[] }

export function scoreStage(
  stage: StageSpec,
  role: RoleKind,
  agents: RouterAgent[],
  scores: AgentScoreRow[],
  authors: { executedBy?: string } = {}
): RouteChoice[] {
  const results: RouteChoice[] = [];
  const authorFamily = agents.find((agent) => agent.status.id === authors.executedBy)?.status.family
    ?? authorFamilyFor(authors.executedBy);
  const independent = role === 'test' || role === 'review';
  for (const agent of agents) {
    if (!eligibility(agent.status, role).eligible) continue;
    const pass = priorPassRate(scores.find((row) => row.agent === agent.status.id && row.role === role));
    const familyPenalty = independent
      ? independentVerificationPenalty(agent.status.id, authorFamily, new Map(), agent.status.family)
      : 0;
    const reasons = [`pass-rate ${(pass * 100).toFixed(0)}%`];
    if (familyPenalty > 0) reasons.push('same family as author');
    if (agent.currentLoad > 0) reasons.push(`load ${agent.currentLoad.toFixed(2)}`);
    const score = WEIGHTS.pass * pass + (1 - agent.status.costClass) * WEIGHTS.cost +
      (1 - agent.status.latencyClass) * WEIGHTS.speed - WEIGHTS.load * agent.currentLoad - familyPenalty;
    results.push({ agentId: agent.status.id, score: Number(score.toFixed(4)), reasons });
  }
  results.sort((left, right) => right.score - left.score);
  const pinnedIndex = results.findIndex((result) => result.agentId === stage.agentId);
  if (pinnedIndex >= 0) {
    const [pinned] = results.splice(pinnedIndex, 1);
    pinned.reasons.push('eligible stage pin');
    results.unshift(pinned);
  }
  return results;
}

/** The manual fallback is for classic pipelines; team runs reject it in the engine. */
export function pickAgent(
  stage: StageSpec,
  role: RoleKind,
  agents: RouterAgent[],
  scores: AgentScoreRow[],
  authors: { executedBy?: string } = {}
): RouteChoice {
  return scoreStage(stage, role, agents, scores, authors)[0]
    ?? { agentId: 'manual', score: 0, reasons: ['no detected agent for this role — manual fallback'] };
}
