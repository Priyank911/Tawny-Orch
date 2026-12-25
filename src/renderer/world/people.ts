import type { TeamRole } from '../../shared/team';
import { C, sprite, type Paint } from './pixels';

export type Facing = 'down' | 'up' | 'left' | 'right';
export type Pose = 'stand' | 'walk' | 'sit' | 'sleep' | 'type' | 'cheer';

/** Every person is drawn on this grid, with the feet on row 26. */
export const PERSON_WIDTH = 18;
export const PERSON_HEIGHT = 28;
export const FEET = 26;

const SKINS = ['#f6cfa4', '#c98a5b', '#8d5a3b', '#fbdcc0', '#e3ac78', '#6b4130'];
const HAIRS = ['#c2571f', '#3a2a2c', '#6b4527', '#e6c067', '#8f8a99', '#a33a3a', '#2f3f66', '#d9d3dd'];

interface Outfit { shirt: string; shade: string; pants: string }
const OUTFITS: Record<TeamRole, Outfit> = {
  ceo: { shirt: '#3b3357', shade: '#2b2541', pants: '#241f36' },
  senior: { shirt: '#3f7a5d', shade: '#2f5c49', pants: '#3a3f58' },
  junior: { shirt: '#f0c648', shade: '#c99a2c', pants: '#4a6fa5' },
  frontend: { shirt: '#8b5fbf', shade: '#694395', pants: '#33354f' },
  backend: { shirt: '#4a8fc0', shade: '#33648f', pants: '#4b3a3a' },
  marketing: { shirt: '#e9739a', shade: '#b94f78', pants: '#f2e3cf' },
  qa: { shirt: '#b98a4e', shade: '#8a6335', pants: '#47524a' },
  research: { shirt: '#f4f1ea', shade: '#cfcad3', pants: '#3f5b73' }
};
export const roleColor = (role: TeamRole): string => OUTFITS[role].shirt;

function hair(paint: Paint, style: number, color: string, facing: Facing, hat: boolean): void {
  const side = facing === 'right';
  if (facing === 'up') {
    paint(4, 5, 10, 9, color); paint(3, 6, 12, 6, color);
    if (style === 1) paint(3, 6, 12, 11, color);
    if (style === 4) paint(2, 5, 14, 8, color);
  } else if (side) {
    paint(4, 5, 10, 3, color); paint(4, 6, 4, 6, color);
    if (style === 1) paint(3, 6, 4, 11, color);
    if (style === 4) { paint(3, 4, 11, 4, color); paint(2, 6, 5, 7, color); }
  } else {
    paint(4, 5, 10, 3, color); paint(3, 6, 1, 4, color); paint(14, 6, 1, 4, color);
    paint(4, 8, 2, 1, color); paint(9, 8, 4, 1, color);
    if (style === 1) { paint(3, 6, 1, 10, color); paint(14, 6, 1, 10, color); paint(4, 13, 1, 3, color); paint(13, 13, 1, 3, color); }
    if (style === 4) { paint(3, 4, 12, 4, color); paint(2, 6, 2, 6, color); paint(14, 6, 2, 6, color); }
  }
  if (hat) return;
  if (style === 2) for (const x of [4, 8, 12]) paint(x, 3, 2, 2, color);
  if (style === 3) paint(side ? 3 : 7, 2, 4, 4, color);
}

