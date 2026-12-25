import { useEffect, useRef, useState } from 'react';
import type { AgentStatus, Office } from '../../shared/contracts';
import { MAX_TEAM, MIN_TEAM, modelNameSchema, ROLE_PROFILES, type Brain, type Team, type TeamMember, type TeamRole, teamRoleSchema } from '../../shared/team';
import { hire, starterTeam, toolsFor } from '../game/story';
import { play } from '../sound';
import { Button, Loading, Person } from '../ui/kit';
import { C, makeCanvas, noise, painter } from '../world/pixels';

interface Props {
  office: Office;
  agents: AgentStatus[] | null;
  busy: boolean;
  onSave(team: Team): void;
  onLookAgain(): void;
  onBack(): void;
}

const BRAINS: Array<[Brain, string, string]> = [
  ['high', 'Big', 'Strongest model. For planning and hard work.'],
  ['normal', 'Medium', 'Balanced model for daily work.'],
  ['light', 'Small', 'Fast and cheap. For small jobs.']
];

export function TeamRoom({ office, agents, busy, onSave, onLookAgain, onBack }: Props): React.JSX.Element {
  const [team, setTeam] = useState<Team | undefined>(office.team ?? undefined);
  const [chosen, setChosen] = useState('');
  // A new team is hired once we know which AI tools this PC really has.
  useEffect(() => { if (!team && agents) setTeam(starterTeam(agents)); }, [team, agents]);
  if (!team || !agents) return <main className="team-room"><Backdrop /><div className="center-note panel"><Loading>Looking for AI tools on this PC</Loading></div></main>;

  const members = team.members;
  const member = members.find((candidate) => candidate.id === chosen) ?? members[0];
  const change = (next: Partial<TeamMember>): void =>
    setTeam({ ...team, members: members.map((candidate) => (candidate.id === member.id ? { ...candidate, ...next } : candidate)) });
  const add = (role: TeamRole): void => { const newcomer = hire(role, agents, members); setTeam({ ...team, members: [...members, newcomer] }); setChosen(newcomer.id); };
  const switchRole = (role: TeamRole): void => {
    const fresh = hire(role, agents, members.filter((candidate) => candidate.id !== member.id));
    const named = member.name === ROLE_PROFILES[member.role].defaultName;
    change({ role, brain: fresh.brain, ...(named ? { name: fresh.name } : {}) });
  };

  const tools = toolsFor(member.role, agents);
  const ready = agents.some((agent) => agent.detected && agent.family !== 'human');
  const badModel = modelNameSchema.safeParse(member.model).success ? '' : 'Use letters, digits and . _ : / - only.';
  const problem = members.some((candidate) => !candidate.name.trim()) ? 'Everyone needs a name.'
    : members.some((candidate) => !modelNameSchema.safeParse(candidate.model).success) ? 'One model name has characters that are not allowed.' : '';

  return (
    <main className="team-room">
      <Backdrop />
      <header className="room-head">
        <Button tune="back" onClick={onBack}>Back</Button>
        <div><h1>Build your team</h1><p>{office.name}</p></div>
      </header>
      <section className="lineup" aria-label="Team members">
        {members.map((candidate) => (
          <button key={candidate.id} type="button" className={`pad ${candidate.id === member.id ? 'chosen' : ''}`} aria-pressed={candidate.id === member.id}
            onClick={() => { play('click'); setChosen(candidate.id); }}>
            <Person member={candidate} size={5} pose={candidate.id === member.id ? 'cheer' : 'stand'} />
            <strong>{candidate.name || '...'}</strong><small>{ROLE_PROFILES[candidate.role].title}</small>
          </button>
        ))}
        {members.length < MAX_TEAM && (
          <button type="button" className="pad add" aria-label={`Hire someone, ${MAX_TEAM - members.length} places left`} onClick={() => {
            play('assign');
            const missing = teamRoleSchema.options.find((role) => role !== 'ceo' && !members.some((candidate) => candidate.role === role));
            add(missing ?? 'junior');
          }}><span className="plus" aria-hidden="true">+</span><strong>Hire</strong><small>{MAX_TEAM - members.length} {MAX_TEAM - members.length === 1 ? 'place' : 'places'} left</small></button>
        )}
      </section>
      <section className="card panel" aria-label={`Edit ${member.name}`}>
        <div className="card-face">
          <Person member={member} size={6} />
          <Button onClick={() => change({ look: (member.look + 1 + Math.floor(Math.random() * 97)) % 1000 })}>New look</Button>
        </div>
        <div className="card-fields">
          <label>Name<input value={member.name} maxLength={12} onChange={(event) => change({ name: event.target.value })} /></label>
          {member.role === 'ceo' ? <label>Job<input value="CEO" disabled /></label> : (
            <label>Job<select value={member.role} onChange={(event) => switchRole(event.target.value as TeamRole)}>
              {teamRoleSchema.options.filter((role) => role !== 'ceo').map((role) => <option key={role} value={role}>{ROLE_PROFILES[role].title}</option>)}
            </select></label>
          )}
          <label>AI tool<select value={member.agentId} onChange={(event) => change({ agentId: event.target.value, model: '' })}>
            {tools.map((agent) => <option key={agent.id} value={agent.id} disabled={!agent.detected && agent.id !== member.agentId}>{agent.label}{agent.detected ? '' : ' (not installed)'}</option>)}
            {!tools.some((agent) => agent.id === member.agentId) && <option value={member.agentId}>{member.agentId} (not available)</option>}
          </select></label>
          <label>Exact model<input value={member.model} maxLength={80} placeholder="Let the brain size decide" spellCheck={false} aria-invalid={Boolean(badModel)} onChange={(event) => change({ model: event.target.value.trim() })} /></label>
          <fieldset><legend>Brain size</legend>
            <div className="brains">{BRAINS.map(([brain, name]) => (
              <button key={brain} type="button" className={`brain ${brain}`} aria-pressed={member.brain === brain} onClick={() => { play('click'); change({ brain }); }}><i aria-hidden="true" />{name}</button>
            ))}</div>
          </fieldset>
          <p className="hint">{badModel || BRAINS.find(([brain]) => brain === member.brain)?.[2]} {!badModel && `Skills: ${ROLE_PROFILES[member.role].skills}.`}</p>
          {member.role !== 'ceo' && <Button look="quiet" disabled={members.length <= MIN_TEAM} title={members.length <= MIN_TEAM ? 'The CEO needs at least one worker' : undefined}
            onClick={() => { setTeam({ ...team, members: members.filter((candidate) => candidate.id !== member.id) }); setChosen(''); }}>Let {member.name || 'them'} go</Button>}
        </div>
      </section>
      <footer className="room-foot panel">
        <div>
          {!ready && <p className="bad">No AI tool was found on this PC. Install one from Options, then <button type="button" className="link" onClick={onLookAgain}>look again</button>.</p>}
          {problem ? <p className="bad" role="alert">{problem}</p> : office.isGit
            ? <p>People without work sleep. Only the ones the CEO picks use tokens.</p>
            : <p>This folder does not use Git yet. The team needs it to check its own work. Saving starts Git here and adds one empty commit. Your files are not changed.</p>}
        </div>
        <Button look="main" className="big" tune="start" disabled={busy || Boolean(problem)} onClick={() => onSave({ ...team, members: members.map((candidate) => ({ ...candidate, name: candidate.name.trim() })) })}>
          {busy ? 'Opening...' : office.isGit ? 'Save and open' : 'Start Git and open'}
        </Button>
      </footer>
    </main>
  );
}

