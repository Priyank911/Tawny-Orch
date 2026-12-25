import type { TeamMember, TeamRole } from '../../shared/team';
import type { Facing } from './people';

export const TILE = 16;
export const COLUMNS = 38;
export const ROWS = 17;
export const WORLD_WIDTH = COLUMNS * TILE;
export const WORLD_HEIGHT = ROWS * TILE;

export type RoomId = 'boss' | 'dev' | 'studio' | 'market' | 'lab' | 'hall';
export interface Room { id: RoomId; label: string; x: number; y: number; width: number; height: number }

/** Floor area of each room in tiles. Everything else inside the building is wall. */
export const ROOMS: Room[] = [
  { id: 'boss', label: 'Head office', x: 1, y: 2, width: 9, height: 5 },
  { id: 'dev', label: 'Dev cave', x: 11, y: 2, width: 15, height: 5 },
  { id: 'studio', label: 'Design studio', x: 27, y: 2, width: 10, height: 5 },
  { id: 'hall', label: 'Hall', x: 1, y: 8, width: 36, height: 2 },
  { id: 'hall', label: 'Hall', x: 11, y: 10, width: 15, height: 6 },
  { id: 'market', label: 'Marketing', x: 1, y: 11, width: 9, height: 5 },
  { id: 'lab', label: 'Test lab', x: 27, y: 11, width: 10, height: 5 }
];

/** Openings in the walls, in tiles. */
export const DOORS = [
  { x: 5, y: 7, width: 2 }, { x: 17, y: 7, width: 3 }, { x: 31, y: 7, width: 2 },
  { x: 5, y: 10, width: 2 }, { x: 31, y: 10, width: 2 }
];

export interface Spot {
  id: string;
  room: RoomId;
  /** Tile used for walking there. */
  x: number;
  y: number;
  /** Extra pixels from the middle of the tile, applied when sitting down. */
  dx: number;
  facing: Facing;
}

export const DESKS: Spot[] = [
  { id: 'boss', room: 'boss', x: 5, y: 3, dx: 0, facing: 'down' },
  { id: 'dev-1', room: 'dev', x: 12, y: 3, dx: 8, facing: 'up' },
  { id: 'dev-2', room: 'dev', x: 16, y: 3, dx: 8, facing: 'up' },
  { id: 'dev-3', room: 'dev', x: 20, y: 3, dx: 8, facing: 'up' },
  { id: 'dev-4', room: 'dev', x: 23, y: 3, dx: 8, facing: 'up' },
  { id: 'studio-1', room: 'studio', x: 28, y: 3, dx: 8, facing: 'up' },
  { id: 'studio-2', room: 'studio', x: 32, y: 3, dx: 8, facing: 'up' },
  { id: 'market-1', room: 'market', x: 2, y: 12, dx: 8, facing: 'up' },
  { id: 'market-2', room: 'market', x: 7, y: 12, dx: 8, facing: 'up' },
  { id: 'lab-1', room: 'lab', x: 28, y: 12, dx: 8, facing: 'up' },
  { id: 'lab-2', room: 'lab', x: 34, y: 12, dx: 8, facing: 'up' }
];

export const SEATS: Spot[] = [
  { id: 'seat-boss', room: 'hall', x: 18, y: 10, dx: 0, facing: 'down' },
  { id: 'seat-1', room: 'hall', x: 16, y: 10, dx: 0, facing: 'down' },
  { id: 'seat-2', room: 'hall', x: 20, y: 10, dx: 0, facing: 'down' },
  { id: 'seat-3', room: 'hall', x: 12, y: 12, dx: 0, facing: 'right' },
  { id: 'seat-4', room: 'hall', x: 24, y: 12, dx: 0, facing: 'left' },
  { id: 'seat-5', room: 'hall', x: 14, y: 10, dx: 0, facing: 'down' },
  { id: 'seat-6', room: 'hall', x: 22, y: 10, dx: 0, facing: 'down' },
  { id: 'seat-7', room: 'hall', x: 12, y: 14, dx: 0, facing: 'right' },
  { id: 'seat-8', room: 'hall', x: 24, y: 14, dx: 0, facing: 'left' }
];

