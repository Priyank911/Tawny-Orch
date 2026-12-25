import { app, dialog, ipcMain } from 'electron';
import { realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { z } from 'zod';
import { openTargetSchema, preferencesSchema, type RunSnapshot } from '../shared/contracts';
import { teamSchema } from '../shared/team';
import { openAgentTerminal } from './agentTerminal';
import type { DaemonClient } from './daemon/client';
import { detectAgents } from './detect/agents';
import { getRecentLogs, logPipeline } from './logger';
import {
  forgetOffice, gitReady, listOffices, openOffice, pickOffice, prepareGit, readProjectConfig, requireOffice, saveTeam
} from './offices';
import { runDir } from './orchestrator/store';
import { readPreferences, savePreferences } from './preferences';
import type { Updates } from './updates';
import { mainWindow, openPath, toggleFullscreen } from './window';

const pathInput = z.object({ path: z.string().min(1).max(4096) });
const runInput = z.object({ runId: z.string().min(1).max(255) });
const nothing = z.unknown();

/** Every request is validated here, and every failure is logged once with its channel. */
function handle<T extends z.ZodType>(channel: string, schema: T, work: (input: z.infer<T>) => unknown): void {
  ipcMain.handle(channel, async (event, raw: unknown) => {
    if (event.sender !== mainWindow()?.webContents) throw new Error('Request refused.');
    const parsed = schema.safeParse(raw);
    try {
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid request.');
      return await work(parsed.data);
    } catch (error) {
      logPipeline({ event: 'ipc.failed', message: `${channel}: ${error instanceof Error ? error.message : String(error)}`, level: 'warn' });
      throw error;
    }
  });
}

export const isOpen = (run: RunSnapshot): boolean => ['pending', 'running', 'escalated'].includes(run.status);
const samePath = (left: string, right: string): boolean =>
  process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;

/** Older tasks still count for levels and badges, so they are listed without their texts. */
const DETAILED_TASKS = 40;
const slim = (run: RunSnapshot): RunSnapshot => ({
  ...run, goal: run.goal.slice(0, 120),
  stages: run.stages.map((stage) => ({ ...stage, spec: { ...stage.spec, brief: undefined }, summary: '', failureReason: '', gates: [], artifacts: [] }))
});

async function insideRun(runId: string, path: string): Promise<string> {
  let target: string;
  try { target = await realpath(path); }
  catch { throw new Error('This file does not exist yet. Try again when the worker has finished.'); }
  const inner = relative(await realpath(runDir(app.getPath('userData'), runId)), target);
  if (!inner || inner.startsWith('..') || isAbsolute(inner)) throw new Error('This file is outside the task folder.');
  return target;
}

export function registerIpc(engine: DaemonClient, updates: Updates, quit: () => void): void {
  const loadRun = async (runId: string): Promise<RunSnapshot> => {
    const run = await engine.loadRunById(runId);
    if (!run) throw new Error('This task no longer exists.');
    return run;
  };

  handle('app:info', nothing, () => ({ version: app.getVersion(), fullscreen: mainWindow()?.isFullScreen() ?? false }));
  handle('office:list', nothing, listOffices);
  handle('office:pick', nothing, () => pickOffice(mainWindow()));
  handle('office:open', pathInput, ({ path }) => openOffice(path));
  handle('office:prepare-git', pathInput, ({ path }) => prepareGit(path));
  handle('office:save-team', pathInput.extend({ team: teamSchema }), ({ path, team }) => saveTeam(path, team));
  handle('office:forget', pathInput, ({ path }) => forgetOffice(path));
  handle('agents:get', z.object({ force: z.boolean() }), ({ force }) => detectAgents(force));

  let starting = false;
  handle('task:start', pathInput.extend({ goal: z.string().trim().min(1, 'Write a task first.').max(8000, 'This task is too long. Keep it under 8000 characters.') }),
    async ({ path, goal }) => {
      if (updates.state().status === 'installing') throw new Error('An update is installing. The app reopens in a moment.');
      if (starting) throw new Error('The team is already picking up a task.');
      starting = true;
      try {
        const projectPath = await requireOffice(path);
        const { team } = await readProjectConfig(projectPath);
        if (!team) throw new Error('This office has no team yet. Build one first.');
        if (!gitReady(projectPath)) throw new Error('This folder needs Git before the team can work in it.');
        // Two tasks in one folder would blame each other for file changes.
        const open = (await engine.listRuns()).find((run) => isOpen(run) && samePath(run.projectPath, projectPath));
        if (open) throw new Error(open.status === 'escalated' ? 'The last task still needs your decision.' : 'The team is still working on the last task.');
        const run = await engine.createRun({ goal, projectPath, team, templateId: 'office' });
        await engine.startRun(run.id);
        return run;
      } finally { starting = false; }
    });
  handle('task:list', pathInput, async ({ path }) => {
    const projectPath = await requireOffice(path);
    return (await engine.listRuns()).filter((run) => run.team && samePath(run.projectPath, projectPath))
      .map((run, index) => (index < DETAILED_TASKS ? run : slim(run)));
  });
  handle('task:cancel', runInput, ({ runId }) => engine.cancelRun(runId));
  handle('task:decide', runInput.extend({
    stageId: z.string().min(1).max(80), action: z.enum(['retry', 'skip']), agentId: z.string().max(40).optional()
  }), async ({ runId, stageId, action, agentId }) => {
    if (action === 'skip') { await engine.escalateStage({ runId, stageId, skipStage: true }); return; }
    const stage = (await loadRun(runId)).stages.find((candidate) => candidate.spec.id === stageId);
    const agent = agentId ?? stage?.agentId ?? stage?.spec.agentId;
    if (!agent) throw new Error('Choose who should take this over.');
    await engine.escalateStage({ runId, stageId, reassignAgentId: agent });
  });
  handle('task:open', runInput.extend({ stageId: z.string().max(80).optional(), target: openTargetSchema }), async ({ runId, stageId, target }) => {
    const run = await loadRun(runId);
    if (target === 'folder') return openPath(await requireOffice(run.projectPath));
    if (target === 'report') return openPath(await insideRun(runId, join(runDir(app.getPath('userData'), runId), 'final-summary.md')));
    const name = target === 'contract' ? 'task_contract' : 'agent_session';
    const artifact = run.stages.find((stage) => stage.spec.id === stageId)?.artifacts.find((item) => item.name === name);
    if (!artifact) throw new Error('This worker has nothing to show yet.');
    return openPath(await insideRun(runId, artifact.path));
  });
  handle('task:session', runInput.extend({ stageId: z.string().min(1).max(80) }), async ({ runId, stageId }) => {
    const run = await loadRun(runId);
    const stage = run.stages.find((candidate) => candidate.spec.id === stageId);
    if (!stage || ['running', 'queued', 'routed', 'retrying', 'gated'].includes(stage.status)) throw new Error('Wait for this worker to finish first.');
    const sessionId = stage.artifacts.find((artifact) => artifact.name === 'agent_session_id')?.path;
    if (!sessionId || !stage.agentId) throw new Error('This worker did not leave a chat to continue. Open the log instead.');
    await openAgentTerminal(stage.agentId, sessionId, run.projectPath);
  });

  handle('preferences:get', nothing, readPreferences);
  handle('preferences:save', preferencesSchema, savePreferences);
  handle('updates:state', nothing, updates.state);
  handle('updates:check', nothing, updates.check);
  handle('updates:download', nothing, updates.download);
  handle('updates:install', nothing, updates.install);
  handle('updates:releases', nothing, updates.openReleases);
  handle('app:diagnostics', nothing, () => exportDiagnostics(updates));

  ipcMain.on('app:minimize', () => mainWindow()?.minimize());
  ipcMain.on('app:fullscreen', toggleFullscreen);
  ipcMain.on('app:quit', quit);
}

/** Counts and versions only: no paths, tasks, prompts or log text leave the app. */
async function exportDiagnostics(updates: Updates): Promise<boolean> {
  const options = {
    title: 'Save health report', defaultPath: `tawny-health-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON report', extensions: ['json'] }]
  };
  const window = mainWindow();
  const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return false;
  const counts: Record<string, number> = {};
  for (const entry of getRecentLogs()) {
    const key = `${entry.level}:${entry.event.split('.')[0] || 'other'}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const agents = (await detectAgents()).map(({ id, health, version }) => ({ id, health, version }));
  const { status, version } = updates.state();
  await writeFile(result.filePath, JSON.stringify({
    reportVersion: 2, generatedAt: new Date().toISOString(),
    app: { version: app.getVersion(), platform: process.platform, arch: process.arch },
    updates: { status, version }, agents, recentActivity: counts
  }, null, 2), 'utf8');
  return true;
}
