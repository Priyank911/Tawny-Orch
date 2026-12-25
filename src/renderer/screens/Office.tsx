import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Activity, AgentStatus, AppUpdateState, Office as OfficeData, RunSnapshot } from '../../shared/contracts';
import { ceoOf, ROLE_PROFILES, type Team } from '../../shared/team';
import { messageOf, tawny } from '../bridge';
import { ACCEPT, FINISH, quip, sayOne } from '../game/quips';
import { activityLine, badgesOf, headline, isBusy, isOpen, memberOf, memberProgress, moodWord, ordersFor, progressOf, shortCount, tokenText, workerStages } from '../game/story';
import { play } from '../sound';
import { Bar, Button, Dialog, Person } from '../ui/kit';
import { WorldCanvas, type Speech } from '../world/WorldCanvas';
import { QuestLog } from './QuestLog';
import { Rescue } from './Rescue';

interface Props {
  office: OfficeData;
  team: Team;
  agents: AgentStatus[] | null;
  update: AppUpdateState;
  engineReady: boolean;
  onNotice(text: string, bad?: boolean): void;
  onEditTeam(): void;
  onOptions(): void;
  onHome(): void;
}

const MAX_GOAL = 8000;
const SLEEPY_AFTER_MS = 90_000;
const PARTY_MS = 6500;
const draftKey = (path: string): string => `draft:${path}`;

/** The newest state always wins, and a finished task keeps its place in the list. */
function merge(runs: RunSnapshot[], next: RunSnapshot): RunSnapshot[] {
  const index = runs.findIndex((run) => run.id === next.id);
  if (index < 0) return [next, ...runs];
  if ((runs[index].updatedAt ?? '') > (next.updatedAt ?? '')) return runs;
  return runs.map((run, at) => (at === index ? next : run));
}

