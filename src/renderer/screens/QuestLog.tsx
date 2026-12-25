import { useState } from 'react';
import type { OpenTarget, RunSnapshot, StageRuntime } from '../../shared/contracts';
import { tawny } from '../bridge';
import { badgesOf, isOpen, memberOf, runWord, stageWord, tokenText, workerStages } from '../game/story';
import { play } from '../sound';
import { Button, Loading, Person } from '../ui/kit';

interface Props { runs: RunSnapshot[]; loaded: boolean; onClose(): void; attempt(work: () => Promise<unknown>): Promise<boolean> }

export function QuestLog({ runs, loaded, onClose, attempt }: Props): React.JSX.Element {
  const [tab, setTab] = useState<'tasks' | 'badges'>('tasks');
  const [opened, setOpened] = useState(runs[0]?.id ?? '');
  const badges = badgesOf(runs);
  return (
    <aside className="quest-log panel" aria-label="Quest log" onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <header>
        <div className="tabs"><Button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>Tasks</Button><Button aria-pressed={tab === 'badges'} onClick={() => setTab('badges')}>Badges {badges.filter((badge) => badge.earned).length}/{badges.length}</Button></div>
        <Button look="quiet" tune="back" aria-label="Close quest log" onClick={onClose}>X</Button>
      </header>
      {tab === 'badges' ? (
        <ul className="badges">{badges.map((badge) => <li key={badge.id} className={badge.earned ? 'earned' : ''}><i aria-hidden="true" /><div><b>{badge.name}</b><small>{badge.hint}</small></div><span className="unseen">{badge.earned ? 'Earned' : 'Not earned yet'}</span></li>)}</ul>
      ) : !loaded ? <Loading>Reading old quests</Loading> : !runs.length ? <p className="empty">No quests yet. Write the first one in the box below.</p> : (
        <ul className="quests">
          {runs.map((run) => {
            const open = opened === run.id;
            return (
              <li key={run.id} className={`quest ${run.status}`}>
                <button type="button" className="quest-head" aria-expanded={open} onClick={() => { play('click'); setOpened(open ? '' : run.id); }}>
                  <span className="quest-goal">{run.goal}</span><span className="chip">{runWord(run)}</span>
                </button>
                {open && <QuestDetail run={run} attempt={attempt} />}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function QuestDetail({ run, attempt }: { run: RunSnapshot; attempt: Props['attempt'] }): React.JSX.Element {
  const crew = run.team!;
  const open = (target: OpenTarget, stageId?: string): void => { void attempt(() => tawny.open({ runId: run.id, target, stageId })); };
  const has = (stage: StageRuntime, name: string): boolean => stage.artifacts.some((artifact) => artifact.name === name);
  const slept = crew.members.filter((member) => member.role !== 'ceo' && !run.stages.some((stage) => stage.spec.assigneeId === member.id));
  return (
    <div className="quest-detail">
      <p className="hint">{new Date(run.createdAt).toLocaleString()}, {tokenText([run])}</p>
      <ol>
        {run.stages.map((stage) => {
          const owner = memberOf(crew, stage);
          const failed = stage.gates.find((gate) => gate.result !== 'pass');
          return (
            <li key={stage.spec.id} className={`step ${stage.status}`}>
              {owner && <Person member={owner} head size={2} />}
              <div>
                <p><b>{owner?.name ?? 'Someone'}</b> <span className="chip">{stageWord(stage)}</span>{stage.attempt > 1 && <small> try {stage.attempt}</small>}</p>
                <p className="step-title">{stage.spec.title}</p>
                {stage.summary && <p className="step-text">{stage.summary}</p>}
                {stage.failureReason && stage.status !== 'passed' && <p className="bad">{stage.failureReason}</p>}
                {failed && stage.status !== 'passed' && !stage.failureReason && <p className="bad">{failed.reason}</p>}
                {!!stage.filesChanged?.length && <details><summary>{stage.filesChanged.length} file{stage.filesChanged.length === 1 ? '' : 's'} changed</summary><ul className="files">{stage.filesChanged.slice(0, 40).map((file) => <li key={file}>{file}</li>)}</ul></details>}
                {!isOpen(run) && (has(stage, 'agent_session_id') || has(stage, 'agent_session')) && <div className="row small">
                  {has(stage, 'agent_session_id') && <Button look="quiet" title="Opens this worker's chat in a terminal" onClick={() => void attempt(() => tawny.openSession({ runId: run.id, stageId: stage.spec.id }))}>Talk to {owner?.name}</Button>}
                  {has(stage, 'agent_session') && <Button look="quiet" onClick={() => open('session', stage.spec.id)}>Raw log</Button>}
                </div>}
              </div>
            </li>
          );
        })}
      </ol>
      {!isOpen(run) && workerStages(run).length > 0 && slept.length > 0 && <p className="hint">Slept: {slept.map((member) => member.name).join(', ')}</p>}
      {!isOpen(run) && <div className="row small"><Button onClick={() => open('report')}>Full report</Button><Button onClick={() => open('folder')}>Open folder</Button></div>}
    </div>
  );
}
