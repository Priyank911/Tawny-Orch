import { teamSchema, type Team, type TeamRole } from '../../src/shared/team';

const member = (id: string, role: TeamRole, agentId: string, brain: 'high' | 'normal' | 'light' = 'normal') =>
  ({ id, name: id, role, agentId, brain, model: '', look: 0 });
export const team: Team = teamSchema.parse({ members: [
  member('tawny', 'ceo', 'claude-code', 'high'), member('max', 'senior', 'codex', 'high'), member('pip', 'junior', 'opencode', 'light'),
  member('mia', 'frontend', 'claude-code'), member('lulu', 'marketing', 'opencode', 'light')
] });
export const task = (assignee: string, over: Record<string, unknown> = {}) =>
  ({ id: assignee, assignee, title: `Work for ${assignee}`, brief: `Do the ${assignee} part`, kind: 'build', dependsOn: [], effort: 'normal', ...over });
