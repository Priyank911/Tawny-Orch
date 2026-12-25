import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterContext, AgentAdapter } from '../src/main/agents/base';
import { OrchestratorEngine } from '../src/main/orchestrator/engine';
import { CEO_STAGE_ID } from '../src/main/orchestrator/team';
import { git } from '../src/main/orchestrator/worktree';
import { agentResultsSchema, agentStatusSchema, type AgentStatus, type ArtifactBundle, type RunSnapshot } from '../src/shared/contracts';
import { task, team } from './support/team';

vi.setConfig({ testTimeout: 45_000, hookTimeout: 30_000 });

describe('office runs when something goes wrong', () => {
  let root: string;
  let project: string;
  let engine: OrchestratorEngine;
  let calls: AdapterContext[];
  let statuses: AgentStatus[];
  let updates: RunSnapshot[];
  let act: (ctx: AdapterContext) => ArtifactBundle | Promise<ArtifactBundle>;

  const answer = (over: Record<string, unknown> = {}): ArtifactBundle => ({
    result: agentResultsSchema.parse({ status: 'completed', summary: 'Done.', ...over }),
    stdoutSummary: 'Done.', stderrTail: [], exitCode: 0, timedOut: false, tokens: { input: 100, output: 10 }
  });
  const isCeo = (ctx: AdapterContext) => ctx.contract.stageId === CEO_STAGE_ID;
  const who = () => calls.map((ctx) => ctx.contract.office?.you);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tawny team '));
    project = join(root, 'repo');
    mkdirSync(project);
    git(project, ['init', '-b', 'main']);
    for (const [key, value] of [['user.email', 'team@example.test'], ['user.name', 'Team'], ['core.autocrlf', 'false']]) git(project, ['config', key, value]);
    writeFileSync(join(project, 'app.txt'), 'start\n');
    git(project, ['add', '.']);
    git(project, ['commit', '-m', 'Start']);
    calls = []; updates = [];
    statuses = [['claude-code', 'anthropic'], ['codex', 'openai'], ['opencode', 'other']].map(([id, family]) => agentStatusSchema.parse({
      id, label: id, family, tier: 'A', detected: true, roles: ['research', 'plan', 'execute', 'test', 'review'] }));
    statuses.push(agentStatusSchema.parse({ id: 'manual', label: 'Manual', family: 'human', tier: 'C', detected: true, roles: ['research', 'plan', 'execute', 'test', 'review'] }));
    const adapter: AgentAdapter = {
      id: 'fake', name: 'Fake', tier: 'A',
      async start(ctx) { calls.push(ctx); return { key: ctx.contract.stageId, ctx, extras: {} }; },
      async collect(handle) {
        const bundle = await act(handle.ctx);
        if (bundle.result && bundle.exitCode === 0) writeFileSync(handle.ctx.contract.strictOutput!.path, JSON.stringify(bundle.result));
        return bundle;
      },
      async cancel() {}
    };
    engine = new OrchestratorEngine({ userDataDir: root, onRunUpdate: (run) => updates.push(structuredClone(run)), agentsFor: () => statuses, adapterFor: () => adapter });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  async function work(goal = 'Improve the app'): Promise<RunSnapshot> {
    const run = await engine.createRun({ goal, projectPath: project, team });
    await engine.startRun(run.id);
    return (await engine.loadRunById(run.id))!;
  }

  it('never replaces a team member with manual work when nothing is installed', async () => {
    act = () => answer();
    for (const status of statuses) if (status.id !== 'manual') status.detected = false;
    const run = await engine.createRun({ goal: 'Anything', projectPath: project, team });
    await expect(engine.startRun(run.id)).rejects.toThrow(/No ready agent/);
    expect(calls).toHaveLength(0);
    expect((await engine.loadRunById(run.id))?.status).toBe('escalated');
  });

  it('lets two readers work at the same time without losing either result', async () => {
    let inside = 0; let most = 0;
    act = async (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max', { kind: 'research' }), task('mia', { kind: 'review' })] });
      most = Math.max(most, ++inside);
      await new Promise((done) => setTimeout(done, 400));
      inside -= 1;
      return answer({ summary: `Notes from ${ctx.contract.office!.you}` });
    };
    const run = await work();
    expect(most).toBe(2);
    expect(run.status).toBe('done');
    expect(run.stages.map((stage) => stage.summary)).toEqual(['Done.', 'Notes from max', 'Notes from mia']);
  });

  it('keeps the other reader\'s result when one fails, and a retry finishes the job', async () => {
    let healthy = false;
    act = async (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max', { kind: 'research' }), task('mia', { kind: 'review' })] });
      return ctx.contract.office!.you === 'max' && !healthy ? answer({ status: 'failed' }) : answer();
    };
    const run = await work();
    expect(run.status).toBe('escalated');
    expect(run.stages.map((stage) => stage.status)).toEqual(['passed', 'escalated', 'passed']);
    healthy = true;
    await engine.escalateStage({ runId: run.id, stageId: 'task-1', reassignAgentId: 'codex' });
    await vi.waitFor(async () => expect((await engine.loadRunById(run.id))?.status).toBe('done'), 20_000);
  });

  it('ignores files that were already dirty, but not what the worker itself broke', async () => {
    writeFileSync(join(project, '.env'), 'LOCAL=1\n');
    mkdirSync(join(project, 'node_modules'));
    writeFileSync(join(project, 'node_modules', 'big.js'), 'x');
    act = (ctx) => { if (isCeo(ctx)) return answer({ assignments: [task('max')] }); writeFileSync(join(ctx.cwd, 'app.txt'), 'new\n'); return answer(); };
    const fine = await work();
    expect(fine.status).toBe('done');
    expect(fine.stages[1].filesChanged).toEqual(['app.txt']);
    act = (ctx) => { if (isCeo(ctx)) return answer({ assignments: [task('max')] }); writeFileSync(join(ctx.cwd, '.env'), 'LOCAL=2\n'); return answer(); };
    const bad = await work();
    expect(bad.status).toBe('escalated');
    expect(bad.stages[1].attempt).toBe(2);
    expect(bad.stages[1].gates.find((gate) => gate.gate === 'scope')?.result).toBe('fail');
  });

  it('cancels the whole team at once and never starts the next worker', async () => {
    let release!: () => void;
    const held = new Promise<void>((done) => { release = done; });
    act = async (ctx) => { if (isCeo(ctx)) return answer({ assignments: [task('max'), task('mia')] }); await held; return answer(); };
    const run = await engine.createRun({ goal: 'Long job', projectPath: project, team });
    const driving = engine.startRun(run.id);
    await vi.waitFor(() => expect(who()).toEqual(['tawny', 'max']), 20_000);
    const cancelling = engine.cancelRun(run.id);
    release();
    await cancelling;
    await driving;
    const after = (await engine.loadRunById(run.id))!;
    expect(after.status).toBe('cancelled');
    expect(after.stages.map((stage) => stage.status)).toEqual(['passed', 'cancelled', 'cancelled']);
    expect(who()).toEqual(['tawny', 'max']);
  });

  it('accepts a requested file from an earlier try, and needs none when the CEO answers alone', async () => {
    let attempt = 0;
    act = (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max')] });
      if (attempt++) return answer();
      writeFileSync(join(ctx.cwd, 'plan.md'), '# Plan\n');
      return answer({ status: 'failed' });
    };
    const retried = await work('Create `plan.md` for the app');
    expect(retried.requestedOutputs).toEqual(['plan.md']);
    expect(retried.status).toBe('done');
    act = () => answer({ assignments: [] });
    expect((await work('Create `notes.md` or tell me why not')).status).toBe('done');
  });

  it('writes a report with the measured tokens', async () => {
    act = (ctx) => (isCeo(ctx) ? answer({ assignments: [task('max')] }) : answer());
    const run = await work();
    const report = join(root, 'orchestrator', 'runs', run.id, 'final-summary.md');
    expect(existsSync(report)).toBe(true);
    expect(readFileSync(report, 'utf8')).toContain('Tokens reported by the CLIs: 200 in, 20 out');
  });
});