/** The changing room behind the team: lockers, spotlights and a wooden stage. */
function Backdrop(): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;
    const draw = (): void => {
      const width = Math.ceil(window.innerWidth / 3); const height = Math.ceil(window.innerHeight / 3);
      const [scene, brush] = makeCanvas(width, height); const paint = painter(brush);
      const floor = Math.floor(height * 0.47);
      paint(0, 0, width, floor, '#43566f');
      for (let y = 0; y < floor; y += 10) for (let x = (y / 10) % 2 ? -8 : 0; x < width; x += 20) { paint(x, y, 19, 9, noise(x, y, 2) > 0.7 ? '#4d627d' : '#485c77'); paint(x, y, 19, 1, '#587090'); }
      // Lockers left and right of the banner, one colour per department.
      const locker = (x: number, color: string, shade: string): void => {
        paint(x, floor - 66, 26, 66, C.ink); paint(x + 1, floor - 65, 24, 64, color); paint(x + 1, floor - 65, 24, 2, 'rgba(255,255,255,0.3)'); paint(x + 21, floor - 63, 4, 62, shade);
        for (let slot = 0; slot < 4; slot += 1) paint(x + 6, floor - 58 + slot * 3, 13, 1, shade); paint(x + 18, floor - 36, 2, 7, C.gold);
      };
      const colors: Array<[string, string]> = [[C.tawny, C.tawnyDark], [C.teal, '#2c786c'], [C.pink, C.pinkDark], [C.blue, C.blueDark], ['#8b5fbf', '#694395']];
      for (let index = 0; index * 27 < width; index += 1) locker(index * 27 + 3, ...colors[index % colors.length]);
      paint(0, floor - 4, width, 4, C.oakDark); paint(0, floor - 4, width, 1, C.plank);
      for (let y = floor; y < height; y += 9) {
        paint(0, y, width, 9, noise(y, 1) > 0.5 ? C.oak : '#74492e'); paint(0, y + 8, width, 1, C.oakDark);
        for (let x = Math.floor(noise(y, 2) * 40); x < width; x += 46) paint(x, y, 1, 9, C.oakDark);
      }
      brush.fillStyle = 'rgba(22,14,44,0.35)'; brush.fillRect(0, 0, width, height);
      canvas.width = width; canvas.height = height;
      context.drawImage(scene, 0, 0);
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, []);
  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}
