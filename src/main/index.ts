import { app, dialog, Notification } from 'electron';
import { rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunSnapshot } from '../shared/contracts';
import { describeActivity } from './activity';
import { createDaemonClient } from './daemon/client';
import { isOpen, registerIpc } from './ipc';
import { logPipeline, logsFileName, setLogSink } from './logger';
import { readPreferences, savePreferences } from './preferences';
import { createUpdates } from './updates';
import { allowQuit, createTray, createWindow, mainWindow, send, showWindow } from './window';

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const RESTART_DELAYS_MS = [500, 2_000, 5_000];

let stopped = false;
let restarting: Promise<void> | undefined;
const lastStatus = new Map<string, RunSnapshot['status']>();

const engine = createDaemonClient({
  userDataDir: app.getPath('userData'),
  onRunUpdate: (run) => { send('run:update', run); announce(run); },
  onEvent: (event) => send('orch:event', event),
  onLog: ({ timestamp: _timestamp, ...entry }) => {
    const activity = describeActivity({ timestamp: _timestamp, ...entry });
    if (activity) send('run:activity', activity);
    logPipeline(entry);
  },
  onError: (error) => logPipeline({ event: 'daemon.error', message: error.message, level: 'error' }),
  onDisconnect: () => { restarting ??= restartEngine().finally(() => { restarting = undefined; }); }
});

/** Interrupted work is kept by the engine and comes back as "needs you", so nothing is lost or repeated. */
async function restartEngine(): Promise<void> {
  send('engine:state', { ready: false, message: 'The work engine stopped. Starting it again.' });
  for (const delay of RESTART_DELAYS_MS) {
    if (stopped) return;
    await new Promise((done) => setTimeout(done, delay));
    try {
      await engine.stop().catch(() => undefined);
      await engine.start();
      send('engine:state', { ready: true, message: 'The work engine is back.' });
      for (const run of (await engine.listRuns()).filter(isOpen)) send('run:update', run);
      return;
    } catch (error) {
      logPipeline({ event: 'daemon.restart_failed', message: String(error), level: 'error' });
    }
  }
  send('engine:state', { ready: false, message: 'The work engine did not come back. Close Tawny Orch and open it again.' });
}

/** Tell a person who is looking elsewhere that the team is done or stuck. */
function announce(run: RunSnapshot): void {
  const before = lastStatus.get(run.id);
  lastStatus.set(run.id, run.status);
  if (!before || before === run.status || mainWindow()?.isFocused() || !Notification.isSupported()) return;
  const title = run.status === 'done' ? 'Task finished' : run.status === 'escalated' ? 'The team needs you' : undefined;
  if (!title) return;
  const notification = new Notification({ title, body: run.goal.slice(0, 120) });
  notification.on('click', showWindow);
  notification.show();
}

const updates = createUpdates({
  publish: (state) => send('updates:changed', state),
  isVisible: () => mainWindow()?.isVisible() ?? false,
  show: showWindow,
  busyWith: async () => (await engine.listRuns()).find((run) => run.status === 'running' || run.status === 'pending')?.goal,
  shutDown: async () => { await engine.stop(); stopped = true; allowQuit(); }
});

/** Closing keeps a working team alive in the tray. An idle office simply closes. */
async function close(): Promise<void> {
  const busy = await engine.listRuns().then((runs) => runs.some((run) => run.status === 'running' || run.status === 'pending'), () => false);
  if (!busy) { allowQuit(); app.quit(); return; }
  mainWindow()?.hide();
  if (Notification.isSupported()) {
    const notification = new Notification({ title: 'The team keeps working', body: 'Tawny Orch stays in the tray until the task is done.' });
    notification.on('click', showWindow);
    notification.show();
  }
}

async function rotate(file: string): Promise<void> {
  try { if ((await stat(file)).size > MAX_LOG_BYTES) await rename(file, `${file}.old`); }
  catch { /* No log yet, or it is in use. Either way startup goes on. */ }
}

async function boot(): Promise<void> {
  await Promise.all([rotate(logsFileName()), rotate(join(app.getPath('userData'), 'orchestrator', 'events.jsonl'))]);
  setLogSink(logsFileName());
  const preferences = await readPreferences();
  registerIpc(engine, updates, () => { void close(); });
  createWindow({
    fullscreen: preferences.fullscreen,
    onFullscreen: (fullscreen) => {
      send('app:fullscreen-changed', fullscreen);
      void readPreferences().then((current) => savePreferences({ ...current, fullscreen }))
        .catch((error: unknown) => logPipeline({ event: 'preferences.failed', message: String(error), level: 'warn' }));
    },
    onClose: () => { void close(); }
  });
  createTray();
  // The window is already up, so a slow or broken engine shows a message instead of a blank screen.
  await engine.start().catch(async (error: unknown) => {
    logPipeline({ event: 'daemon.start_failed', message: String(error), level: 'error' });
    await (restarting ??= restartEngine().finally(() => { restarting = undefined; }));
  });
  logPipeline({ event: 'app.boot', message: `Tawny Orch ${app.getVersion()} ready.` });
  updates.startSchedule();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (process.platform === 'win32') app.setAppUserModelId('com.tawnyorch.desktop');
  app.on('second-instance', showWindow);
  app.on('activate', showWindow);
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    allowQuit();
    if (stopped) return;
    event.preventDefault();
    void engine.stop()
      .catch((error: unknown) => logPipeline({ event: 'daemon.shutdown_error', message: String(error), level: 'error' }))
      .finally(() => { stopped = true; app.quit(); });
  });
  process.on('unhandledRejection', (reason) => logPipeline({ event: 'app.unhandled', message: String(reason), level: 'error' }));
  app.whenReady().then(boot).catch((error: unknown) => {
    dialog.showErrorBox('Tawny Orch could not start', error instanceof Error ? error.message : String(error));
    allowQuit();
    app.quit();
  });
}
