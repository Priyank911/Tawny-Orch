import { useEffect, useState } from 'react';
import type { AgentStatus, RunSnapshot } from '../../shared/contracts';
import { tawny } from '../bridge';
import { memberOf, plainReason } from '../game/story';
import { Button, Dialog, Person } from '../ui/kit';

interface Props { run: RunSnapshot; agents: AgentStatus[] | null; attempt(work: () => Promise<unknown>): Promise<boolean>; onClose(): void; onStop(): void }

/** Someone is stuck and only a person can decide what happens next. */
export function Rescue({ run, agents, attempt, onClose, onStop }: Props): React.JSX.Element | null {
  const stage = run.stages.find((candidate) => candidate.status === 'escalated' || candidate.status === 'failed');
  const [helper, setHelper] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => { if (!stage) onClose(); }, [stage, onClose]);
  if (!stage || !run.team) return null;
  const owner = memberOf(run.team, stage);
  const usual = stage.agentId ?? stage.spec.agentId ?? owner?.agentId ?? '';
  const others = (agents ?? []).filter((agent) => agent.detected && agent.family !== 'human' && agent.id !== usual && agent.roles.includes(stage.spec.role));
  const choice = helper || others[0]?.id || '';
  const waiting = run.stages.filter((candidate) => candidate.spec.dependsOn?.includes(stage.spec.id)).length;
  const decide = async (action: 'retry' | 'skip', agentId?: string): Promise<void> => {
    setSending(true);
    if (await attempt(() => tawny.decide({ runId: run.id, stageId: stage.spec.id, action, agentId }))) onClose();
    setSending(false);
  };
  return (
    <Dialog title={`${owner?.name ?? 'Someone'} is stuck`} onClose={onClose}>
      <div className="rescue">
        {owner && <Person member={owner} size={5} />}
        <div><p><b>{stage.spec.title}</b></p><p className="bad reason">{plainReason(stage, (id) => agents?.find((agent) => agent.id === id)?.label ?? id)}</p></div>
      </div>
      <div className="choices">
        <Button look="main" disabled={sending} onClick={() => void decide('retry', usual || undefined)}>Try again</Button>
        {others.length > 0 && <div className="row"><Button disabled={sending} onClick={() => void decide('retry', choice)}>Use another AI</Button>
          <select aria-label="AI tool that takes over" value={choice} onChange={(event) => setHelper(event.target.value)}>{others.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}</select></div>}
        <Button disabled={sending} onClick={() => void decide('skip')}>Skip this part</Button>
        <Button look="danger" disabled={sending} onClick={onStop}>Stop the task</Button>
      </div>
      {waiting > 0 && <p className="hint">{waiting} other {waiting === 1 ? 'job waits' : 'jobs wait'} for this one.</p>}
    </Dialog>
  );
}
