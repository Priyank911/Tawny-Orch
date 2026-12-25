import { useMemo, useState } from 'react';
import type { AgentStatus, AppUpdateState, Office } from '../../shared/contracts';
import { ordersFor, starterTeam } from '../game/story';
import { Button, Dialog, Loading, Person } from '../ui/kit';
import { WorldCanvas } from '../world/WorldCanvas';

interface Props {
  offices: Office[] | null;
  agents: AgentStatus[] | null;
  update: AppUpdateState;
  busy: boolean;
  onNew(): void;
  onOpen(office: Office): void;
  onForget(office: Office): void;
  onOptions(): void;
  onQuit(): void;
}

function when(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (!Number.isFinite(days)) return 'Never opened';
  return days <= 0 ? 'Opened today' : days === 1 ? 'Opened yesterday' : `Opened ${days} days ago`;
}

export function Title({ offices, agents, update, busy, onNew, onOpen, onForget, onOptions, onQuit }: Props): React.JSX.Element {
  const [leaving, setLeaving] = useState<Office>();
  // The newest office's own people wait behind the menu.
  const cast = useMemo(() => offices?.find((office) => office.team)?.team ?? starterTeam([]), [offices]);
  const orders = useMemo(() => ordersFor(cast, undefined, { party: false, listening: false, sleepy: false }), [cast]);
  const hasUpdate = update.status === 'available' || update.status === 'downloaded';

  return (
    <main className="title-screen">
      <WorldCanvas team={cast} orders={orders} names={false} label="Your team waiting in the office" />
      <div className="title-shade" />
      <section className="title-menu">
        <h1 className="logo"><img src="./icons/icon-256.png" alt="" /><span>TAWNY</span><span>ORCH</span></h1>
        <p className="tagline">One boss, one team, your own AI tools.</p>
        <nav aria-label="Main menu">
          <Button look="main" className="big" disabled={busy} onClick={onNew}>New office</Button>
          <Button className="big" onClick={onOptions}>Options{hasUpdate && <em className="tag">Update</em>}</Button>
          <Button className="big" tune="back" onClick={onQuit}>Quit</Button>
        </nav>
      </section>
      <section className="saves panel" aria-labelledby="saves-title">
        <h2 id="saves-title">Saved offices</h2>
        {!offices ? <Loading>Looking for your offices</Loading> : !offices.length ? (
          <div className="empty">
            <Person member={{ role: 'junior', look: 2 }} pose="cheer" size={4} />
            <p>No offices yet.</p>
            <p>Press New office and choose a project folder. Your team moves in right away.</p>
          </div>
        ) : (
          <ul>
            {offices.map((office) => (
              <li key={office.path} className="save">
                <button type="button" className="save-open" disabled={busy || !office.available} onClick={() => onOpen(office)}>
                  <strong>{office.name}</strong>
                  <span className="path" title={office.path}>{office.path}</span>
                  <span className="save-foot">
                    <span className="faces">{office.team ? office.team.members.map((member) => <Person key={member.id} member={member} head size={1.6} />) : 'No team yet'}</span>
                    <small>{office.available ? when(office.openedAt) : 'Folder not found'}</small>
                  </span>
                </button>
                <Button look="quiet" aria-label={`Remove ${office.name} from the list`} title="Remove from the list" onClick={() => setLeaving(office)}>X</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {agents && !agents.some((agent) => agent.detected && agent.family !== 'human') && (
        <p className="title-warning panel" role="status">No AI tool was found on this PC. Open Options to see what the team can use.</p>
      )}
      {leaving && (
        <Dialog title="Remove this office?" onClose={() => setLeaving(undefined)}>
          <p>{leaving.name} leaves the list. The project folder and its files stay where they are.</p>
          <div className="row"><Button look="danger" onClick={() => { onForget(leaving); setLeaving(undefined); }}>Remove from list</Button><Button tune="back" onClick={() => setLeaving(undefined)}>Keep it</Button></div>
        </Dialog>
      )}
    </main>
  );
}
