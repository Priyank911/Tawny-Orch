import { describe, expect, it } from 'vitest';
import type { AgentStatus, RunSnapshot, StageRuntime, StageStatus } from '../src/shared/contracts';
import { agentCatalog } from '../src/main/detect/registry';
import { teamRoleSchema, teamSchema, type Team, type TeamRole } from '../src/shared/team';
import { badgesOf, favouriteTool, headline, hire, memberProgress, ordersFor, progressOf, starterTeam } from '../src/renderer/game/story';
import { DESKS, findPath, isWalkable, placeTeam, SEATS } from '../src/renderer/world/map';
import { World, type Order } from '../src/renderer/world/world';

const member = (id: string, role: TeamRole) => ({ id, name: id, role, agentId: 'codex', brain: 'normal' as const, model: '', look: 0 });
const team: Team = teamSchema.parse({ members: [member('boss', 'ceo'), member('max', 'senior'), member('mia', 'frontend'), member('lulu', 'marketing')] });
const stage = (id: string, status: StageStatus, assigneeId?: string, over: Partial<StageRuntime> = {}): StageRuntime => ({
  spec: { id, title: id, role: assigneeId ? 'execute' : 'plan', agentId: null, acceptanceCommands: [], allowedFiles: [], forbiddenFiles: [], retries: 0, assigneeId },
  status, agentId: 'codex', attempt: 1, summary: '', failureReason: '', gates: [], artifacts: [], ...over
});
const run = (status: RunSnapshot['status'], stages: StageRuntime[], over: Partial<RunSnapshot> = {}): RunSnapshot => ({
  id: 'run', goal: 'g', projectPath: 'p', projectName: '', templateId: 'office', branchPrefix: '', requestedOutputs: [], publishedOutputs: [], publicationIssues: [],
  status, createdAt: '2026-12-23T12:00:00.000Z', updatedAt: '2026-12-23T12:00:00', team, stages, ...over
});
const calm = { party: false, listening: false, sleepy: false };
const see = (orders: Map<string, Order>) => Object.fromEntries([...orders].map(([id, order]) => [id, `${order.spot}:${order.mood}`]));

describe('office map', () => {
  it('lets everyone walk from every seat to every desk without crossing walls or furniture', () => {
    for (const seat of SEATS) for (const desk of DESKS) {
      const path = findPath(seat, desk);
      expect(path[0]).toMatchObject({ x: seat.x, y: seat.y });
      expect(path.at(-1)).toMatchObject({ x: desk.x, y: desk.y });
      path.slice(1, -1).forEach((tile, index) => {
        expect(isWalkable(tile.x, tile.y)).toBe(true);
        const before = path[index];
        expect(Math.abs(tile.x - before.x) + Math.abs(tile.y - before.y)).toBe(1);
      });
    }
  });

  it('gives eight people with the same job eight different desks and seats', () => {
    for (const role of teamRoleSchema.options.filter((candidate) => candidate !== 'ceo')) {
      const places = [...placeTeam([member('boss', 'ceo'), ...Array.from({ length: 7 }, (_, index) => member(`w${index}`, role))]).values()];
      expect(new Set(places.map((place) => place.desk.id)).size).toBe(8);
      expect(new Set(places.map((place) => place.seat.id)).size).toBe(8);
    }
  });
});

describe('walking', () => {
  const desk = new Map<string, Order>([['max', { spot: 'desk', mood: 'work' }]]);
  it('walks smoothly to the desk, sits down there, and never jumps', () => {
    const world = new World();
    world.setTeam(team, new Map());
    world.setTeam(team, desk);
    const max = world.actors.find((actor) => actor.member.id === 'max')!;
    let steps = 0;
    while (world.busy && steps < 2000) {
      const before = { x: max.x, y: max.y };
      world.update(1 / 60); steps += 1;
      expect(Math.hypot(max.x - before.x, max.y - before.y)).toBeLessThan(2);
    }
    expect(steps).toBeGreaterThan(60);
    expect(max).toMatchObject({ seated: true, facing: 'up', route: [] });
    expect(world.pose(max).pose).toBe('type');
    for (const other of world.actors) if (other !== max) expect(other.walked).toBe(0);
  });

  it('turns around halfway when the plan changes, and does not leap after a pause', () => {
    const world = new World();
    world.setTeam(team, new Map());
    world.setTeam(team, desk);
    for (let index = 0; index < 90; index += 1) world.update(1 / 60);
    const max = world.actors.find((actor) => actor.member.id === 'max')!;
    const halfway = { x: max.x, y: max.y };
    world.setTeam(team, new Map());
    world.update(3600);
    expect(Math.hypot(max.x - halfway.x, max.y - halfway.y)).toBeLessThan(10);
    for (let index = 0; index < 2000 && world.busy; index += 1) world.update(1 / 60);
    expect(max.seated).toBe(true);
    expect(world.pose(max).pose).toBe('sit');
  });

  it('skips walking and confetti for people who prefer less motion', () => {
    const world = new World(true);
    world.setTeam(team, new Map());
    world.setTeam(team, desk);
    world.celebrate();
    expect(world.busy).toBe(false);
    expect(world.actors[1].order.spot).toBe('desk');
  });
});

