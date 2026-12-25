import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron';
import { join } from 'node:path';
import { logPipeline } from './logger';

const RELOAD_LIMIT = 3;
const RELOAD_WINDOW_MS = 60_000;

let window: BrowserWindow | undefined;
let tray: Tray | undefined;
let quitting = false;
const crashes: number[] = [];

const iconPath = (name: string): string => join(__dirname, '../renderer/icons', name);

export function mainWindow(): BrowserWindow | undefined {
  return window && !window.isDestroyed() ? window : undefined;
}

export function send(channel: string, value: unknown): void {
  try { mainWindow()?.webContents.send(channel, value); } catch { /* The window is closing. */ }
}

export function allowQuit(): void {
  quitting = true;
}

export function showWindow(): void {
  const current = mainWindow();
  if (!current) return;
  if (current.isMinimized()) current.restore();
  current.show();
  current.focus();
}

export function toggleFullscreen(): void {
  const current = mainWindow();
  current?.setFullScreen(!current.isFullScreen());
}

export interface WindowOptions {
  fullscreen: boolean;
  onFullscreen(fullscreen: boolean): void;
  /** Decides what closing means: keep working in the tray, or quit. */
  onClose(): void;
}

export function createWindow(options: WindowOptions): void {
  window = new BrowserWindow({
    width: 1280, height: 760, minWidth: 900, minHeight: 600,
    show: false, frame: false, fullscreen: options.fullscreen, fullscreenable: true,
    backgroundColor: '#1b1420', icon: iconPath('icon-256.png'), title: 'Tawny Orch',
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  window.setMenuBarVisibility(false);
  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());
  webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { event.preventDefault(); toggleFullscreen(); }
  });
  webContents.on('render-process-gone', (_event, details) => {
    logPipeline({ event: 'window.crashed', message: `Renderer stopped: ${details.reason}.`, level: 'error' });
    if (quitting || details.reason === 'clean-exit') return;
    const now = Date.now();
    crashes.push(now);
    // Runs live in another process, so a reload brings the office back as it was.
    if (crashes.filter((at) => now - at < RELOAD_WINDOW_MS).length <= RELOAD_LIMIT) webContents.reload();
  });
  window.on('unresponsive', () => logPipeline({ event: 'window.unresponsive', message: 'The window stopped responding.', level: 'warn' }));
  window.on('enter-full-screen', () => options.onFullscreen(true));
  window.on('leave-full-screen', () => options.onFullscreen(false));
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    options.onClose();
  });
  window.once('ready-to-show', () => {
    if (!options.fullscreen) window?.maximize();
    window?.show();
  });
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void window.loadFile(join(__dirname, '../renderer/index.html'));
}

export function createTray(): void {
  const icon = nativeImage.createFromPath(iconPath('icon-32.png'));
  if (icon.isEmpty()) {
    logPipeline({ event: 'tray.icon_missing', message: 'Tray icon could not be loaded.', level: 'warn' });
    return;
  }
  tray = new Tray(icon);
  tray.setToolTip('Tawny Orch');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open the office', click: showWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
}

export async function openPath(path: string): Promise<void> {
  const error = await shell.openPath(path);
  if (error) throw new Error(error);
}
