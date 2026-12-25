import { z } from 'zod';

// ---------------------------------------------------------------------------
// The office team. Shared by the engine (who can be given work) and the
// renderer (who walks around the office), so both always agree on the cast.
// ---------------------------------------------------------------------------

export const teamRoleSchema = z.enum([
  'ceo', 'senior', 'junior', 'frontend', 'backend', 'marketing', 'qa', 'research'
]);
export type TeamRole = z.infer<typeof teamRoleSchema>;

/** How much model a worker gets. Each adapter maps this to its own CLI flags. */
export const brainSchema = z.enum(['high', 'normal', 'light']);
export type Brain = z.infer<typeof brainSchema>;

/** Passed to a CLI as one argument, so never let it look like a flag or shell syntax. */
export const modelNameSchema = z.string().trim().max(80)
  .regex(/^(?:[A-Za-z0-9][A-Za-z0-9._:/-]*)?$/, 'Model names may use letters, digits and . _ : / -');

export const teamMemberSchema = z.object({
  id: z.string().min(1).max(32).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(1).max(12),
  role: teamRoleSchema,
  agentId: z.string().min(1).max(40),
  brain: brainSchema.default('normal'),
  model: modelNameSchema.default(''),
  look: z.number().int().min(0).max(999).default(0)
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const MIN_TEAM = 2;
export const MAX_TEAM = 8;

export const teamSchema = z.object({
  version: z.literal(1).default(1),
  members: z.array(teamMemberSchema).min(MIN_TEAM, 'A team needs a CEO and at least one worker.').max(MAX_TEAM)
}).superRefine((team, context) => {
  if (team.members.filter((member) => member.role === 'ceo').length !== 1) {
    context.addIssue({ code: 'custom', message: 'A team needs exactly one CEO.', path: ['members'] });
  }
  if (new Set(team.members.map((member) => member.id)).size !== team.members.length) {
    context.addIssue({ code: 'custom', message: 'Team member IDs must be unique.', path: ['members'] });
  }
});
export type Team = z.infer<typeof teamSchema>;

export const workKindSchema = z.enum(['research', 'build', 'test', 'review']);
export type WorkKind = z.infer<typeof workKindSchema>;

/** One line of the CEO's plan. */
export const assignmentSchema = z.object({
  id: z.coerce.string().default(''),
  assignee: z.string().min(1).max(60),
  title: z.string().trim().min(1).transform((text) => text.slice(0, 120)),
  brief: z.string().trim().min(1).transform((text) => text.slice(0, 5000)),
  kind: workKindSchema.catch('build'),
  dependsOn: z.array(z.coerce.string()).catch([]).default([]),
  effort: brainSchema.catch('normal').default('normal')
});
export type Assignment = z.infer<typeof assignmentSchema>;

export interface RoleProfile {
  title: string;
  /** Told to the CEO, so it knows who to pick. */
  skills: string;
  defaultName: string;
  brain: Brain;
  look: number;
}

export const ROLE_PROFILES: Record<TeamRole, RoleProfile> = {
  ceo: { title: 'CEO', skills: 'understands the request, splits it and assigns work', defaultName: 'Tawny', brain: 'high', look: 0 },
  senior: { title: 'Senior Dev', skills: 'architecture, hard bugs, risky or cross-cutting code', defaultName: 'Max', brain: 'high', look: 1 },
  junior: { title: 'Junior Dev', skills: 'small, well described code changes, renames, docs and chores', defaultName: 'Pip', brain: 'light', look: 2 },
  frontend: { title: 'Frontend Dev', skills: 'user interface, styling, layout, accessibility', defaultName: 'Mia', brain: 'normal', look: 3 },
  backend: { title: 'Backend Dev', skills: 'APIs, databases, servers, integrations and scripts', defaultName: 'Omar', brain: 'normal', look: 4 },
  marketing: { title: 'Marketing', skills: 'product copy, README, landing text, release notes, naming', defaultName: 'Lulu', brain: 'light', look: 5 },
  qa: { title: 'QA Tester', skills: 'tests, reviews and finding what breaks', defaultName: 'Finn', brain: 'normal', look: 6 },
  research: { title: 'Researcher', skills: 'reading the codebase, comparing options, fact finding', defaultName: 'Nora', brain: 'light', look: 7 }
};

export const STARTER_ROLES: TeamRole[] = ['ceo', 'senior', 'junior', 'frontend', 'marketing'];

const BRAIN_ORDER: Record<Brain, number> = { light: 0, normal: 1, high: 2 };

/** The CEO may ask for less brain than a worker has, never more. */
export function cappedBrain(wanted: Brain, limit: Brain): Brain {
  return BRAIN_ORDER[wanted] <= BRAIN_ORDER[limit] ? wanted : limit;
}

export function ceoOf(team: Team): TeamMember {
  return team.members.find((member) => member.role === 'ceo') ?? team.members[0];
}

export function workersOf(team: Team): TeamMember[] {
  return team.members.filter((member) => member.role !== 'ceo');
}
