import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TawnyBridge } from '../src/shared/contracts';
import type { Team } from '../src/shared/team';

// Exercise the actual Electron build artifact, not an independently reimplemented bridge.
// Run `pnpm build` before this suite (also required by the real utility-process smoke test).
const preloadPath = resolve('out/preload/preload.js');
let preload: string;
beforeAll(async () => {
  try { preload = await readFile(preloadPath, 'utf8'); }
  catch (error) { throw new Error('Built preload missing; run pnpm build before the desktop bridge tests.', { cause: error }); }
});

type Handler = (event: unknown, payload: unknown) => void;
let api: TawnyBridge;
let ipc: Record<'invoke' | 'send' | 'on' | 'removeListener', ReturnType<typeof vi.fn>>;
let expose: ReturnType<typeof vi.fn>;
let handlers: Map<string, Set<Handler>>;

beforeEach(() => {
  handlers = new Map();
  ipc = {
    invoke: vi.fn(), send: vi.fn(),
    on: vi.fn((channel: string, handler: Handler) => {
      const group = handlers.get(channel) ?? new Set<Handler>();
      group.add(handler); handlers.set(channel, group);
    }),
    removeListener: vi.fn((channel: string, handler: Handler) => { handlers.get(channel)?.delete(handler); })
  };
  expose = vi.fn((name: string, value: TawnyBridge) => { expect(name).toBe('tawny'); api = value; });
  // Match a sandboxed preload's restricted require: importing any other module fails this test.
  runInNewContext(preload, {
    require: (name: string) => {
      if (name !== 'electron') throw new Error(`Unexpected sandbox preload dependency: ${name}`);
      return { contextBridge: { exposeInMainWorld: expose }, ipcRenderer: ipc };
    },
    exports: {}, console
  }, { filename: preloadPath, timeout: 1_000 });
});

const path = 'D:\\Projects\\项目 café';
const team = { version: 1, members: [] } as unknown as Team;

describe('built desktop preload contract', () => {
  it('exposes one named bridge without leaking Electron or Node APIs', () => {
    expect(expose).toHaveBeenCalledOnce();
    for (const name of ['ipcRenderer', 'require', 'process', 'send', 'invoke']) expect(api).not.toHaveProperty(name);
    expect(Object.values(api).every((value) => typeof value === 'function')).toBe(true);
  });

  it.each<[string, () => Promise<unknown>, unknown[]]>([
    ['openOffice', () => api.openOffice(path), ['office:open', { path }]],
    ['prepareGit', () => api.prepareGit(path), ['office:prepare-git', { path }]],
    ['saveTeam', () => api.saveTeam(path, team), ['office:save-team', { path, team }]],
    ['getAgents', () => api.getAgents(), ['agents:get', { force: false }]],
    ['getAgents(force)', () => api.getAgents(true), ['agents:get', { force: true }]],
    ['startTask', () => api.startTask(path, 'Plan'), ['task:start', { path, goal: 'Plan' }]],
    ['cancelTask', () => api.cancelTask('run-1'), ['task:cancel', { runId: 'run-1' }]],
    ['decide', () => api.decide({ runId: 'run-1', stageId: 'task-1', action: 'retry', agentId: 'codex' }),
      ['task:decide', { runId: 'run-1', stageId: 'task-1', action: 'retry', agentId: 'codex' }]]
  ])('sends %s to main with named fields', async (_name, call, expected) => {
    ipc.invoke.mockResolvedValueOnce('answer');
    await expect(call()).resolves.toBe('answer');
    expect(ipc.invoke).toHaveBeenCalledExactlyOnceWith(...expected);
  });

  it('passes failures on instead of reporting success', async () => {
    const error = new Error('Engine is stopping');
    ipc.invoke.mockRejectedValueOnce(error);
    await expect(api.startTask(path, 'Plan')).rejects.toBe(error);
  });

  it.each([
    ['onRun', 'run:update'], ['onEvent', 'orch:event'], ['onActivity', 'run:activity'],
    ['onUpdateState', 'updates:changed'], ['onFullscreen', 'app:fullscreen-changed'], ['onEngine', 'engine:state']
  ] as const)('forwards %s without the Electron event and unsubscribes exactly its handler', (method, channel) => {
    const listener = vi.fn(); const other = vi.fn(); const payload = { some: 'payload' };
    const subscribe = api[method] as (next: (value: unknown) => void) => () => void;
    const unsubscribe = subscribe(listener); const unsubscribeOther = subscribe(other);
    const emit = () => { for (const handler of handlers.get(channel) ?? []) handler({ sender: 'privileged' }, payload); };
    emit();
    expect(listener).toHaveBeenCalledExactlyOnceWith(payload);
    unsubscribe(); unsubscribe(); emit();
    expect(listener).toHaveBeenCalledOnce(); expect(other).toHaveBeenCalledTimes(2);
    unsubscribeOther(); expect(handlers.get(channel)?.size).toBe(0);
  });
});