function hat(paint: Paint, role: TeamRole, facing: Facing, frame: number): void {
  const front = facing === 'down';
  const side = facing === 'right';
  if (role === 'ceo') {
    paint(4, 3, 10, 3, C.gold); paint(4, 5, 10, 1, C.goldDark);
    paint(4, 1, 1, 2, C.gold); paint(8, 0, 2, 3, C.gold); paint(13, 1, 1, 2, C.gold);
    if (front) paint(8, 3, 2, 2, C.red);
  } else if (role === 'junior') {
    paint(4, 3, 10, 3, C.red); paint(7, 3, 4, 3, C.blue); paint(8, 2, 2, 1, C.gold);
    if (frame % 2) paint(4, 1, 10, 1, C.sky); else paint(7, 1, 4, 1, C.sky);
    if (front) paint(4, 6, 10, 1, C.blueDark);
    if (side) paint(11, 6, 5, 1, C.blueDark);
  } else if (role === 'frontend') {
    paint(3, 4, 11, 2, C.red); paint(4, 3, 9, 1, C.red); paint(9, 2, 1, 1, C.redDark); paint(3, 5, 11, 1, C.redDark);
  } else if (role === 'backend') {
    paint(4, 3, 10, 1, C.slate); paint(3, 4, 1, 4, C.slate); paint(14, 4, 1, 4, C.slate);
    if (side) paint(6, 8, 3, 4, C.tawny);
    else { paint(2, 8, 2, 4, C.tawny); paint(14, 8, 2, 4, C.tawny); }
  } else if (role === 'marketing') {
    paint(4, 4, 10, 2, C.white); paint(4, 5, 10, 1, C.pink);
    if (front) paint(3, 6, 12, 1, C.pinkDark);
    if (side) paint(9, 6, 7, 1, C.pinkDark);
  } else if (role === 'qa') {
    paint(4, 3, 10, 3, '#8a5a34'); paint(6, 3, 2, 3, '#a87444'); paint(11, 3, 2, 3, '#a87444'); paint(8, 2, 2, 1, C.red);
    paint(3, 5, 1, 5, '#6d4527'); paint(14, 5, 1, 5, side ? 'transparent' : '#6d4527');
    if (front) paint(4, 6, 10, 1, '#6d4527');
  }
}

function face(paint: Paint, role: TeamRole, hairColor: string, side: boolean, asleep: boolean, happy: boolean): void {
  const eyes = side ? [11] : [6, 11];
  if (role === 'senior') {
    if (side) paint(9, 11, 5, 3, hairColor);
    else { paint(4, 11, 10, 3, hairColor); paint(3, 9, 1, 3, hairColor); paint(14, 9, 1, 3, hairColor); }
  } else for (const x of side ? [12] : [5, 12]) paint(x, 11, 1, 1, '#ea9a80');
  if (asleep) for (const x of eyes) paint(side ? x - 1 : x - 1, 10, 3, 1, C.ink);
  else for (const x of eyes) paint(x, 9, 1, 2, C.ink);
  if ((role === 'senior' || role === 'research') && !asleep) {
    for (const x of eyes) { paint(x - 1, 8, 3, 1, C.slate); paint(x - 1, 11, 3, 1, C.slate); paint(x + 1, 9, 1, 2, C.slate); paint(x - 1, 9, 1, 2, C.slate); }
    if (!side) paint(8, 9, 2, 1, C.slate);
  }
  if (side) paint(12, 12, 2, 1, '#9c4a3c');
  else if (happy) { paint(7, 12, 4, 1, '#9c4a3c'); paint(8, 13, 2, 1, '#9c4a3c'); } else paint(8, 12, 2, 1, '#9c4a3c');
}

function torso(paint: Paint, role: TeamRole, facing: Facing, outfit: Outfit): void {
  if (facing === 'right') { paint(6, 14, 7, 7, outfit.shirt); paint(6, 20, 7, 1, outfit.shade); return; }
  paint(5, 14, 8, 7, outfit.shirt); paint(5, 20, 8, 1, outfit.shade);
  if (facing === 'up') return;
  if (role === 'ceo') { paint(7, 14, 4, 3, C.white); paint(8, 14, 2, 5, C.red); }
  if (role === 'senior') { paint(6, 18, 6, 2, outfit.shade); paint(7, 14, 1, 2, C.cream); paint(10, 14, 1, 2, C.cream); }
  if (role === 'junior') paint(8, 15, 2, 3, C.red);
  if (role === 'frontend') { paint(5, 14, 8, 1, C.gold); paint(6, 17, 1, 1, C.sky); paint(10, 18, 1, 1, C.pink); }
  if (role === 'marketing') { paint(8, 14, 2, 6, C.white); paint(6, 16, 1, 1, C.gold); }
  if (role === 'qa') { paint(8, 14, 2, 3, C.cream); paint(6, 18, 2, 2, outfit.shade); }
  if (role === 'research') { paint(8, 14, 2, 6, C.teal); paint(6, 17, 1, 2, C.blue); }
}

