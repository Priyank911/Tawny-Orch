import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { TeamMember } from '../../shared/team';
import { play, type Tune } from '../sound';
import { person, PERSON_HEIGHT, PERSON_WIDTH, type Pose } from '../world/people';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { look?: 'main' | 'plain' | 'danger' | 'quiet'; tune?: Tune }

export function Button({ look = 'plain', tune = 'click', className = '', onClick, ...rest }: ButtonProps): React.JSX.Element {
  return <button type="button" className={`button ${look} ${className}`} onClick={(event) => { play(tune); onClick?.(event); }} {...rest} />;
}

/** One person, drawn by the same code as the office. */
export function Person({ member, pose = 'stand', size = 3, head = false }: { member: Pick<TeamMember, 'role' | 'look'>; pose?: Pose; size?: number; head?: boolean }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = head ? 15 : PERSON_HEIGHT;
  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, PERSON_WIDTH, height);
    context.drawImage(person(member.role, member.look, pose, 'down', 0), 0, 0);
  }, [member.role, member.look, pose, height]);
  return <canvas ref={ref} className="person" width={PERSON_WIDTH} height={height} style={{ width: PERSON_WIDTH * size, height: height * size }} aria-hidden="true" />;
}

/** The browser's own dialog: it traps focus, closes on Escape and blocks what is behind it. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    play('open');
  }, []);
  return (
    <dialog ref={ref} className={`dialog panel ${wide ? 'wide' : ''}`} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}
      onMouseDown={(event) => { if (event.target === ref.current) onClose(); }}>
      <div className="dialog-body">
        <header className="dialog-head"><h2>{title}</h2><Button look="quiet" tune="back" aria-label="Close" onClick={onClose}>X</Button></header>
        {children}
      </div>
    </dialog>
  );
}

export function Bar({ value, max, label, tone = 'gold' }: { value: number; max: number; label: string; tone?: 'gold' | 'green' }): React.JSX.Element {
  const part = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return <div className={`bar ${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div>;
}

export const Loading = ({ children }: { children: ReactNode }): React.JSX.Element =>
  <p className="loading" role="status"><span className="spinner" aria-hidden="true"><i /><i /><i /></span>{children}</p>;