describe('what people do', () => {
  it('waits in the hall, then lets the CEO think while the others listen', () => {
    expect(see(ordersFor(team, undefined, calm))).toEqual({ boss: 'seat:idle', max: 'seat:idle', mia: 'seat:idle', lulu: 'seat:idle' });
    expect(see(ordersFor(team, run('running', [stage('plan', 'running')]), calm))).toEqual({ boss: 'desk:think', max: 'seat:listen', mia: 'seat:listen', lulu: 'seat:listen' });
  });

  it('wakes only people with work and puts everyone else to sleep', () => {
    const working = run('running', [stage('plan', 'passed'), stage('a', 'running', 'max'), stage('b', 'queued', 'mia')]);
    expect(see(ordersFor(team, working, calm))).toEqual({ boss: 'desk:rest', max: 'desk:work', mia: 'desk:wait', lulu: 'seat:asleep' });
    expect(headline(team, working)).toBe('max working · 0 of 2 done');
  });

  it('shows trouble first, and sends finished people back to bed', () => {
    const stuck = run('escalated', [stage('plan', 'passed'), stage('a', 'passed', 'max'), stage('b', 'escalated', 'mia'), stage('c', 'queued', 'mia')]);
    expect(see(ordersFor(team, stuck, calm))).toMatchObject({ max: 'seat:asleep', mia: 'desk:stuck' });
    expect(headline(team, stuck)).toBe('The team needs you');
  });

  it('counts levels and badges from finished work only', () => {
    const done = run('done', [stage('plan', 'passed'), stage('a', 'passed', 'max', { filesChanged: ['x', 'y'], attempt: 2, tokens: { input: 10, output: 5 } }), stage('b', 'skipped', 'mia')]);
    expect(memberProgress('max', [done])).toMatchObject({ done: 1, tokens: 15, xp: 29, level: 2 });
    expect(memberProgress('mia', [done])).toMatchObject({ done: 0, xp: 0, level: 1 });
    expect(badgesOf([done]).filter((badge) => badge.earned).map((badge) => badge.id)).toEqual(['first', 'grit']);
    expect(badgesOf([run('cancelled', [stage('plan', 'passed')])]).some((badge) => badge.earned)).toBe(false);
    for (let xp = 0; xp < 5000; xp += 7) { const { into, next } = progressOf(xp); expect(into).toBeGreaterThanOrEqual(0); expect(into).toBeLessThan(next); }
  });
});

describe('hiring', () => {
  const agents = (...ready: string[]): AgentStatus[] => agentCatalog.map((entry) => ({ ...entry, detected: ready.includes(entry.id), version: '', health: 'ready' }) as unknown as AgentStatus);
  it('builds a valid team from whatever is installed, even nothing', () => {
    for (const installed of [agents(), agents('codex'), agents('gemini-cli'), agents('claude-code', 'codex', 'opencode')]) {
      expect(teamSchema.safeParse(starterTeam(installed)).success).toBe(true);
    }
  });
  it('gives different jobs different tools and never a CEO that cannot plan', () => {
    const three = starterTeam(agents('claude-code', 'codex', 'opencode'));
    expect(new Set(three.members.map((person) => person.agentId)).size).toBe(3);
    expect(favouriteTool('ceo', agents('gemini-cli', 'codex'))).toBe('codex');
    expect(favouriteTool('junior', agents('manual', 'codex'))).toBe('codex');
  });
  it('keeps names and IDs unique for a full team of one job', () => {
    const crew = Array.from({ length: 7 }).reduce<Team['members']>((list) => [...list, hire('junior', agents('codex'), list)], [hire('ceo', agents('codex'), [])]);
    expect(teamSchema.safeParse({ members: crew }).success).toBe(true);
    expect(new Set(crew.map((person) => person.name)).size).toBe(8);
  });
});