function draw(paint: Paint, role: TeamRole, look: number, pose: Pose, facing: Facing, frame: number): void {
  const outfit = OUTFITS[role];
  const skin = SKINS[look % SKINS.length];
  const hairColor = HAIRS[(look * 3) % HAIRS.length];
  const style = (look * 7 + Math.floor(look / 5)) % 5;
  const side = facing === 'right';
  const seated = pose === 'sit' || pose === 'sleep' || pose === 'type';
  const step = pose === 'walk' ? frame % 4 : 0;
  const drop = seated ? 2 : pose === 'cheer' ? -(frame % 2) * 2 : step % 2 ? -1 : 0;
  const body: Paint = (x, y, width, height, color) => paint(x, y + drop, width, height, color);
  const nod = pose === 'sleep' ? 1 : 0;
  const head: Paint = (x, y, width, height, color) => paint(x + (side ? nod : 0), y + drop + nod, width, height, color);

  // Legs first, so the body overlaps them.
  if (seated && side) { paint(7, 21, 7, 3, outfit.pants); paint(12, 23, 2, 2, outfit.pants); paint(12, 25, 3, 1, C.bark); }
  else if (seated) { paint(5, 22, 8, 2, outfit.pants); for (const x of [5, 10]) { paint(x, 24, 3, 1, outfit.pants); paint(x, 25, 3, 1, C.bark); } }
  else if (side) {
    const [front, back] = [[8, 6], [11, 4], [8, 6], [9, 5]][step];
    paint(back, 21, 3, step === 1 ? 3 : 4, outfit.pants); paint(back, step === 1 ? 24 : 25, 4, 1, C.bark);
    paint(front, 21, 3, step === 3 ? 3 : 4, outfit.pants); paint(front, step === 3 ? 24 : 25, 4, 1, C.bark);
  } else {
    for (const [x, lifted] of [[5, step === 1], [10, step === 3]] as const) {
      const bottom = (lifted ? 23 : 25) + (pose === 'cheer' ? drop : 0);
      paint(x, 21 + Math.min(0, drop), 3, bottom - 21 - Math.min(0, drop), outfit.pants); paint(x, bottom, 3, 1, C.bark);
    }
  }

  torso(body, role, facing, outfit);
  const swing = [0, 1, 0, -1][step];
  if (pose === 'cheer') for (const x of [2, 14]) { body(x, 8, 2, 7, outfit.shade); body(x, 6, 2, 2, skin); }
  else if (side) {
    if (pose === 'type') { body(8, 16, 5, 2, outfit.shade); body(13, 16 - (frame % 2), 2, 2, skin); }
    else { body(8 - swing * 2, 14, 3, 5, outfit.shade); body(8 - swing * 2, 19, 3, 2, skin); }
  } else if (pose === 'type') {
    body(3, 14, 2, 3 + (frame % 2), outfit.shade); body(13, 14, 2, 4 - (frame % 2), outfit.shade);
    if (facing === 'down') { body(4, 17 + (frame % 2), 2, 2, skin); body(12, 18 - (frame % 2), 2, 2, skin); }
  } else {
    body(3, 14 + swing, 2, 5, outfit.shade); body(3, 19 + swing, 2, 2, skin);
    body(13, 14 - swing, 2, 5, outfit.shade); body(13, 19 - swing, 2, 2, skin);
  }

  if (side) { head(5, 6, 9, 8, skin); head(14, 10, 1, 1, skin); } else head(4, 6, 10, 8, skin);
  const hatted = role !== 'senior' && role !== 'research' && role !== 'backend';
  hair(head, style, hairColor, facing, hatted);
  if (facing !== 'up') face(head, role, hairColor, side, pose === 'sleep' || (pose === 'sit' && frame === 3), pose === 'cheer');
  hat(head, role, facing, pose === 'sleep' ? 0 : frame);
}

const cache = new Map<string, HTMLCanvasElement>();

export function person(role: TeamRole, look: number, pose: Pose, facing: Facing, frame = 0): HTMLCanvasElement {
  const key = `${role}:${look}:${pose}:${facing}:${frame}`;
  const known = cache.get(key);
  if (known) return known;
  // Shuffling looks in the team room must not grow this forever.
  if (cache.size > 900) cache.clear();
  const made = sprite(PERSON_WIDTH, PERSON_HEIGHT, (paint, context) => {
    if (facing === 'left') { context.translate(PERSON_WIDTH, 0); context.scale(-1, 1); }
    draw(paint, role, look, pose, facing === 'left' ? 'right' : facing, frame);
    context.setTransform(1, 0, 0, 1, 0, 0);
  }, true);
  cache.set(key, made);
  return made;
}
