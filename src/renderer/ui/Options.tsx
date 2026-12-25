import { useState } from 'react';
import type { AgentStatus, AppUpdateState, Preferences } from '../../shared/contracts';
import { messageOf, tawny } from '../bridge';
import { Bar, Button, Dialog } from './kit';

interface Props {
  version: string;
  preferences: Preferences;
  fullscreen: boolean;
  update: AppUpdateState;
  agents: AgentStatus[] | null;
  onAgents(): Promise<void>;
  onSound(on: boolean): void;
  onNotice(text: string, bad?: boolean): void;
  onClose(): void;
}

export function Options({ version, preferences, fullscreen, update, agents, onAgents, onSound, onNotice, onClose }: Props): React.JSX.Element {
  const [checking, setChecking] = useState(false);
  const attempt = (work: Promise<unknown>): void => { work.catch((error: unknown) => onNotice(messageOf(error), true)); };
  const tools = (agents ?? []).filter((agent) => agent.family !== 'human');

  return (
    <Dialog title="Options" onClose={onClose} wide>
      <div className="options">
        <section>
          <h3>Game</h3>
          <Button aria-pressed={preferences.sound} onClick={() => onSound(!preferences.sound)}>Sound: {preferences.sound ? 'on' : 'off'}</Button>
          <Button aria-pressed={fullscreen} onClick={() => tawny.toggleFullscreen()}>Full screen: {fullscreen ? 'on' : 'off'}</Button>
          <p className="hint">F11 also switches full screen.</p>
        </section>
        <section>
          <h3>Updates</h3>
          <UpdateBox update={update} version={version} attempt={attempt} />
        </section>
        <section className="tools">
          <h3>AI tools on this PC</h3>
          <ul>
            {tools.map((agent) => (
              <li key={agent.id} className={agent.detected ? 'ready' : ''}>
                <span className="lamp" aria-hidden="true" />
                <span><b>{agent.label}</b>{agent.detected ? <small>Ready{agent.version && `, version ${agent.version}`}</small>
                  : <small>{agent.health === 'probe_failed' ? 'Installed, but it did not answer. ' : 'Not installed. '}{agent.installHint && <code>{agent.installHint}</code>}</small>}</span>
              </li>
            ))}
          </ul>
          <Button disabled={checking} onClick={() => { setChecking(true); attempt(onAgents().finally(() => setChecking(false))); }}>{checking ? 'Looking...' : 'Look again'}</Button>
        </section>
        <section>
          <h3>Help</h3>
          <Button onClick={() => attempt(tawny.exportDiagnostics().then((saved) => { if (saved) onNotice('Health report saved.'); }))}>Save health report</Button>
          <p className="hint">Counts and versions only. No tasks, paths or code.</p>
        </section>
      </div>
    </Dialog>
  );
}

function UpdateBox({ update, version, attempt }: { update: AppUpdateState; version: string; attempt(work: Promise<unknown>): void }): React.JSX.Element {
  const busy = update.status === 'checking' || update.status === 'downloading' || update.status === 'installing';
  return (
    <div className="update-box">
      <p>You have version {version}.{update.status === 'current' && ' This is the newest one.'}</p>
      {update.message && <p role="status" className={update.status === 'error' ? 'bad' : ''}>{update.message}</p>}
      {update.status === 'downloading' && <Bar value={update.percent ?? 0} max={100} label="Update download" tone="green" />}
      {update.releaseNotes && ['available', 'downloaded'].includes(update.status) && <details><summary>What is new</summary><pre>{plainText(update.releaseNotes)}</pre></details>}
      <div className="row">
        {update.status === 'available' && <Button look="main" onClick={() => attempt(tawny.downloadUpdate())}>Download {update.version}</Button>}
        {update.status === 'downloaded' && <Button look="main" onClick={() => attempt(tawny.installUpdate())}>Restart and update</Button>}
        {!['available', 'downloaded'].includes(update.status) && <Button disabled={busy} onClick={() => attempt(tawny.checkForUpdates())}>{busy ? 'Please wait...' : 'Check for updates'}</Button>}
        <Button look="quiet" onClick={() => attempt(tawny.openReleases())}>Releases page</Button>
      </div>
    </div>
  );
}

/** Release notes arrive as HTML from GitHub. Only their words are shown, never their markup. */
const plainText = (html: string): string => (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
