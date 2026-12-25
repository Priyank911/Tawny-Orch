import { contextBridge, ipcRenderer } from 'electron';
import type { TawnyBridge } from '../shared/contracts';

const listen = <T>(channel: string) => (listener: (value: T) => void): (() => void) => {
  const handler = (_event: Electron.IpcRendererEvent, value: T): void => listener(value);
  ipcRenderer.on(channel, handler);
  return () => { ipcRenderer.removeListener(channel, handler); };
};

const bridge: TawnyBridge = {
  getInfo: () => ipcRenderer.invoke('app:info'),
  listOffices: () => ipcRenderer.invoke('office:list'),
  pickOffice: () => ipcRenderer.invoke('office:pick'),
  openOffice: (path) => ipcRenderer.invoke('office:open', { path }),
  prepareGit: (path) => ipcRenderer.invoke('office:prepare-git', { path }),
  saveTeam: (path, team) => ipcRenderer.invoke('office:save-team', { path, team }),
  forgetOffice: (path) => ipcRenderer.invoke('office:forget', { path }),
  getAgents: (force = false) => ipcRenderer.invoke('agents:get', { force }),
  startTask: (path, goal) => ipcRenderer.invoke('task:start', { path, goal }),
  listTasks: (path) => ipcRenderer.invoke('task:list', { path }),
  cancelTask: (runId) => ipcRenderer.invoke('task:cancel', { runId }),
  decide: (input) => ipcRenderer.invoke('task:decide', input),
  open: (input) => ipcRenderer.invoke('task:open', input),
  openSession: (input) => ipcRenderer.invoke('task:session', input),
  getPreferences: () => ipcRenderer.invoke('preferences:get'),
  savePreferences: (next) => ipcRenderer.invoke('preferences:save', next),
  getUpdateState: () => ipcRenderer.invoke('updates:state'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  openReleases: () => ipcRenderer.invoke('updates:releases'),
  exportDiagnostics: () => ipcRenderer.invoke('app:diagnostics'),
  minimize: () => ipcRenderer.send('app:minimize'),
  toggleFullscreen: () => ipcRenderer.send('app:fullscreen'),
  quit: () => ipcRenderer.send('app:quit'),
  onRun: listen('run:update'),
  onEvent: listen('orch:event'),
  onActivity: listen('run:activity'),
  onUpdateState: listen('updates:changed'),
  onFullscreen: listen('app:fullscreen-changed'),
  onEngine: listen('engine:state')
};

contextBridge.exposeInMainWorld('tawny', bridge);
