import { app, Notification, shell } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import electronUpdater from 'electron-updater';
import type { AppUpdateState } from '../shared/contracts';
import { logPipeline } from './logger';
import { checkForReleaseUpdate, RELEASES_URL } from './releaseUpdates';

const { autoUpdater } = electronUpdater;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export interface UpdateDeps {
  publish(state: AppUpdateState): void;
  isVisible(): boolean;
  show(): void;
  /** Name of a task that is still running, if any. An update never interrupts one. */
  busyWith(): Promise<string | undefined>;
  /** Stop the engine and let the app close. */
  shutDown(): Promise<void>;
}

export function createUpdates(deps: UpdateDeps) {
  const canInstall = process.platform === 'win32' && app.isPackaged;
  let state: AppUpdateState = { status: 'idle', currentVersion: app.getVersion(), version: '', releaseNotes: '' };
  let checking: Promise<AppUpdateState> | undefined;
  let configured = false;
  let notified = '';

  function publish(next: AppUpdateState): void {
    state = next;
    deps.publish(next);
  }
  function fail(what: string, error: unknown): void {
    const message = `${what}: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300);
    publish({ ...state, status: 'error', checkedAt: new Date().toISOString(), message });
    logPipeline({ event: 'updates.error', message, level: 'warn' });
  }

  async function notify(version: string): Promise<void> {
    if (notified === version || deps.isVisible() || !Notification.isSupported()) return;
    const record = join(app.getPath('userData'), 'update-notified.json');
    try {
      if ((JSON.parse(await readFile(record, 'utf8')) as { version?: unknown }).version === version) return;
    } catch { /* Nothing was announced before. */ }
    notified = version;
    const notification = new Notification({ title: `Tawny Orch ${version} is ready`, body: 'Open the office to download it.' });
    notification.on('click', deps.show);
    notification.show();
    await writeFile(record, JSON.stringify({ version }), 'utf8').catch(() => undefined);
  }

  function configure(): void {
    if (configured) return;
    configured = true;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.autoRunAppAfterInstall = true;
    autoUpdater.allowPrerelease = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.on('update-available', (info) => {
      const notes = typeof info.releaseNotes === 'string' ? info.releaseNotes
        : Array.isArray(info.releaseNotes) ? info.releaseNotes.map((item) => item.note).join('\n') : '';
      publish({
        status: 'available', currentVersion: app.getVersion(), version: info.version, releaseUrl: RELEASES_URL,
        releaseNotes: notes.slice(0, 12_000), checkedAt: new Date().toISOString(), message: `Version ${info.version} is ready to download.`
      });
      void notify(info.version);
    });
    autoUpdater.on('update-not-available', () => publish({
      status: 'current', currentVersion: app.getVersion(), version: '', releaseNotes: '', checkedAt: new Date().toISOString()
    }));
    autoUpdater.on('download-progress', (progress) => publish({
      ...state, status: 'downloading', percent: Math.max(0, Math.min(100, progress.percent)),
      bytesPerSecond: progress.bytesPerSecond, message: `Downloading ${Math.round(progress.percent)}%`
    }));
    autoUpdater.on('update-downloaded', (info) => publish({
      ...state, status: 'downloaded', version: info.version, percent: 100, message: `Version ${info.version} is downloaded. Restart when you are ready.`
    }));
    autoUpdater.on('error', (error) => fail('Update failed', error));
  }

  function check(): Promise<AppUpdateState> {
    // A finished or running download must not be thrown away by the daily check.
    if (['downloading', 'downloaded', 'installing'].includes(state.status)) return Promise.resolve(state);
    if (checking) return checking;
    publish({ status: 'checking', currentVersion: app.getVersion(), version: '', releaseNotes: '' });
    const work = canInstall
      ? (configure(), autoUpdater.checkForUpdates().then(() => undefined))
      : checkForReleaseUpdate(app.getVersion()).then(publish);
    checking = work.catch((error: unknown) => fail('Could not check for updates', error))
      .then(() => state).finally(() => { checking = undefined; });
    return checking;
  }

  function download(): void {
    if (!canInstall) throw new Error('Updates install themselves only in the installed Windows app. Open the releases page instead.');
    if (state.status !== 'available' && !(state.status === 'error' && state.version)) throw new Error('Check for an update first.');
    configure();
    publish({ ...state, status: 'downloading', percent: 0, message: 'Starting the download' });
    autoUpdater.downloadUpdate().catch((error: unknown) => fail('Could not download the update', error));
  }

  async function install(): Promise<void> {
    if (!canInstall || state.status !== 'downloaded') throw new Error('Download the update first.');
    const busy = await deps.busyWith();
    if (busy) throw new Error(`The team is still working on "${busy.slice(0, 80)}". Restart after it finishes.`);
    publish({ ...state, status: 'installing', message: 'Installing the update' });
    await deps.shutDown();
    autoUpdater.quitAndInstall(false, true);
  }

  return {
    state: () => state,
    check, download, install,
    openReleases: () => shell.openExternal(RELEASES_URL),
    startSchedule(): void {
      if (!app.isPackaged) return;
      void check();
      setInterval(() => { void check(); }, CHECK_EVERY_MS).unref();
    }
  };
}
export type Updates = ReturnType<typeof createUpdates>;