export function Office({ office, team, agents, update, engineReady, onNotice, onEditTeam, onOptions, onHome }: Props): React.JSX.Element {
  const [runs, setRuns] = useState<RunSnapshot[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [goal, setGoal] = useState(() => localStorage.getItem(draftKey(office.path)) ?? '');
  const [sending, setSending] = useState(false);
  /** State only changes on the next draw, which is too late for a double Enter. */
  const sendingNow = useRef(false);
  const [selected, setSelected] = useState('');
  const [panel, setPanel] = useState<'log' | 'stop' | 'git' | 'rescue'>();
  const [result, setResult] = useState<string>();
  const [party, setParty] = useState(0);
  const [partying, setPartying] = useState(false);
  const [sleepy, setSleepy] = useState(false);
  const [speech, setSpeech] = useState<Speech[]>([]);
  const speechKey = useRef(0);
  const doing = useRef(new Map<string, { line: string; at: number }>());
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const say = useCallback((memberId: string, text: string, tone: Speech['tone'] = 'talk', seconds = 3.5): void => {
    speechKey.current += 1;
    const line = { memberId, text, tone, seconds, key: speechKey.current };
    setSpeech((lines) => [...lines.slice(-11), line]);
  }, []);

  // ---- Real task data -----------------------------------------------------
  const runsRef = useRef<RunSnapshot[]>([]);
  const receive = useCallback((next: RunSnapshot): void => {
    if (!next.team || next.projectPath.toLowerCase() !== office.path.toLowerCase()) return;
    const before = runsRef.current.find((run) => run.id === next.id);
    const after = merge(runsRef.current, next);
    if (after === runsRef.current) return;
    const earned = new Set(badgesOf(runsRef.current).filter((badge) => badge.earned).map((badge) => badge.id));
    runsRef.current = after;
    setRuns(after);
    if (!before) return;
    tellStory(before, next);
    for (const badge of badgesOf(after)) if (badge.earned && !earned.has(badge.id)) { play('badge'); onNotice(`Badge earned: ${badge.name}`); }
  }, [office.path]);

  /** Turn each real change into a line, a sound or a party. */
  function tellStory(before: RunSnapshot, after: RunSnapshot): void {
    const crew = after.team!;
    const work = workerStages(after);
    if (work.length > workerStages(before).length) {
      play('assign');
      const names = [...new Set(work.map((stage) => memberOf(crew, stage)?.name))].join(', ');
      say(ceoOf(crew).id, `${names}: you are up!`, 'talk', 5);
    }
    for (const stage of after.stages) {
      const owner = memberOf(crew, stage); const old = before.stages.find((candidate) => candidate.spec.id === stage.spec.id);
      if (!owner || old?.status === stage.status) continue;
      if (stage.status === 'routed' && owner.role !== 'ceo') say(owner.id, sayOne(ACCEPT));
      if (stage.status === 'passed' && owner.role !== 'ceo') say(owner.id, sayOne(FINISH));
      if (stage.status === 'retrying') say(owner.id, 'Let me fix that.', 'alert');
      if (stage.status === 'escalated') { play('stuck'); say(owner.id, 'I need help!', 'alert', 8); }
    }
    if (isOpen(before) && after.status === 'done') {
      play('done');
      // Let everyone walk back and cheer before the report covers part of the hall.
      setTimeout(() => setResult(after.id), 2200);
      setParty((count) => count + 1);
      setPartying(true);
    }
    if (before.status !== 'escalated' && after.status === 'escalated') setPanel('rescue');
  }

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const list = await tawny.listTasks(office.path);
      runsRef.current = list.reduceRight(merge, runsRef.current).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setRuns(runsRef.current);
      setLoaded(true);
    } catch (error) { onNotice(`Could not load the quest log. ${messageOf(error)}`, true); }
  }, [office.path, onNotice]);
  useEffect(() => tawny.onRun(receive), [receive]);
  // Also after the engine came back, in case an update was missed.
  useEffect(() => { if (engineReady) void refresh(); }, [engineReady, refresh]);

  const current = runs.find(isOpen);
  const busy = isBusy(current);

  useEffect(() => tawny.onActivity((activity: Activity) => {
    const run = runsRef.current.find((candidate) => candidate.id === activity.runId);
    const stage = run?.stages.find((candidate) => candidate.spec.id === activity.stageId);
    const owner = run?.team && stage ? memberOf(run.team, stage) : undefined;
    if (!owner) return;
    const line = activityLine(activity); const known = doing.current.get(owner.id); const now = Date.now();
    // CLIs can print hundreds of lines a second. One bubble every so often is plenty.
    if (known && (now - known.at < 1200 || (known.line === line && now - known.at < 3000))) return;
    doing.current.set(owner.id, { line, at: now });
    say(owner.id, line, 'work', 4);
  }), [say]);

  // ---- Mood of the room ---------------------------------------------------
  const crew = current?.team ?? team;
  const orders = useMemo(() => ordersFor(team, current, { party: partying, listening: Boolean(goal.trim()), sleepy }), [team, current, partying, goal, sleepy]);
  useEffect(() => {
    if (!partying) return undefined;
    const timer = setTimeout(() => setPartying(false), PARTY_MS);
    return () => clearTimeout(timer);
  }, [partying, party]);
  useEffect(() => {
    setSleepy(false);
    if (current) return undefined;
    const timer = setTimeout(() => setSleepy(true), SLEEPY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [current, goal, selected, party]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      const quiet = team.members.filter((member) => Date.now() - (doing.current.get(member.id)?.at ?? 0) > 6000);
      const member = quiet[Math.floor(Math.random() * quiet.length)];
      const line = member && quip(member.role, orders.get(member.id)?.mood ?? 'idle');
      if (line) say(member.id, line);
    }, 8000);
    return () => clearInterval(timer);
  }, [team, orders, say]);

  // ---- Giving a task ------------------------------------------------------
  useEffect(() => {
    const timer = setTimeout(() => { if (goal) localStorage.setItem(draftKey(office.path), goal); else localStorage.removeItem(draftKey(office.path)); }, 300);
    return () => clearTimeout(timer);
  }, [goal, office.path]);
  useEffect(() => { inputRef.current?.focus(); }, []);

  async function send(): Promise<void> {
    const text = goal.trim();
    if (!text || sendingNow.current || current) return;
    sendingNow.current = true;
    setSending(true);
    onNotice('');
    setResult(undefined);
    try {
      receive(await tawny.startTask(office.path, text));
      setGoal('');
      play('start');
      say(ceoOf(team).id, 'A task! To my office.', 'talk', 4);
    } catch (error) {
      const message = messageOf(error);
      play('error');
      if (/needs Git/.test(message)) setPanel('git');
      else { onNotice(message, true); void refresh(); }
    } finally { sendingNow.current = false; setSending(false); }
  }
  async function attempt(work: () => Promise<unknown>): Promise<boolean> {
    try { await work(); return true; }
    catch (error) { play('error'); onNotice(messageOf(error), true); return false; }
  }

  const person = team.members.find((member) => member.id === selected);
  const finished = result ? runs.find((run) => run.id === result) : undefined;
  const level = useMemo(() => progressOf(team.members.reduce((sum, member) => sum + memberProgress(member.id, runs).xp, 0) / 2), [team, runs]);
  const tokens = useMemo(() => tokenText(runs), [runs]);
  const waiting = current?.status === 'escalated';
  const hasUpdate = update.status === 'available' || update.status === 'downloaded';

  return (
    <main className="office">
      <WorldCanvas team={team} orders={orders} speech={speech} party={party} selected={selected} barTop={50} barBottom={148}
        onSelect={(id) => { if (id) play('click'); setSelected(id === selected ? '' : id); }} label={`${office.name} seen from above. ${headline(crew, current)}.`} />

      <header className="hud-top">
        <div className="hud-group">
          <Button tune="back" onClick={onHome}>Exit</Button>
          <div className="sign panel"><strong>{office.name}</strong><span>Office level {level.level}</span><Bar value={level.into} max={level.next} label="Office level progress" /></div>
        </div>
        <p className={`headline panel ${waiting ? 'alarm' : ''}`} role="status">{headline(crew, current)}</p>
        <div className="hud-group">
          <span className="tokens panel" title="Tokens the AI tools reported for this office. A plus means some tools did not say.">{tokens}</span>
          <Button onClick={() => setPanel(panel === 'log' ? undefined : 'log')} aria-expanded={panel === 'log'}>Quest log</Button>
          <Button disabled={Boolean(current)} title={current ? 'Wait until the task is finished' : undefined} onClick={onEditTeam}>Team</Button>
          <Button onClick={onOptions}>Options{hasUpdate && <em className="tag">Update</em>}</Button>
          <Button className="minimize" aria-label="Minimize" title="Minimize" onClick={() => tawny.minimize()}><i aria-hidden="true" /></Button>
        </div>
      </header>

      {person && <PersonCard key={person.id} team={team} memberId={person.id} runs={runs} mood={moodWord(orders.get(person.id)?.mood ?? 'idle')} doing={doing.current.get(person.id)?.line} agents={agents} right={(orders.get(person.id)?.spot === 'desk' && ['ceo', 'marketing'].includes(person.role))} onClose={() => setSelected('')} />}

      <footer className="dock">
        {finished && !current ? <Report run={finished} onOpen={(target) => void attempt(() => tawny.open({ runId: finished.id, target }))} onClose={() => { setResult(undefined); inputRef.current?.focus(); }} onLog={() => { setPanel('log'); }} /> : null}
        <ul className="hotbar" aria-label="Team">
          {team.members.map((member) => {
            const mood = orders.get(member.id)?.mood ?? 'idle'; const { level: rank } = memberProgress(member.id, runs);
            return (
              <li key={member.id}><button type="button" className={`slot ${mood}`} aria-pressed={selected === member.id} onClick={() => { play('click'); setSelected(selected === member.id ? '' : member.id); }}
                aria-label={`${member.name}, ${ROLE_PROFILES[member.role].title}, ${moodWord(mood)}, level ${rank}`}>
                <Person member={member} head size={2} pose={mood === 'asleep' ? 'sleep' : 'stand'} /><b>{rank}</b><small>{moodWord(mood)}</small>
              </button></li>
            );
          })}
        </ul>
        <form className="taskbox panel" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <label className="unseen" htmlFor="goal">Task for the team</label>
          <textarea id="goal" ref={inputRef} value={goal} maxLength={MAX_GOAL} rows={2} readOnly={Boolean(current)}
            placeholder={busy ? 'The team is working. Your next task goes here when they are done.' : waiting ? 'The team needs your answer first.' : `Write a task for ${ceoOf(team).name}. Enter sends it.`}
            onChange={(event) => setGoal(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
          {busy ? <Button look="danger" onClick={() => setPanel('stop')}>Stop</Button>
            : waiting ? <Button look="main" onClick={() => setPanel('rescue')}>Help</Button>
              : <Button look="main" type="submit" tune="click" disabled={!goal.trim() || sending || !engineReady || !loaded}>{sending ? 'Sending' : 'Go'}</Button>}
        </form>
      </footer>

      {panel === 'log' && <QuestLog runs={runs} loaded={loaded} onClose={() => setPanel(undefined)} attempt={attempt} />}
      {panel === 'rescue' && current?.status === 'escalated' && <Rescue run={current} agents={agents} attempt={attempt} onClose={() => setPanel(undefined)} onStop={() => setPanel('stop')} />}
      {panel === 'stop' && current && (
        <Dialog title="Stop the team?" onClose={() => setPanel(undefined)}>
          <p>Everyone puts down their work. Files they already changed stay as they are, and you can see them in your project folder.</p>
          <div className="row"><Button look="danger" onClick={() => { setPanel(undefined); void attempt(() => tawny.cancelTask(current.id)); }}>Stop the task</Button><Button tune="back" onClick={() => setPanel(undefined)}>Keep working</Button></div>
        </Dialog>
      )}
      {panel === 'git' && (
        <Dialog title="This folder needs Git" onClose={() => setPanel(undefined)}>
          <p>The team compares files before and after each job, and that needs Git. Tawny Orch can start Git here and add one empty commit. Your files are not changed.</p>
          <div className="row"><Button look="main" onClick={() => { setPanel(undefined); void attempt(() => tawny.prepareGit(office.path)).then((ok) => { if (ok) onNotice('Git is ready. Send the task again.'); }); }}>Start Git here</Button><Button tune="back" onClick={() => setPanel(undefined)}>Not now</Button></div>
        </Dialog>
      )}
    </main>
  );
}

function PersonCard({ team, memberId, runs, mood, doing, agents, right, onClose }: { team: Team; memberId: string; runs: RunSnapshot[]; mood: string; doing?: string; agents: AgentStatus[] | null; right: boolean; onClose(): void }): React.JSX.Element {
  const member = team.members.find((candidate) => candidate.id === memberId)!;
  const progress = memberProgress(memberId, runs);
  const tool = agents?.find((agent) => agent.id === member.agentId);
  const brain = { high: 'Big brain', normal: 'Medium brain', light: 'Small brain' }[member.brain];
  return (
    <aside className={`person-card panel ${right ? 'right' : ''}`} aria-label={member.name}>
      <Person member={member} size={4} pose={mood === 'Asleep' ? 'sleep' : 'stand'} />
      <div>
        <h2>{member.name}</h2><p>{ROLE_PROFILES[member.role].title}, level {progress.level}</p>
        <Bar value={progress.into} max={progress.next} label={`${member.name} level progress`} />
        <dl>
          <div><dt>Now</dt><dd>{mood === 'Working' && doing ? doing : mood}</dd></div>
          <div><dt>AI tool</dt><dd>{tool?.label ?? member.agentId}{tool && !tool.detected ? ' (not installed)' : ''}</dd></div>
          <div><dt>Model</dt><dd>{member.model || brain}</dd></div>
          <div><dt>Jobs done</dt><dd>{progress.done}</dd></div>
          <div><dt>Tokens</dt><dd>{shortCount(progress.tokens)}</dd></div>
        </dl>
      </div>
      <Button look="quiet" tune="back" aria-label="Close" onClick={onClose}>X</Button>
    </aside>
  );
}

/** The CEO reports back in a classic dialogue box. */
function Report({ run, onOpen, onClose, onLog }: { run: RunSnapshot; onOpen(target: 'report' | 'folder'): void; onClose(): void; onLog(): void }): React.JSX.Element {
  const crew = run.team!; const work = workerStages(run); const asleep = crew.members.length - 1 - new Set(work.map((stage) => stage.spec.assigneeId)).size;
  const files = new Set(run.stages.flatMap((stage) => stage.filesChanged ?? [])).size;
  return (
    <section className="report panel" aria-label="Report from the CEO">
      <Person member={ceoOf(crew)} size={5} pose="cheer" />
      <div className="report-text" tabIndex={0} role="group" aria-label="What was done">
        <h2>{ceoOf(crew).name}: {work.length ? 'All done, boss!' : 'I can answer that myself.'}</h2>
        {work.length ? work.map((stage) => <p key={stage.spec.id}><b>{memberOf(crew, stage)?.name}:</b> {stage.status === 'skipped' ? 'skipped this part.' : stage.summary || stage.spec.title}</p>) : <p className="answer">{run.stages[0]?.summary}</p>}
        <p className="hint">{files ? `${files} file${files === 1 ? '' : 's'} changed` : 'No files changed'}, {tokenText([run])}{asleep > 0 ? `, ${asleep} ${asleep === 1 ? 'person' : 'people'} slept through it` : ''}.</p>
      </div>
      <div className="column"><Button look="main" onClick={onClose}>Next task</Button><Button onClick={() => onOpen('folder')}>Open folder</Button><Button onClick={() => onOpen('report')}>Full report</Button><Button look="quiet" onClick={onLog}>Quest log</Button></div>
    </section>
  );
}
