import { DESKS, ROOMS, TILE, WORLD_HEIGHT, WORLD_WIDTH } from './map';
import { FEET, person, PERSON_WIDTH } from './people';
import { C, makeCanvas, noise, sprite } from './pixels';
import { furniture, paintBuilding, paintGarden, type Prop } from './scenery';
import { deskOwner, type Actor, type Bubble, type World } from './world';

/** Where the building sits on screen. All values are real screen pixels, except `left` and `top`. */
export interface View { width: number; height: number; scale: number; left: number; top: number }

/** Whole-number enlargement keeps every pixel square. Small windows may use half steps. */
export function fitView(width: number, height: number, barTop: number, barBottom: number, zoom = 0): View {
  const room = Math.max(80, height - barTop - barBottom);
  const raw = Math.min(width / (WORLD_WIDTH + 6), room / (WORLD_HEIGHT + 2));
  const scale = Math.max(1, (raw >= 3 ? Math.floor(raw) : Math.floor(raw * 2) / 2) + zoom);
  return {
    width, height, scale,
    left: Math.round((width / scale - WORLD_WIDTH) / 2),
    top: Math.round((barTop + (room - WORLD_HEIGHT * scale) / 2) / scale)
  };
}

/** 0 at noon, 1 at night, following the clock of this PC. */
function darkness(now: Date): number {
  const hour = now.getHours() + now.getMinutes() / 60;
  if (hour >= 8 && hour <= 17) return 0;
  if (hour > 17 && hour < 20.5) return (hour - 17) / 3.5;
  if (hour > 5.5 && hour < 8) return (8 - hour) / 2.5;
  return 1;
}

const owl = [0, 1, 2].map((wing) => sprite(18, 16, (paint) => {
  if (wing) { const y = wing === 1 ? 3 : 8; paint(1, y, 5, 3, C.tawnyDark); paint(12, y, 5, 3, C.tawnyDark); }
  paint(5, 3, 8, 11, C.tawny); paint(5, 2, 2, 2, C.tawnyDark); paint(11, 2, 2, 2, C.tawnyDark); paint(6, 9, 6, 5, C.cream); paint(7, 10, 1, 1, C.sand); paint(10, 11, 1, 1, C.sand);
  paint(5, 5, 3, 3, C.gold); paint(10, 5, 3, 3, C.gold); paint(6, 6, 1, 1, C.ink); paint(11, 6, 1, 1, C.ink); paint(8, 8, 2, 2, C.goldDark);
  if (!wing) { paint(4, 7, 1, 6, C.tawnyDark); paint(13, 7, 1, 6, C.tawnyDark); }
}, true));
const PERCHES = [[136, 12], [268, 196], [574, 106], [424, 12], [24, 188], [350, 96]];

const CONFETTI = [C.gold, C.red, C.blue, C.pink, C.green, C.tawny];
const CODE = [C.green, C.sky, C.pink, C.gold, C.stoneLight, C.teal];

export interface Scene { world: World; hovered: string; selected: string; names: boolean }

export class Renderer {
  private still?: HTMLCanvasElement;
  private stillKey = '';
  private readonly props: Prop[] = furniture();
  private perch = 0;
  private from = 0;
  private leftAt = 0;

  constructor(private readonly context: CanvasRenderingContext2D, private readonly calm: boolean) {}

  draw(view: View, scene: Scene): void {
    const { context } = this;
    const { world } = scene;
    const { scale } = view;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingEnabled = false;
    const still = this.background(view);
    context.drawImage(still, 0, 0, still.width * scale, still.height * scale);

    const originX = view.left * scale; const originY = view.top * scale;
    context.setTransform(scale, 0, 0, scale, originX, originY);
    // Moving things may sit between two art pixels, but always on a screen pixel.
    const snap = (value: number): number => Math.round(value * scale) / scale;

    const people = [...world.actors].sort((a, b) => a.y - b.y);
    let next = 0;
    const flush = (base: number): void => {
      while (next < people.length && people[next].y < base) this.drawPerson(world, people[next++], scene, snap);
    };
    for (const prop of this.props) { flush(prop.base); context.drawImage(prop.image, prop.x, prop.y); }
    flush(Infinity);
    this.screens(world);
    this.machines(world);
    this.lights(world);
    this.drawOwl(world, snap);
    for (const piece of world.confetti) { context.fillStyle = CONFETTI[piece.color]; context.fillRect(snap(piece.x), snap(piece.y), 2, 2); }
    for (const actor of people) this.signs(world, actor, snap);

    context.setTransform(1, 0, 0, 1, 0, 0);
    this.labels(view, scene, people);
  }

