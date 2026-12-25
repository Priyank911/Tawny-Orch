import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterContext, AgentAdapter } from '../src/main/agents/base';
import { OrchestratorEngine } from '../src/main/orchestrator/engine';
import { contractMarkdown } from '../src/main/orchestrator/prompts';
import { CEO_STAGE_ID } from '../src/main/orchestrator/team';
import { git } from '../src/main/orchestrator/worktree';
import { agentResultsSchema, agentStatusSchema, type AgentStatus, type ArtifactBundle, type RunSnapshot } from '../src/shared/contracts';
import { task, team } from './support/team';

vi.setConfig({ testTimeout: 45_000, hookTimeout: 30_000 });

describe('office runs with real git', () => {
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
  const broken = (stderr: string): ArtifactBundle => ({ result: null, stdoutSummary: '', stderrTail: [stderr], exitCode: 1, timedOut: false });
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

  it('wakes only the people the CEO named and passes finished work on', async () => {
    act = (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max', { id: 'a', effort: 'normal' }), task('lulu', { id: 'b', dependsOn: ['a'] })] });
      writeFileSync(join(ctx.cwd, `${ctx.contract.office!.you}.txt`), 'hello\n');
      return answer({ summary: `Finished by ${ctx.contract.office!.you}` });
    };
    const run = await work();
    expect(run.status).toBe('done');
    expect(who()).toEqual(['tawny', 'max', 'lulu']);
    expect(calls.map((ctx) => ctx.contract.agentId)).toEqual(['claude-code', 'codex', 'opencode']);
    expect(calls.map((ctx) => ctx.contract.brain)).toEqual(['high', 'normal', 'light']);
    expect(run.stages.map((stage) => stage.filesChanged)).toEqual([undefined, ['max.txt'], ['lulu.txt']]);
    expect(run.stages[0].tokens).toEqual({ input: 100, output: 10 });
    const prompt = contractMarkdown(calls[2].contract);
    expect(prompt).toContain('Do the lulu part');
    expect(prompt).toContain('Finished by max');
    expect(prompt).not.toContain('Do the max part');
    expect(contractMarkdown(calls[0].contract)).toContain('- mia: mia, Frontend Dev');
  });

  it('lets the CEO answer a question alone', async () => {
    act = () => answer({ summary: 'It is a text app.', assignments: [] });
    const run = await work('What is this project?');
    expect(run.status).toBe('done');
    expect(who()).toEqual(['tawny']);
    expect(run.stages[0].summary).toBe('It is a text app.');
  });

  it('asks the CEO again when the plan is unusable', async () => {
    let attempt = 0;
    act = (ctx) => (isCeo(ctx) ? (attempt++ ? answer({ assignments: [task('max')] }) : answer()) : answer());
    const run = await work();
    expect(who()).toEqual(['tawny', 'tawny', 'max']);
    expect(contractMarkdown(calls[1].contract)).toContain('team_plan');
    expect(run.status).toBe('done');
    expect(run.stages[0].tokens).toEqual({ input: 200, output: 20 });
  });

  it('still gets the work done when the CEO model is broken', async () => {
    act = (ctx) => (isCeo(ctx) ? broken('Error: something exploded') : answer());
    const run = await work('Rewrite the README');
    expect(run.status).toBe('done');
    expect(run.stages.map((stage) => stage.status)).toEqual(['skipped', 'passed']);
    expect(run.stages[0].failureReason).toContain('something exploded');
    expect(run.stages[1].spec.assigneeId).toBe('lulu');
  });

  it('stops for a person when the CEO edits files instead of planning', async () => {
    act = (ctx) => { writeFileSync(join(ctx.cwd, 'app.txt'), 'sneaky\n'); return answer({ assignments: [task('max')] }); };
    const run = await work();
    expect(run.status).toBe('escalated');
    expect(who()).toEqual(['tawny']);
    expect(run.stages[0].gates.find((gate) => gate.gate === 'read_only')?.result).toBe('fail');
  });

  it('covers a worker whose CLI ran out of quota or is not installed', async () => {
    act = (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max')] });
      return ctx.contract.agentId === 'codex' ? broken('HTTP 429 Too Many Requests') : answer();
    };
    const limited = await work();
    expect(limited.status).toBe('done');
    expect(limited.stages[1].agentId).not.toBe('codex');
    expect(limited.stages[1].spec.assigneeId).toBe('max');
    statuses.find((status) => status.id === 'codex')!.detected = false;
    calls = [];
    const missing = await work();
    expect(missing.status).toBe('done');
    expect(calls.map((ctx) => ctx.contract.agentId)).not.toContain('codex');
  });

  it('covers a worker whose CLI is signed out, and lets a person bring it back', async () => {
    let signedIn = false;
    act = (ctx) => {
      if (isCeo(ctx)) return answer({ assignments: [task('max')] });
      return ctx.contract.agentId !== 'claude-code' && !signedIn ? broken('signed out') : answer();
    };
    const covered = await work();
    expect(covered.status).toBe('done');
    expect(covered.stages[1].agentId).toBe('claude-code');
    // Nobody left to cover: a person is asked, and their choice is tried again.
    statuses.find((status) => status.id === 'claude-code')!.roles = ['plan'];
    const stuck = await work();
    expect(stuck.status).toBe('escalated');
    expect(stuck.stages[1].failureReason).toContain('signed_out');
    signedIn = true;
    await engine.escalateStage({ runId: stuck.id, stageId: stuck.stages[1].spec.id, reassignAgentId: 'codex' });
    await vi.waitFor(async () => expect((await engine.loadRunById(stuck.id))!.status).toBe('done'), { timeout: 20_000, interval: 200 });
    expect((await engine.loadRunById(stuck.id))!.stages[1].agentId).toBe('codex');
  });
});
