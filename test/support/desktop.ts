import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MOCK_BRIDGE } from './mockBridge';

// Starts the built app in a throwaway profile and talks to it over the DevTools protocol.
// Needs `pnpm build` first. Set TAWNY_DESKTOP_UI_SCREENSHOTS=1 to keep pictures in test-artifacts/desktop-ui/.
const screenshots = process.env.TAWNY_DESKTOP_UI_SCREENSHOTS === '1';
const projectRoot = resolve('.');
const artifacts = resolve('test-artifacts/desktop-ui');
export const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
export class Cdp {
  private nextId = 0;
  private pending = new Map<number, Pending>();
  readonly exceptions: string[] = [];
  constructor(private socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.method === 'Runtime.exceptionThrown') this.exceptions.push(JSON.stringify(message.params.exceptionDetails));
      const request = this.pending.get(message.id);
      if (!request) return;
      clearTimeout(request.timer);
      this.pending.delete(message.id);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    });
    socket.addEventListener('close', () => this.rejectAll(new Error('Electron CDP connection closed')));
    socket.addEventListener('error', () => this.rejectAll(new Error('Electron CDP connection failed')));
  }
  private rejectAll(error: Error): void {
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(error); }
    this.pending.clear();
  }
  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise<void>((done, reject) => {
      const timer = setTimeout(() => { socket.close(); reject(new Error('CDP connection timed out')); }, 4_000);
      socket.addEventListener('open', () => { clearTimeout(timer); done(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Could not open CDP')); }, { once: true });
    });
    const cdp = new Cdp(socket);
    try {
      await cdp.send('Runtime.enable');
      await cdp.send('Page.enable');
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      return cdp;
    } catch (error) { cdp.close(); throw error; }
  }
  send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((done, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out`)); }, 5_000);
      this.pending.set(id, { resolve: (value) => done(value as T), reject, timer });
      try { this.socket.send(JSON.stringify({ id, method, params })); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async evaluate<T = unknown>(expression: string): Promise<T> {
    const result = await this.send<{ result: { value: T }; exceptionDetails?: unknown }>('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true
    });
    if (result.exceptionDetails) throw new Error(`Browser evaluation failed: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result.value;
  }
  async waitFor(expression: string, label: string, timeoutMs = 5_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.evaluate<boolean>(expression)) return;
      await delay(40);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }
  async key(key: 'Tab' | 'Enter' | 'Escape', shift = false): Promise<void> {
    const keyCode = { Tab: 9, Enter: 13, Escape: 27 }[key];
    const event = { key, code: key, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers: shift ? 8 : 0 };
    await this.send('Input.dispatchKeyEvent', { ...event, type: 'keyDown', ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) });
    await this.send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  }
  async screenshot(name: string): Promise<void> {
    if (!screenshots) return;
    await mkdir(artifacts, { recursive: true });
    const result = await this.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(join(artifacts, `${name}.png`), Buffer.from(result.data, 'base64'));
  }
  close(): void { this.rejectAll(new Error('CDP disposed')); this.socket.close(); }
}

export type Desktop = { cdp: Cdp; child: ChildProcess; root: string; output: () => string; stop: () => Promise<void> };
async function killTree(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    await new Promise<void>((done) => {
      execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'], { timeout: 5_000, windowsHide: true }, () => done());
    });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
  }
}

export async function launchDesktop(mode: 'real' | 'mock'): Promise<Desktop> {
  for (const name of ['out/main/index.js', 'out/main/daemon.js', 'out/preload/preload.js', 'out/renderer/index.html']) {
    try { await readFile(resolve(name)); }
    catch (error) { throw new Error(`Missing ${name}; run npm run build before opting into desktop UI tests.`, { cause: error }); }
  }
  const root = await mkdtemp(join(tmpdir(), 'tawny-desktop-ui-'));
  const profile = join(root, 'profile');
  const home = join(root, 'home');
  const emptyPath = join(root, 'empty-path');
  for (const directory of [profile, home, emptyPath]) await mkdir(directory, { recursive: true });
  const launcher = join(root, 'launch.cjs');
  // This runtime-only launcher sets isolation before importing the actual production main.
  // The mock shell has no preload: its entire test bridge is injected before renderer scripts via CDP.
  await writeFile(launcher, `
const { app, BrowserWindow, session } = require('electron');
app.setPath('userData', ${JSON.stringify(profile)});
app.setPath('sessionData', ${JSON.stringify(profile)});
app.setAppPath(${JSON.stringify(projectRoot)});
app.commandLine.appendSwitch('disable-background-networking');
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
});
const deadline = setTimeout(() => { app.quit(); setTimeout(() => app.exit(124), 3000); }, 80000);
app.on('will-quit', () => clearTimeout(deadline));
${mode === 'real' ? `require(${JSON.stringify(resolve('out/main/index.js'))});` : `
let mockWindow;
app.whenReady().then(() => {
  mockWindow = new BrowserWindow({ width: 1100, height: 700, show: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  mockWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void mockWindow.loadURL('about:blank');
});
app.on('window-all-closed', () => app.quit());`}
`, 'utf8');
  const env = { ...process.env, PATH: emptyPath, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home };
  for (const name of Object.keys(env)) {
    if (/API[_]?KEY|TOKEN|SECRET|ELECTRON_RENDERER_URL|ELECTRON_RUN_AS_NODE|NODE_OPTIONS/i.test(name)) delete env[name as keyof typeof env];
  }
  const require = createRequire(import.meta.url);
  const child = spawn(require('electron') as string, [launcher, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`], {
    env, cwd: root, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  let spawnError: Error | undefined;
  child.on('error', (error) => { spawnError = error; });
  child.stdout?.on('data', (chunk) => { output = (output + String(chunk)).slice(-32_000); });
  child.stderr?.on('data', (chunk) => { output = (output + String(chunk)).slice(-32_000); });
  const hardDeadline = setTimeout(() => { void killTree(child); }, 85_000);
  let cdp: Cdp | undefined;
  async function stop(): Promise<void> {
    clearTimeout(hardDeadline);
    if (cdp) {
      try { await cdp.send('Browser.close'); } catch { /* Closing the socket can precede the reply. */ }
      cdp.close();
    }
    const until = Date.now() + 2_000;
    while (child.exitCode === null && Date.now() < until) await delay(50);
    await killTree(child);
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
  try {
    const until = Date.now() + 20_000;
    let target: { webSocketDebuggerUrl: string } | undefined;
    while (Date.now() < until) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Electron exited with ${child.exitCode}`);
      const endpoint = output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (endpoint) {
        const response = await fetch(`http://127.0.0.1:${endpoint[1]}/json/list`, { signal: AbortSignal.timeout(1_000) });
        const targets = await response.json() as { type: string; webSocketDebuggerUrl: string }[];
        target = targets.find((item) => item.type === 'page');
        if (target) break;
      }
      await delay(60);
    }
    if (!target) throw new Error('Electron did not publish a page target in 20 seconds');
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    if (mode === 'mock') {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK_BRIDGE });
      // The size of a 1080p laptop at 125%, whatever screen the test runs on.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 864, deviceScaleFactor: 1.25, mobile: false });
      await cdp.send('Page.navigate', { url: pathToFileURL(resolve('out/renderer/index.html')).href });
    }
    await cdp.waitFor(`!!document.querySelector('.title-screen .save, .title-screen .empty')`, 'title screen', 15_000);
    return { cdp, child, root, output: () => output, stop };
  } catch (error) {
    await stop();
    throw new Error(`Desktop ${mode} startup failed: ${String(error)}\n${output}`);
  }
}