  /** Ground and walls never change, so they are painted once per window size and hour. */
  private background(view: View): HTMLCanvasElement {
    const width = Math.ceil(view.width / view.scale); const height = Math.ceil(view.height / view.scale);
    const dark = Math.round(darkness(new Date()) * 8) / 8;
    const key = `${width}x${height}:${view.left}:${view.top}:${dark}`;
    if (this.still && key === this.stillKey) return this.still;
    const [canvas, context] = makeCanvas(width, height);
    paintGarden(context, width, height, view.left, view.top);
    if (dark) {
      context.fillStyle = `rgba(28,20,72,${dark * 0.55})`; context.fillRect(0, 0, width, height);
      // Fireflies come out when the sun is gone.
      if (dark > 0.6) for (let index = 0; index < 60; index += 1) { context.fillStyle = 'rgba(255,226,130,0.85)'; context.fillRect(Math.floor(noise(index, 1, 9) * width), Math.floor(noise(index, 2, 9) * height), 1, 1); }
    }
    context.drawImage(paintBuilding(), view.left, view.top);
    this.still = canvas;
    this.stillKey = key;
    return canvas;
  }

  private drawPerson(world: World, actor: Actor, scene: Scene, snap: (value: number) => number): void {
    const { context } = this;
    const { pose, frame } = world.pose(actor);
    const x = snap(actor.x - PERSON_WIDTH / 2); const y = snap(actor.y - FEET);
    if (!actor.seated) { context.fillStyle = 'rgba(27,20,32,0.25)'; context.fillRect(x + 4, y + FEET - 1, 10, 2); }
    if (actor.member.id === scene.selected || actor.member.id === scene.hovered) {
      context.fillStyle = actor.member.id === scene.selected ? C.gold : C.white;
      const bob = this.calm ? 0 : Math.round(Math.sin(world.time * 5));
      for (let row = 0; row < 3; row += 1) context.fillRect(x + 6 + row, y - 7 + row + bob, 6 - row * 2, 1);
    }
    context.drawImage(person(actor.member.role, actor.member.look, pose, actor.facing, frame), x, y);
  }

  private screens(world: World): void {
    const { context } = this;
    for (const desk of DESKS.slice(1)) {
      const owner = deskOwner(world.actors, desk.id);
      const x = desk.x * TILE + desk.dx + 1; const y = desk.y * TILE - 28;
      if (!owner) continue;
      const { mood } = owner.order;
      context.fillStyle = mood === 'stuck' ? '#5a1f28' : '#16343f'; context.fillRect(x, y, 14, 9);
      if (mood === 'stuck') { context.fillStyle = C.red; context.fillRect(x + 6, y + 1, 2, 4); context.fillRect(x + 6, y + 6, 2, 2); continue; }
      if (mood !== 'work' && mood !== 'think') { context.fillStyle = C.sky; context.fillRect(x + 4 + (this.calm ? 0 : Math.floor(world.time * 2) % 3) * 2, y + 4, 2, 1); continue; }
      const roll = this.calm ? 0 : Math.floor(world.time * 4 + owner.phase * 3);
      for (let line = 0; line < 4; line += 1) {
        const seed = roll + line; const indent = Math.floor(noise(seed, 1) * 4);
        context.fillStyle = CODE[Math.floor(noise(seed, 2) * CODE.length)];
        context.fillRect(x + 1 + indent, y + 1 + line * 2, 2 + Math.floor(noise(seed, 3) * (9 - indent)), 1);
      }
    }
    const boss = deskOwner(world.actors, 'boss');
    if (boss && ['think', 'work'].includes(boss.order.mood)) { context.fillStyle = 'rgba(154,214,236,0.28)'; context.fillRect(83, 46, 13, 11); }
  }

