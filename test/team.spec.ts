import { describe, expect, it } from 'vitest';
import { parseTokenUsage, refusalFrom } from '../src/main/agents/childRunner';
import { modelArgs } from '../src/main/agents/headless';
import { describeActivity } from '../src/main/activity';
import { bestWorker, nextBatch, protectedPaths, readAssignments, stageRoleFor, stagesFromAssignments } from '../src/main/orchestrator/team';
import type { StageRuntime } from '../src/shared/contracts';
import { teamSchema } from '../src/shared/team';
import { task, team } from './support/team';

describe('delegation rules', () => {
  it('keeps usable assignments and tells "no plan" from "nobody needed"', () => {
    expect(readAssignments([])).toEqual([]);
    expect(readAssignments(undefined)).toBeUndefined();
    expect(readAssignments([{ nonsense: true }])).toBeUndefined();
    expect(readAssignments([{ nonsense: true }, task('max')])).toHaveLength(1);
    expect(readAssignments(Array.from({ length: 20 }, () => task('max')))).toHaveLength(6);
  });

  it('matches people by id, name or role, caps effort, and only waits for earlier tasks', () => {
    const stages = stagesFromAssignments(readAssignments([
      task('MAX', { id: 'api', effort: 'high' }), task('junior', { id: 'docs', effort: 'high', dependsOn: ['api', 'later', 'docs'] }),
      task('somebody else', { title: 'Restyle the landing page css', brief: 'colors', dependsOn: ['1'] })
    ])!, team, 'goal', () => undefined);
    expect(stages.map((stage) => stage.assigneeId)).toEqual(['max', 'pip', 'mia']);
    expect(stages.map((stage) => stage.brain)).toEqual(['high', 'light', 'normal']);
    expect(stages.map((stage) => stage.dependsOn)).toEqual([[], ['task-1'], ['task-1']]);
  });

  it('gives a worker only the kind of job its CLI can do', () => {
    expect(stageRoleFor('test', ['plan', 'execute', 'review', 'research'])).toBe('review');
    expect(stageRoleFor('test', ['execute', 'test'])).toBe('test');
    expect(stageRoleFor('build', ['execute'])).toBe('execute');
  });

  it('protects secrets always and deployment files unless asked', () => {
    expect(protectedPaths('Fix the login button')).toEqual(['.env*', '**/.env*', '.github/**', 'infra/**']);
    expect(protectedPaths('Add a GitHub Actions workflow')).not.toContain('.github/**');
    expect(protectedPaths('Add a GitHub Actions workflow')).toContain('.env*');
  });

  it('can pick a worker without any model', () => {
    expect(bestWorker(team, 'Rewrite the README').id).toBe('lulu');
    expect(bestWorker(team, 'Make the button blue').id).toBe('mia');
    expect(bestWorker(team, 'Speed up the parser').id).toBe('max');
  });

  it('runs readers together, writers alone, and respects dependencies', () => {
    const stage = (id: string, role: 'execute' | 'research', dependsOn: string[], status = 'queued'): StageRuntime => ({
      spec: { id, title: id, role, agentId: null, acceptanceCommands: [], allowedFiles: [], forbiddenFiles: [], retries: 0, dependsOn },
      status: status as StageRuntime['status'], agentId: null, attempt: 1, summary: '', failureReason: '', gates: [], artifacts: []
    });
    expect(nextBatch([stage('a', 'execute', []), stage('b', 'execute', [])])).toEqual([0]);
    expect(nextBatch([stage('a', 'research', []), stage('b', 'research', []), stage('c', 'execute', [])])).toEqual([0, 1]);
    expect(nextBatch([stage('a', 'execute', [], 'passed'), stage('b', 'research', ['c']), stage('c', 'execute', ['a'])])).toEqual([2]);
    expect(nextBatch([stage('a', 'execute', [], 'passed')])).toEqual([]);
  });
});

describe('model flags and usage', () => {
  const contract = (over: object) => ({ brain: undefined, model: undefined, ...over }) as Parameters<typeof modelArgs>[0];
  it('prefers an exact model, then the brain level, then the CLI default', () => {
    const levels = { high: ['--model', 'opus'] };
    expect(modelArgs(contract({ model: 'my/model', brain: 'high' }), '--model', levels)).toEqual(['--model', 'my/model']);
    expect(modelArgs(contract({ brain: 'high' }), '--model', levels)).toEqual(['--model', 'opus']);
    expect(modelArgs(contract({ brain: 'light' }), '--model', levels)).toEqual([]);
    expect(modelArgs(contract({}), '--model', levels)).toEqual([]);
  });

  it('refuses model names that could be read as a flag or shell syntax', () => {
    for (const model of ['--dangerous', 'a b', 'x&calc', '%PATH%', '"q"']) {
      expect(teamSchema.safeParse({ members: team.members.map((item, index) => index ? item : { ...item, model }) }).success).toBe(false);
    }
  });

  it('adds up usage from each CLI and says nothing when none was reported', () => {
    expect(parseTokenUsage('{"type":"result","usage":{"input_tokens":10,"cache_read_input_tokens":5,"output_tokens":3}}')).toEqual({ input: 15, output: 3 });
    expect(parseTokenUsage('{"type":"turn.completed","usage":{"input_tokens":7,"cached_input_tokens":4,"output_tokens":2}}\n{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}')).toEqual({ input: 8, output: 3 });
    expect(parseTokenUsage('{"type":"step_finish","part":{"tokens":{"input":4,"output":2,"reasoning":1,"cache":{"read":6,"write":0}}}}')).toEqual({ input: 10, output: 3 });
    expect(parseTokenUsage('plain text')).toBeUndefined();
  });

  it('reads limits and missing sign-ins only from the CLI\'s own error events', () => {
    expect(refusalFrom('{"type":"result","is_error":true,"result":"You\'ve hit your session limit · resets 3pm"}')).toBe('quota exhausted');
    expect(refusalFrom('{"type":"result","is_error":true,"api_error_status":429,"result":"x"}')).toBe('quota exhausted');
    expect(refusalFrom('{"type":"result","is_error":true,"result":"Invalid API key · Please run /login"}')).toBe('signed out');
    expect(refusalFrom('{"type":"error","error":{"name":"APIError","data":{"message":"Unauthorized: token authentication failed","statusCode":401}}}')).toBe('signed out');
    expect(refusalFrom('{"type":"turn.failed","error":{"message":"unexpected status 401 Unauthorized: Missing bearer"}}')).toBe('signed out');
    expect(refusalFrom('{"type":"result","is_error":false,"result":"You\'ve hit your session limit"}')).toBeUndefined();
    expect(refusalFrom('{"type":"assistant","text":"401 Unauthorized"}')).toBeUndefined();
    expect(refusalFrom('{"type":"error","error":{"message":"The login test failed: 401 Unauthorized"}}')).toBeUndefined();
  });

  it('turns cut-off CLI output into a readable activity', () => {
    const entry = (message: string) => ({ timestamp: '', level: 'info' as const, event: 'agent.session.output', runId: 'r', message, data: { stageId: 's', stream: 'stdout' } });
    expect(describeActivity(entry('…"type":"tool_use","name":"Edit","input":{"file_path":"D:\\\\app\\\\src\\\\main.ts","old'))).toMatchObject({ kind: 'writing', detail: 'main.ts' });
    expect(describeActivity(entry('{"type":"tool_use","name":"Grep"'))).toMatchObject({ kind: 'searching' });
    expect(describeActivity(entry('hello'))).toBeUndefined();
  });
});