/** Tiles covered by furniture, as x, y, width, height. */
export const FURNITURE_TILES: Array<[number, number, number, number]> = [
  // Head office
  [4, 4, 3, 1], [1, 2, 2, 1], [8, 2, 2, 1], [1, 6, 1, 1], [9, 6, 1, 1],
  // Dev cave
  [12, 2, 2, 1], [16, 2, 2, 1], [20, 2, 2, 1], [23, 2, 2, 1], [11, 6, 2, 1], [25, 6, 1, 1], [22, 6, 2, 1],
  // Design studio
  [28, 2, 2, 1], [32, 2, 2, 1], [35, 3, 1, 1], [27, 6, 1, 1], [34, 6, 3, 1],
  // Hall
  [1, 8, 1, 1], [36, 8, 1, 1], [35, 8, 1, 1], [16, 12, 5, 2], [11, 15, 1, 1], [25, 15, 1, 1], [11, 10, 1, 1], [25, 10, 1, 1],
  // Marketing
  [2, 11, 2, 1], [7, 11, 2, 1], [1, 15, 2, 1], [9, 15, 1, 1], [5, 14, 2, 1],
  // Test lab
  [28, 11, 2, 1], [34, 11, 2, 1], [27, 15, 3, 1], [36, 15, 1, 1], [32, 14, 2, 1]
];

const inside = (x: number, y: number, box: { x: number; y: number; width: number; height: number }): boolean =>
  x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height;

export const isFloor = (x: number, y: number): boolean =>
  ROOMS.some((room) => inside(x, y, room)) || DOORS.some((door) => inside(x, y, { ...door, height: 1 }));

const blocked = new Set<number>();
for (const [x, y, width, height] of FURNITURE_TILES) {
  for (let row = y; row < y + height; row += 1) for (let column = x; column < x + width; column += 1) blocked.add(row * COLUMNS + column);
}
for (const spot of [...DESKS, ...SEATS]) blocked.add(spot.y * COLUMNS + spot.x);

export const isWalkable = (x: number, y: number): boolean => isFloor(x, y) && !blocked.has(y * COLUMNS + x);

const HOME: Record<TeamRole, RoomId> = {
  ceo: 'boss', senior: 'dev', junior: 'dev', backend: 'dev', frontend: 'studio', marketing: 'market', qa: 'lab', research: 'lab'
};
const OVERFLOW: RoomId[] = ['dev', 'studio', 'lab', 'market'];

export interface Place { desk: Spot; seat: Spot }

/** Everyone gets their own desk and hall seat, whatever the mix of roles. */
export function placeTeam(members: Pick<TeamMember, 'id' | 'role'>[]): Map<string, Place> {
  const desks = DESKS.slice(1);
  const seats = SEATS.slice(1);
  const places = new Map<string, Place>();
  for (const member of members) {
    if (member.role === 'ceo') { places.set(member.id, { desk: DESKS[0], seat: SEATS[0] }); continue; }
    const order = [HOME[member.role], ...OVERFLOW];
    const desk = order.flatMap((room) => desks.filter((candidate) => candidate.room === room))[0] ?? DESKS[1];
    const seat = seats.shift() ?? SEATS[1];
    desks.splice(desks.indexOf(desk), 1);
    places.set(member.id, { desk, seat });
  }
  return places;
}

export interface Tile { x: number; y: number }

/**
 * Shortest walk between two tiles. Turning costs a little, so people take
 * straight, natural lines. The first and last tile may be a chair.
 */
export function findPath(from: Tile, to: Tile): Tile[] {
  const steps: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const key = (tile: Tile, direction: number): number => (tile.y * COLUMNS + tile.x) * 5 + direction;
  const goal = (tile: Tile): boolean => tile.x === to.x && tile.y === to.y;
  const open: Array<{ tile: Tile; direction: number; cost: number; guess: number }> = [{ tile: from, direction: 4, cost: 0, guess: 0 }];
  const best = new Map<number, number>([[key(from, 4), 0]]);
  const cameFrom = new Map<number, { key: number; tile: Tile }>();
  while (open.length) {
    let next = 0;
    for (let index = 1; index < open.length; index += 1) if (open[index].guess < open[next].guess) next = index;
    const [current] = open.splice(next, 1);
    let at = key(current.tile, current.direction);
    if (goal(current.tile)) {
      const path: Tile[] = [current.tile];
      for (let step = cameFrom.get(at); step; step = cameFrom.get(at)) { path.unshift(step.tile); at = step.key; }
      return path;
    }
    steps.forEach(([dx, dy], direction) => {
      const tile = { x: current.tile.x + dx, y: current.tile.y + dy };
      if (!goal(tile) && !isWalkable(tile.x, tile.y)) return;
      const cost = current.cost + 1 + (current.direction !== 4 && current.direction !== direction ? 0.4 : 0);
      const id = key(tile, direction);
      if (cost >= (best.get(id) ?? Infinity)) return;
      best.set(id, cost);
      cameFrom.set(id, { key: at, tile: current.tile });
      open.push({ tile, direction, cost, guess: cost + Math.abs(tile.x - to.x) + Math.abs(tile.y - to.y) });
    });
  }
  return [];
}