  /** Blinking lamps on the server rack. They hurry when someone works. */
  private machines(world: World): void {
    const { context } = this;
    const pace = this.calm ? 0 : world.time * (world.actors.some((actor) => actor.order.mood === 'work') ? 9 : 2);
    for (let row = 0; row < 5; row += 1) for (let lamp = 0; lamp < 4; lamp += 1) {
      const lit = noise(row * 4 + lamp, Math.floor(pace + lamp * 0.3), 3);
      context.fillStyle = lit > 0.6 ? C.green : lit > 0.45 ? C.gold : '#3b3b55';
      context.fillRect(22 * TILE + 5 + lamp * 3, 7 * TILE - 40 + 7 + row * 6, 2, 1);
    }
  }

  private lights(world: World): void {
    const { context } = this;
    for (const room of ROOMS) {
      const level = world.lights.get(room.id) ?? 1;
      if (level > 0.985) continue;
      context.fillStyle = `rgba(22,14,44,${(1 - level) * 0.58})`;
      const wall = room.y === 2 ? 26 : room.id === 'hall' && room.y === 10 ? 0 : 12;
      context.fillRect(room.x * TILE, room.y * TILE - wall, room.width * TILE, room.height * TILE + wall);
    }
  }

  private drawOwl(world: World, snap: (value: number) => number): void {
    const { context } = this;
    const flight = 3.2;
    if (!this.calm && world.time - this.leftAt > 26) { this.leftAt = world.time; this.from = this.perch; this.perch = (this.perch + 1 + Math.floor(Math.random() * (PERCHES.length - 1))) % PERCHES.length; }
    const part = this.from === this.perch ? 1 : Math.min(1, (world.time - this.leftAt) / flight);
    const [ax, ay] = PERCHES[this.from]; const [bx, by] = PERCHES[this.perch];
    const ease = part * part * (3 - 2 * part);
    const x = ax + (bx - ax) * ease; const y = ay + (by - ay) * ease - Math.sin(part * Math.PI) * 34;
    const wing = part < 1 ? 1 + (Math.floor(world.time * 9) % 2) : 0;
    context.drawImage(owl[wing], snap(x - 9), snap(y - 15));
    if (!wing && world.time % 4.3 < 0.16) { context.fillStyle = C.tawnyDark; context.fillRect(snap(x - 9) + 5, snap(y - 15) + 5, 3, 3); context.fillRect(snap(x - 9) + 10, snap(y - 15) + 5, 3, 3); }
  }

  /** Snores and small signals above the head. */
  private signs(world: World, actor: Actor, snap: (value: number) => number): void {
    if (!actor.seated) return;
    const { context } = this;
    const { mood } = actor.order;
    if (mood === 'asleep') {
      for (let index = 0; index < 3; index += 1) {
        const life = this.calm ? (index + 1) / 4 : (world.time * 0.4 + actor.phase + index / 3) % 1;
        const size = index === 1 ? 3 : 4;
        const x = snap(actor.x + 6 + life * 7 + (this.calm ? 0 : Math.sin(life * 7) * 2)); const y = snap(actor.y - 24 - life * 15);
        context.globalAlpha = Math.min(1, (1 - life) * 2);
        for (const [color, shift] of [[C.ink, 1], [C.white, 0]] as const) {
          context.fillStyle = color;
          context.fillRect(x, y + shift, size, 1); context.fillRect(x, y + size + shift, size, 1);
          for (let step = 1; step < size; step += 1) context.fillRect(x + size - step - 1, y + step + shift, 1, 1);
        }
      }
      context.globalAlpha = 1;
    }
    if (mood === 'rest' || (mood === 'wait' && !actor.bubble)) {
      // A warm mug: this person is paid in coffee right now, not in tokens.
      const x = snap(actor.x + 9); const y = snap(actor.y - 15);
      context.fillStyle = C.ink; context.fillRect(x - 1, y - 1, 8, 7); context.fillStyle = C.white; context.fillRect(x, y, 5, 5); context.fillRect(x + 5, y + 1, 1, 3); context.fillStyle = C.oakDark; context.fillRect(x, y, 5, 1);
      const puff = this.calm ? 0 : Math.floor(world.time * 2 + actor.phase) % 3;
      context.fillStyle = 'rgba(255,250,240,0.8)'; context.fillRect(x + 1 + (puff % 2), y - 3 - puff, 1, 2);
    }
  }

  // -------------------------------------------------------------------------
  // Words. Drawn in screen pixels so the letters stay sharp.
  // -------------------------------------------------------------------------

