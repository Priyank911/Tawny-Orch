import type { Team, TeamMember } from '../../shared/team';
import { DESKS, findPath, placeTeam, ROOMS, TILE, type Place, type Room, type RoomId, type Spot } from './map';
import type { Facing, Pose } from './people';

/** What a person should be doing. The game layer decides this from real task data. */
export type Mood = 'idle' | 'listen' | 'asleep' | 'think' | 'work' | 'wait' | 'stuck' | 'rest' | 'cheer';
export interface Order { spot: 'seat' | 'desk'; mood: Mood }

export interface Bubble { text: string; tone: 'talk' | 'work' | 'alert'; until: number }

export interface Actor {
  member: TeamMember;
  place: Place;
  order: Order;
  x: number;
  y: number;
  facing: Facing;
  seated: boolean;
  /** Pixels still to walk through, in order. */
  route: Array<{ x: number; y: number }>;
  walked: number;
  startsAt: number;
  phase: number;
  bubble?: Bubble;
}

export interface Confetti { x: number; y: number; vx: number; vy: number; color: number; life: number }

const WALK_SPEED = 62;
const middle = (spot: { x: number; y: number }): { x: number; y: number } => ({ x: spot.x * TILE + TILE / 2, y: spot.y * TILE + TILE - 2 });
const settled = (spot: Spot): { x: number; y: number } => ({ x: middle(spot).x + spot.dx, y: middle(spot).y });

/** Positions, walking and lights. No drawing and no task logic, so it can be tested alone. */
export class World {
  actors: Actor[] = [];
  confetti: Confetti[] = [];
  /** 0 is dark, 1 is fully lit. */
  lights = new Map<RoomId, number>(ROOMS.map((room) => [room.id, 0]));
  time = 0;

  constructor(private calm = false) {}

  /** `arrive` skips the walk, for the first look at an office where work is already going on. */
  setTeam(team: Team | null, orders: Map<string, Order>, arrive = false): void {
    const members = team?.members ?? [];
    const places = placeTeam(members);
    const before = new Map(this.actors.map((actor) => [actor.member.id, actor]));
    let queue = 0;
    this.actors = members.map((member, index) => {
      const place = places.get(member.id)!;
      const order = orders.get(member.id) ?? { spot: 'seat', mood: 'idle' };
      const spot = place[order.spot];
      const known = before.get(member.id);
      if (!known) {
        const at = settled(spot);
        return { member, place, order, ...at, facing: spot.facing, seated: true, route: [], walked: 0, startsAt: 0, phase: index * 1.7 };
      }
      const moves = known.place[known.order.spot].id !== spot.id;
      Object.assign(known, { member, place, order });
      if (moves && (arrive || this.calm)) Object.assign(known, settled(spot), { facing: spot.facing, seated: true, route: [] });
      // People get up one after another instead of all at once.
      else if (moves) this.send(known, spot, queue++ * 0.35);
      return known;
    });
  }

  private send(actor: Actor, spot: Spot, delay: number): void {
    const from = { x: Math.floor(actor.x / TILE), y: Math.floor((actor.y - 1) / TILE) };
    const tiles = findPath(from, spot);
    const leaving = actor.seated;
    actor.route = tiles.slice(1).map(middle);
    actor.route.push(settled(spot));
    actor.startsAt = this.time + (leaving ? delay : 0);
  }

  say(memberId: string, text: string, tone: Bubble['tone'], seconds: number): void {
    const actor = this.actors.find((candidate) => candidate.member.id === memberId);
    if (actor) actor.bubble = { text, tone, until: this.time + seconds };
  }

  celebrate(): void {
    if (this.calm) return;
    for (let index = 0; index < 90; index += 1) {
      this.confetti.push({
        x: 18.5 * TILE + (Math.random() - 0.5) * 60, y: 11 * TILE, vx: (Math.random() - 0.5) * 150, vy: -70 - Math.random() * 110,
        color: Math.floor(Math.random() * 6), life: 2 + Math.random() * 1.4
      });
    }
  }

  /** True while something moves and the picture needs every frame. */
  get busy(): boolean {
    return this.confetti.length > 0 || this.actors.some((actor) => actor.route.length > 0);
  }

  update(seconds: number): void {
    // After a pause (hidden window, sleeping laptop) continue calmly instead of jumping.
    const delta = Math.min(seconds, 0.1);
    this.time += delta;
    for (const actor of this.actors) {
      if (actor.bubble && actor.bubble.until < this.time) actor.bubble = undefined;
      this.walk(actor, delta);
    }
    for (const piece of this.confetti) {
      piece.life -= delta; piece.vy += 190 * delta; piece.x += piece.vx * delta; piece.y = Math.min(piece.y + piece.vy * delta, 15.6 * TILE);
      if (piece.y >= 15.6 * TILE) piece.vx = 0;
    }
    if (this.confetti.length) this.confetti = this.confetti.filter((piece) => piece.life > 0);
    for (const [room, level] of this.lights) {
      const target = this.lightTarget(room);
      this.lights.set(room, level + (target - level) * Math.min(1, delta * 3.5));
    }
  }

  private walk(actor: Actor, delta: number): void {
    if (!actor.route.length || this.time < actor.startsAt) return;
    actor.seated = false;
    let left = WALK_SPEED * delta;
    while (left > 0 && actor.route.length) {
      const next = actor.route[0];
      const dx = next.x - actor.x; const dy = next.y - actor.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 0.01) actor.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      const step = Math.min(left, distance);
      if (distance > 0) { actor.x += (dx / distance) * step; actor.y += (dy / distance) * step; }
      actor.walked += step;
      left -= Math.max(step, 0.0001);
      if (distance <= step + 0.0001) actor.route.shift();
    }
    if (actor.route.length) return;
    const spot = actor.place[actor.order.spot];
    Object.assign(actor, settled(spot), { facing: spot.facing, seated: true });
  }

  private lightTarget(room: RoomId): number {
    const here = this.actors.filter((actor) => roomOf(actor) === room);
    if (room === 'hall') return here.some((actor) => actor.order.mood !== 'asleep' || !actor.seated) ? 1 : 0.45;
    return here.length ? 1 : 0;
  }

  pose(actor: Actor): { pose: Pose; frame: number } {
    const beat = this.time + actor.phase;
    if (!actor.seated) return { pose: 'walk', frame: Math.floor(actor.walked / 7) % 4 };
    const { mood } = actor.order;
    if (mood === 'asleep') return { pose: 'sleep', frame: 0 };
    if (mood === 'cheer') return { pose: 'cheer', frame: this.calm ? 1 : Math.floor(beat * 5) % 2 };
    if ((mood === 'work' || mood === 'think') && actor.order.spot === 'desk') return { pose: 'type', frame: this.calm ? 0 : Math.floor(beat * 6) % 2 };
    // A short blink every few seconds. Frame 1 also spins the junior's propeller.
    return { pose: 'sit', frame: beat % 3.7 < 0.14 ? 3 : Math.floor(beat * 4) % 2 };
  }
}

export function roomOf(actor: Actor): RoomId {
  const x = Math.floor(actor.x / TILE); const y = Math.floor((actor.y - 1) / TILE);
  const room: Room | undefined = ROOMS.find((candidate) => x >= candidate.x && y >= candidate.y && x < candidate.x + candidate.width && y < candidate.y + candidate.height);
  return room?.id ?? 'hall';
}

export const deskOwner = (actors: Actor[], deskId: string): Actor | undefined =>
  actors.find((actor) => actor.seated && actor.order.spot === 'desk' && actor.place.desk.id === deskId);

export const allDesks = DESKS;
