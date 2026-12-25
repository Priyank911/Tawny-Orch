import type { TeamRole } from '../../shared/team';
import type { Mood } from '../world/world';

const BY_ROLE: Record<TeamRole, string[]> = {
  ceo: ['Synergy! ...what is synergy?', 'I believe in you. Mostly.', 'This meeting could be a nap.'],
  senior: ['Who wrote this? Oh. Me.', 'It works in my head.', 'I have seen things. In PHP.'],
  junior: ['Is main the test branch?', 'I read half the docs!', 'What does this lever do?'],
  frontend: ['One more pixel to the left.', 'Centering a div. Pray for me.', 'This needs a rounder corner.'],
  backend: ['Have you tried a queue?', 'The server is fine. Probably.', 'It is always DNS.'],
  marketing: ['Can we call it revolutionary?', 'More sparkle!', 'I made a logo for the logo.'],
  qa: ['I typed an emoji. It died.', 'Works? Suspicious.', 'I ordered -1 coffees.'],
  research: ['Source: I looked twice.', 'Fascinating. Nobody asked.', 'I have 40 tabs open.']
};
const BY_MOOD: Partial<Record<Mood, string[]>> = {
  idle: ['So... nice carpet.', 'Who took the pink donut?', 'Any tasks? Asking for a friend.', 'I can see the owl blinking.', 'Your move, king of the table.'],
  listen: ['Ooh, a task!', 'Pick me! Or not.', 'Taking notes.', 'Shh, the boss is reading.'],
  wait: ['Ready when they are.', 'Warming up my fingers.', 'Coffee first.'],
  rest: ['Delegating is hard work.', 'Looking busy.', 'I sign things now.'],
  stuck: ['A little help?', 'I need an adult.', 'It is not a bug, it is a cry for help.'],
  think: ['Hmm.', 'Who is best for this?', 'I have a plan. Half a plan.']
};

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

/** Nothing to say while asleep. That is the point of being asleep. */
export function quip(role: TeamRole, mood: Mood): string | undefined {
  if (mood === 'asleep' || mood === 'cheer') return undefined;
  const lines = mood === 'work' ? BY_ROLE[role] : [...(BY_MOOD[mood] ?? []), ...(mood === 'idle' ? BY_ROLE[role] : [])];
  return lines.length ? pick(lines) : undefined;
}

export const ACCEPT = ['On it!', 'Finally, my moment.', 'Consider it done.', 'Leave it to me.'];
export const FINISH = ['Done! Nap time.', 'Shipped it.', 'Nailed it.', 'And that is how it is done.'];
export const sayOne = (lines: string[]): string => pick(lines);