  private labels(view: View, scene: Scene, people: Actor[]): void {
    const { context } = this;
    const size = Math.max(12, Math.round(view.scale * 5.4));
    context.font = `500 ${size}px "Tawny Digits", "Pixelify Sans", monospace`;
    context.textBaseline = 'alphabetic';
    // Any letter spacing turns off ligatures. This font draws "fi" like an A.
    context.letterSpacing = '0.01px';
    const place = (actor: Actor): [number, number] => [(view.left + actor.x) * view.scale, (view.top + actor.y) * view.scale];
    if (scene.names) {
      for (const actor of people) {
        const [x, y] = place(actor);
        const width = Math.ceil(context.measureText(actor.member.name).width);
        const strong = actor.member.id === scene.hovered || actor.member.id === scene.selected;
        const left = Math.round(x - width / 2); const top = Math.round(y + view.scale * 1.5);
        context.fillStyle = strong ? C.gold : 'rgba(27,20,32,0.72)'; context.fillRect(left - view.scale, top, width + view.scale * 2, size + 1);
        context.fillStyle = strong ? C.ink : C.white; context.fillText(actor.member.name, left, top + Math.round(size * 0.82));
      }
    }
    const taken: Array<[number, number, number, number]> = [];
    for (const actor of [...people].reverse()) if (actor.bubble) this.bubble(view, actor.bubble, ...place(actor), size, taken);
  }

  private bubble(view: View, bubble: Bubble, x: number, y: number, size: number, taken: Array<[number, number, number, number]>): void {
    const { context } = this;
    const unit = Math.max(1, Math.round(view.scale));
    const lines = wrap(context, bubble.text, size * 11);
    const width = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + unit * 6;
    const lineHeight = Math.round(size * 1.05);
    const height = lines.length * lineHeight + unit * 4;
    const left = Math.round(Math.max(unit, Math.min(view.width - width - unit, x - width / 2)));
    let top = Math.round(y - view.scale * 29 - height);
    // Neighbours talk above each other, never over each other.
    for (let tries = 0; tries < 6; tries += 1) {
      const clash = taken.find(([bx, by, bw, bh]) => left < bx + bw && left + width > bx && top < by + bh && top + height > by);
      if (!clash) break;
      top = clash[1] - height - unit * 2;
    }
    top = Math.max(unit, top);
    taken.push([left, top, width, height]);
    const fill = bubble.tone === 'alert' ? C.red : bubble.tone === 'work' ? C.night : C.white;
    const ink = bubble.tone === 'talk' ? C.ink : C.white;
    const box = (grow: number, color: string): void => {
      context.fillStyle = color;
      context.fillRect(left - grow + unit, top - grow, width + grow * 2 - unit * 2, height + grow * 2);
      context.fillRect(left - grow, top - grow + unit, width + grow * 2, height + grow * 2 - unit * 2);
    };
    box(unit, C.ink); box(0, fill);
    const tip = Math.round(Math.max(left + unit * 3, Math.min(left + width - unit * 5, x - unit)));
    context.fillStyle = C.ink; context.fillRect(tip - unit, top + height + unit, unit * 4, unit); context.fillRect(tip, top + height + unit * 2, unit * 2, unit);
    context.fillStyle = fill; context.fillRect(tip, top + height, unit * 2, unit * 2);
    context.fillStyle = ink;
    lines.forEach((line, index) => context.fillText(line, left + unit * 3, top + unit * 2 + Math.round(size * 0.82) + index * lineHeight));
  }
}

function wrap(context: CanvasRenderingContext2D, text: string, limit: number): string[] {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const line = lines[lines.length - 1];
    const joined = line ? `${line} ${word}` : word;
    if (!line || context.measureText(joined).width <= limit) lines[lines.length - 1] = joined;
    else if (lines.length < 3) lines.push(word);
    else { lines[lines.length - 1] = `${line}…`; break; }
  }
  return lines.map((line) => { let short = line; while (short.length > 2 && context.measureText(short).width > limit * 1.2) short = `${short.slice(0, -2)}…`; return short; });
}

/** Who is under the mouse, if anyone. */
export function hitTest(view: View, world: World, x: number, y: number): string {
  const wx = x / view.scale - view.left; const wy = y / view.scale - view.top;
  return [...world.actors].sort((a, b) => b.y - a.y)
    .find((actor) => Math.abs(wx - actor.x) < 10 && wy > actor.y - FEET - 1 && wy < actor.y + 7)?.member.id ?? '';
}
