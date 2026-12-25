import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentStatus, AppUpdateState, Office as OfficeData, Preferences } from '../shared/contracts';
import type { Team } from '../shared/team';
import { messageOf, tawny } from './bridge';
import { Office } from './screens/Office';
import { TeamRoom } from './screens/TeamRoom';
import { Title } from './screens/Title';
import { play, setSound } from './sound';
import { Options } from './ui/Options';

type Screen = { name: 'title' } | { name: 'team'; office: OfficeData } | { name: 'office'; office: OfficeData; team: Team };
interface Notice { id: number; text: string; bad: boolean }

export function App(): React.JSX.Element {
  const [screen, setScreen] = useState<Screen>({ name: 'title' });
  const [offices, setOffices] = useState<OfficeData[] | null>(null);
  const [agents, setAgents] = useState<AgentStatus[] | null>(null);
  const [preferences, setPreferences] = useState<Preferences>({ fullscreen: true, sound: true });
  const [info, setInfo] = useState({ version: '', fullscreen: true });
  const [update, setUpdate] = useState<AppUpdateState>({ status: 'idle', currentVersion: '', version: '', releaseNotes: '' });
  const [engine, setEngine] = useState({ ready: true, message: '' });
  const [options, setOptions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextNotice = useRef(1);

  /** An empty text clears old problems, for when the person tries again. */
  const notice = useCallback((text: string, bad = false): void => {
    if (!text) { setNotices((list) => list.filter((item) => !item.bad)); return; }
    const id = nextNotice.current++;
    if (bad) play('error');
    setNotices((list) => [...list.filter((item) => item.text !== text).slice(-2), { id, text, bad }]);
    setTimeout(() => setNotices((list) => list.filter((item) => item.id !== id)), bad ? 9000 : 5000);
  }, []);

  // Messages must stay visible above an open dialog, and the newest popover is always on top.
  const noticeBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = noticeBox.current;
    if (box?.matches(':popover-open')) box.hidePopover();
    if (notices.length) box?.showPopover();
  }, [notices]);

  const loadOffices = useCallback(() => tawny.listOffices().then(setOffices).catch((error: unknown) => { setOffices([]); notice(messageOf(error), true); }), [notice]);
  const loadAgents = useCallback(async (force: boolean): Promise<void> => {
    try { setAgents(await tawny.getAgents(force)); }
    catch (error) { setAgents((known) => known ?? []); notice(`Could not look for AI tools. ${messageOf(error)}`, true); }
  }, [notice]);

  useEffect(() => {
    void loadOffices();
    void loadAgents(false);
    tawny.getInfo().then(setInfo).catch(() => undefined);
    tawny.getPreferences().then((saved) => { setPreferences(saved); setSound(saved.sound); }).catch(() => undefined);
    tawny.getUpdateState().then(setUpdate).catch(() => undefined);
    const stops = [
      tawny.onUpdateState(setUpdate), tawny.onEngine(setEngine),
      tawny.onFullscreen((fullscreen) => { setInfo((known) => ({ ...known, fullscreen })); setPreferences((known) => ({ ...known, fullscreen })); })
    ];
    return () => stops.forEach((stop) => stop());
  }, [loadOffices, loadAgents]);

  /** One action at a time, and every failure becomes a message instead of a dead button. */
  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    try { await work(); } catch (error) { notice(messageOf(error), true); void loadOffices(); } finally { setBusy(false); }
  }
  const enter = async (path: string): Promise<void> => {
    const office = await tawny.openOffice(path);
    setScreen(office.team && office.isGit ? { name: 'office', office, team: office.team } : { name: 'team', office });
  };
  const goHome = (): void => { setScreen({ name: 'title' }); void loadOffices(); };

  return (
    <>
      {screen.name === 'title' && (
        <Title offices={offices} agents={agents} update={update} busy={busy} onOptions={() => setOptions(true)} onQuit={() => tawny.quit()}
          onNew={() => void run(async () => { const picked = await tawny.pickOffice(); if (picked) await enter(picked.path); })}
          onOpen={(office) => void run(() => enter(office.path))}
          onForget={(office) => void run(async () => { await tawny.forgetOffice(office.path); await loadOffices(); })} />
      )}
      {screen.name === 'team' && (
        <TeamRoom key={screen.office.path} office={screen.office} agents={agents} busy={busy} onLookAgain={() => void loadAgents(true)}
          onBack={() => (screen.office.team && screen.office.isGit ? setScreen({ name: 'office', office: screen.office, team: screen.office.team }) : goHome())}
          onSave={(team) => void run(async () => {
            await tawny.saveTeam(screen.office.path, team);
            if (!screen.office.isGit) await tawny.prepareGit(screen.office.path);
            setScreen({ name: 'office', office: { ...screen.office, team, isGit: true }, team });
          })} />
      )}
      {screen.name === 'office' && (
        <Office key={screen.office.path} office={screen.office} team={screen.team} agents={agents} update={update} engineReady={engine.ready} onNotice={notice}
          onEditTeam={() => setScreen({ name: 'team', office: { ...screen.office, team: screen.team } })} onOptions={() => setOptions(true)} onHome={goHome} />
      )}
      {!engine.ready && <p className="engine-down panel" role="alert">{engine.message}</p>}
      {options && (
        <Options version={info.version} fullscreen={info.fullscreen} preferences={preferences} update={update} agents={agents}
          onAgents={() => loadAgents(true)} onNotice={notice} onClose={() => setOptions(false)}
          onSound={(sound) => {
            setSound(sound); setPreferences((known) => ({ ...known, sound }));
            tawny.savePreferences({ ...preferences, sound }).catch((error: unknown) => notice(messageOf(error), true));
          }} />
      )}
      <div ref={noticeBox} popover="manual" className="notices" aria-live="polite">
        {notices.map((item) => <button type="button" key={item.id} className={`notice panel ${item.bad ? 'bad' : ''}`} title="Dismiss" onClick={() => setNotices((list) => list.filter((other) => other.id !== item.id))}>{item.text}</button>)}
      </div>
    </>
  );
}
