import type { AgentStatus, RoleKind } from '../../shared/contracts';

export interface Eligibility {
  eligible: boolean;
  reason: string;
}

/** Hard dispatch checks. Usage and billing belong to each CLI's own account. */
export function eligibility(agent: AgentStatus, role: RoleKind): Eligibility {
  const reject = (reason: string): Eligibility => ({ eligible: false, reason });
  if (!agent.detected || agent.health !== 'ready') return reject('agent not installed or healthy');
  if (!agent.roles.includes(role)) return reject('role not supported');
  if (agent.authenticated === false) return reject('authentication unavailable');
  if (agent.remainingRequests === 0) return reject('quota exhausted');
  return { eligible: true, reason: 'ready' };
}
