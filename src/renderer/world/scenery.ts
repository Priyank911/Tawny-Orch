import { COLUMNS, DESKS, DOORS, isFloor, ROOMS, ROWS, SEATS, TILE, WORLD_HEIGHT, WORLD_WIDTH, type Room } from './map';
import { C, makeCanvas, noise, painter, sprite, type Paint } from './pixels';

/** A piece of furniture that people can walk in front of or behind. */
export interface Prop { image: HTMLCanvasElement; x: number; y: number; base: number }

const CAP = '#4a3340';
const CAP_LIGHT = '#644757';
const PLASTER: Record<Room['id'], [string, string]> = {
  boss: ['#8f4a4d', C.oakDark], dev: ['#55698a', C.slate], studio: ['#e6b9a0', C.plank],
  market: ['#dc93a6', C.plank], lab: ['#a9cfc8', C.stoneDark], hall: ['#ecd2a0', C.oak]
};

// ---------------------------------------------------------------------------
// Garden
// ---------------------------------------------------------------------------

function grass(paint: Paint, columns: number, rows: number, left: number, top: number): void {
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = column * TILE - left; const y = row * TILE - top;
      const tx = column - Math.floor(left / TILE); const ty = row - Math.floor(top / TILE);
      paint(x, y, TILE, TILE, C.grass);
      // Broad lighter and darker patches first, then single blades.
      const patch = noise(Math.floor(tx / 3), Math.floor(ty / 2), 4);
      if (patch > 0.72) paint(x, y, TILE, TILE, '#70a647');
      for (let tuft = 0; tuft < 3; tuft += 1) {
        const roll = noise(tx, ty, 20 + tuft);
        const px = x + Math.floor(noise(tx, ty, 30 + tuft) * 13); const py = y + Math.floor(noise(tx, ty, 40 + tuft) * 13);
        if (roll > 0.55) { paint(px, py, 1, 2, C.grassDark); paint(px + 2, py + 1, 1, 1, C.grassDark); }
        else if (roll < 0.25) { paint(px, py, 2, 1, C.grassLight); paint(px + 1, py - 1, 1, 1, C.grassLight); }
      }
      if (noise(tx, ty, 9) > 0.955) {
        const color = [C.white, C.pink, C.gold, '#b79ae0'][Math.floor(noise(tx, ty, 10) * 4)];
        for (const [fx, fy] of [[4, 6], [10, 9]]) { paint(x + fx, y + fy - 1, 1, 3, color); paint(x + fx - 1, y + fy, 3, 1, color); paint(x + fx, y + fy, 1, 1, C.tawny); }
      }
    }
  }
}

const tree = (kind: number): HTMLCanvasElement => sprite(38, 48, (paint) => {
  const [dark, base, light] = kind === 1 ? ['#a4551f', '#cf7429', '#e9994a'] : kind === 2 ? [C.leafDark, '#467c4d', '#6aa35f'] : [C.leafDark, C.leaf, C.leafLight];
  paint(16, 34, 6, 12, C.oakDark); paint(16, 34, 2, 12, C.oak); paint(13, 44, 12, 2, C.oakDark);
  if (kind === 2) {
    [[14, 2, 10], [11, 8, 16], [8, 14, 22], [6, 21, 26], [3, 28, 32]].forEach(([x, y, width]) => {
      paint(x, y, width, 8, base); paint(x, y + 6, width, 2, dark); paint(x + 2, y + 1, Math.floor(width / 3), 2, light);
    });
    return;
  }
  paint(8, 3, 22, 34, base); paint(3, 9, 32, 22, base); paint(5, 6, 28, 28, base);
  paint(5, 28, 28, 6, dark); paint(29, 12, 6, 18, dark); paint(10, 34, 18, 3, dark);
  for (const [x, y, w] of [[9, 7, 9], [7, 12, 5], [16, 12, 7], [10, 19, 6], [20, 21, 5], [22, 8, 4]]) { paint(x, y, w, 2, light); paint(x + 1, y + 2, w - 3, 1, light); }
  if (kind === 3) for (const [x, y] of [[10, 16], [24, 14], [16, 25], [27, 24], [20, 6]]) { paint(x, y, 3, 3, C.red); paint(x, y, 1, 1, C.pink); }
}, true);

const bush = sprite(20, 15, (paint) => {
  paint(3, 3, 14, 10, C.leaf); paint(1, 6, 18, 7, C.leaf); paint(2, 11, 16, 2, C.leafDark); paint(4, 4, 6, 2, C.leafLight); paint(11, 7, 4, 1, C.leafLight);
}, true);

export function paintGarden(context: CanvasRenderingContext2D, width: number, height: number, left: number, top: number): void {
  const paint = painter(context);
  // `left` and `top` are where the building starts; the lawn lines up with its tiles.
  const offsetX = (TILE - (left % TILE)) % TILE; const offsetY = (TILE - (top % TILE)) % TILE;
  grass(paint, Math.ceil(width / TILE) + 1, Math.ceil(height / TILE) + 1, offsetX, offsetY);

  // Path from the front door to the bottom of the screen.
  const door = left + 17 * TILE; const bottom = top + WORLD_HEIGHT;
  for (let y = bottom; y < height; y += 8) {
    for (let index = 0; index < 6; index += 1) {
      const shift = ((y - bottom) / 8) % 2 ? 4 : 0;
      const x = door + index * 8 + shift;
      paint(x, y, 8, 8, C.stoneDark); paint(x, y, 7, 7, noise(index, y, 3) > 0.5 ? C.stone : C.stoneLight);
    }
  }
  // Hedge along both sides of the path.
  for (let y = bottom + 6; y < height; y += 14) for (const x of [door - 18, door + 52]) context.drawImage(bush, x, y);

  const free = (x: number, y: number, w: number, h: number): boolean =>
    x + w < left - 3 || x > left + WORLD_WIDTH + 3 || y + h < top - 2 || (y > bottom + 4 && (x + w < door - 20 || x > door + 74));
  const trees: Array<[number, number, number]> = [];
  for (let row = -1; row * 26 < height; row += 1) {
    for (let column = -1; column * 34 < width; column += 1) {
      if (noise(column, row, 77) < 0.42) continue;
      const x = column * 34 + Math.floor(noise(column, row, 78) * 14); const y = row * 26 + Math.floor(noise(column, row, 79) * 8);
      if (free(x, y, 38, 48)) trees.push([x, y, Math.floor(noise(column, row, 80) * 4)]);
    }
  }
  const forest = [0, 1, 2, 3].map(tree);
  for (const [x, y, kind] of trees.sort((a, b) => a[1] - b[1])) {
    context.fillStyle = 'rgba(27,20,32,0.22)'; context.fillRect(x + 5, y + 43, 28, 5);
    context.drawImage(forest[kind], x, y);
  }
}

// ---------------------------------------------------------------------------
// Building shell
// ---------------------------------------------------------------------------

function floor(paint: Paint, room: Room): void {
  const x0 = room.x * TILE; const y0 = room.y * TILE; const width = room.width * TILE; const height = room.height * TILE;
  const planks = (colors: [string, string, string], size = 8): void => {
    for (let y = 0; y < height; y += size) {
      const row = (y0 + y) / size;
      paint(x0, y0 + y, width, size, noise(row, 1, 5) > 0.5 ? colors[0] : colors[1]);
      paint(x0, y0 + y + size - 1, width, 1, colors[2]);
      for (let x = Math.floor(noise(row, 2, 5) * 30); x < width; x += 38) paint(x0 + x, y0 + y, 1, size, colors[2]);
      for (let grain = 0; grain < width / 26; grain += 1) paint(x0 + Math.floor(noise(row, grain, 6) * (width - 8)), y0 + y + 3, 5, 1, colors[2]);
    }
  };
  const checks = (light: string, dark: string, size = 16): void => {
    for (let y = 0; y < height; y += size) for (let x = 0; x < width; x += size) {
      paint(x0 + x, y0 + y, size, size, ((x + y) / size + (x0 + y0) / TILE) % 2 ? light : dark);
      paint(x0 + x, y0 + y, size, 1, 'rgba(255,255,255,0.10)');
    }
  };
  if (room.id === 'boss') {
    planks([C.oak, '#74492e', C.oakDark]);
    paint(x0 + 18, y0 + 12, width - 36, height - 20, C.goldDark); paint(x0 + 20, y0 + 14, width - 40, height - 24, C.wine);
    for (let y = 0; y < height - 32; y += 8) for (let x = (y / 8) % 2 ? 6 : 2; x < width - 46; x += 8) paint(x0 + 22 + x, y0 + 18 + y, 2, 2, C.wineLight);
  } else if (room.id === 'dev') checks('#5d6483', '#555c79');
  else if (room.id === 'studio') {
    planks(['#dcb27c', '#d4a86f', '#bd8f58']);
    // Paint nobody cleaned up.
    for (const [x, y, color] of [[92, 46, C.blue], [110, 58, C.pink], [100, 62, C.gold], [122, 44, C.teal]] as const) { paint(x0 + x, y0 + y, 4, 2, color); paint(x0 + x + 1, y0 + y - 1, 2, 4, color); }
  } else if (room.id === 'market') checks('#c98193', '#bf7688');
  else if (room.id === 'lab') checks('#d9dbe0', '#c6cad3');
  else planks([C.plank, '#a87340', '#845530']);
}

function shell(paint: Paint): void {
  paint(3, 6, WORLD_WIDTH, WORLD_HEIGHT, 'rgba(27,20,32,0.25)');
  paint(0, 0, WORLD_WIDTH, WORLD_HEIGHT, CAP);
  for (const room of ROOMS) floor(paint, room);
  for (const door of DOORS) {
    paint(door.x * TILE, door.y * TILE, door.width * TILE, TILE, C.plank);
    for (let y = 0; y < TILE; y += 8) paint(door.x * TILE, door.y * TILE + y + 7, door.width * TILE, 1, '#845530');
    for (const x of [door.x * TILE, (door.x + door.width) * TILE - 3]) { paint(x, door.y * TILE - 2, 3, TILE + 2, C.oakDark); paint(x, door.y * TILE - 2, 1, TILE + 2, C.oak); }
    paint(door.x * TILE + 3, door.y * TILE, door.width * TILE - 6, 2, 'rgba(27,20,32,0.25)');
  }
  // Wall faces: any wall directly above a floor shows its front.
  const wallAbove = (x: number, y: number): boolean => isFloor(x, y) && !isFloor(x, y - 1);
  const roomAt = (x: number, y: number): Room['id'] =>
    ROOMS.find((room) => x >= room.x && y >= room.y && x < room.x + room.width && y < room.y + room.height)?.id ?? 'hall';
  for (let y = 1; y < ROWS; y += 1) for (let x = 0; x < COLUMNS; x += 1) {
    if (!wallAbove(x, y)) continue;
    const [plaster, wood] = PLASTER[roomAt(x, y)];
    const tall = y === 2 ? 25 : 11;
    const top = y * TILE - tall;
    paint(x * TILE, top, TILE, tall, plaster);
    paint(x * TILE, top, TILE, 1, 'rgba(27,20,32,0.45)'); paint(x * TILE, top + 1, TILE, 1, 'rgba(255,250,240,0.25)');
    paint(x * TILE, y * TILE - 4, TILE, 4, wood); paint(x * TILE, y * TILE - 4, TILE, 1, 'rgba(255,250,240,0.25)');
    // Shadow the wall throws on the floor.
    paint(x * TILE, y * TILE, TILE, 3, 'rgba(27,20,32,0.22)');
  }
  // Light edge on the wall caps, where they meet a floor below or beside them.
  for (let y = 0; y < ROWS; y += 1) for (let x = 0; x < COLUMNS; x += 1) {
    if (isFloor(x, y)) continue;
    if (isFloor(x + 1, y)) paint(x * TILE + 14, y * TILE, 2, TILE, CAP_LIGHT);
    if (isFloor(x - 1, y)) { paint(x * TILE, y * TILE, 2, TILE, CAP_LIGHT); }
    if (isFloor(x, y - 1)) paint(x * TILE, y * TILE, TILE, 2, CAP_LIGHT);
  }
  paint(0, 0, WORLD_WIDTH, 2, CAP_LIGHT); paint(0, 0, 2, WORLD_HEIGHT, CAP_LIGHT);
  // Brick front with the main entrance.
  const front = WORLD_HEIGHT - 10;
  for (let row = 0; row < 2; row += 1) for (let x = 0; x < WORLD_WIDTH; x += 10) {
    paint(x, front + row * 5, 10, 5, '#7d3b34'); paint(x + (row ? 5 : 0), front + row * 5, 9, 4, noise(x, row, 8) > 0.6 ? '#a9564a' : '#9c4a40');
  }
  paint(17 * TILE, ROWS * TILE - TILE, 3 * TILE, TILE, C.plank); paint(17 * TILE + 4, ROWS * TILE - 12, 40, 9, C.wine); paint(17 * TILE + 6, ROWS * TILE - 10, 36, 5, C.tawny);
  for (const x of [17 * TILE - 3, 20 * TILE]) { paint(x, ROWS * TILE - 18, 3, 18, C.oakDark); paint(x, ROWS * TILE - 18, 1, 18, C.oak); }
}

// ---------------------------------------------------------------------------
// Things on walls and floors
// ---------------------------------------------------------------------------

function window(paint: Paint, x: number, y: number, width: number): void {
  paint(x, y, width, 16, C.bark); paint(x + 1, y + 1, width - 2, 14, C.white); paint(x + 2, y + 2, width - 4, 12, C.sky);
  paint(x + 3, y + 3, 5, 1, C.white); paint(x + 3, y + 5, 3, 1, C.white); paint(x + 2, y + 11, width - 4, 3, C.grassLight);
  paint(x + Math.floor(width / 2), y + 1, 1, 14, C.white); paint(x - 1, y + 15, width + 2, 2, C.oak);
}

const frame = (paint: Paint, x: number, y: number, width: number, height: number, fill: string): void => {
  paint(x, y, width, height, C.ink); paint(x + 1, y + 1, width - 2, height - 2, fill);
};

function decorate(paint: Paint): void {
  // Head office
  window(paint, 60, 11, 24); window(paint, 92, 11, 24);
  frame(paint, 40, 12, 14, 12, C.gold); paint(44, 15, 6, 2, C.tawny); paint(43, 17, 8, 4, C.tawnyDark); paint(45, 17, 1, 1, C.ink); paint(48, 17, 1, 1, C.ink);
  // Dev cave
  frame(paint, 262, 11, 34, 15, '#2b3148');
  for (const [x, y, width, color] of [[265, 14, 8, C.green], [275, 14, 5, C.sky], [265, 17, 14, C.pink], [281, 17, 9, C.gold], [268, 20, 10, C.sky], [265, 23, 5, C.green]] as const) paint(x, y, width, 1, color);
  window(paint, 304, 11, 16);
  frame(paint, 362, 11, 14, 14, C.cream); paint(364, 13, 10, 3, C.red); paint(364, 18, 10, 1, C.stoneDark); paint(364, 20, 7, 1, C.stoneDark);
  paint(232, 12, 12, 10, C.gold); paint(233, 13, 10, 8, C.white); paint(238, 14, 1, 4, C.ink); paint(238, 17, 3, 1, C.ink);
  // Design studio
  for (const [x, a, b, c] of [[436, C.red, C.gold, C.blue], [490, C.teal, C.pink, C.white]] as const) { frame(paint, x, 11, 16, 13, C.white); paint(x + 2, 13, 6, 9, a); paint(x + 8, 13, 6, 5, b); paint(x + 8, 18, 6, 4, c); }
  window(paint, 555, 11, 22);
  for (let index = 0; index < 6; index += 1) paint(516 + index * 5, 13 + (index % 2) * 2, 4, 5, [C.red, C.gold, C.green, C.blue, C.pink, C.tawny][index]);
  // Hall rug with the owl
  const rx = 13 * TILE + 4; const ry = 11 * TILE + 2; const rw = 11 * TILE - 8; const rh = 4 * TILE + 6;
  paint(rx, ry, rw, rh, C.tawnyDark); paint(rx + 2, ry + 2, rw - 4, rh - 4, C.gold); paint(rx + 4, ry + 4, rw - 8, rh - 8, '#c9672a');
  for (let x = rx + 8; x < rx + rw - 10; x += 12) { paint(x, ry + 7, 6, 2, C.honey); paint(x, ry + rh - 9, 6, 2, C.honey); }
  for (let x = rx; x < rx + rw; x += 4) { paint(x, ry - 1, 2, 1, C.cream); paint(x, ry + rh, 2, 1, C.cream); }
  // Notices in the hall
  for (const [x, color] of [[180, C.cream], [196, C.sky], [330, C.pink], [346, C.gold], [392, C.cream]] as const) { paint(x, 7 * TILE + 7, 9, 6, color); paint(x + 1, 7 * TILE + 9, 6, 1, C.stoneDark); paint(x + 4, 7 * TILE + 6, 1, 1, C.red); }
  // Marketing
  frame(paint, 18, 10 * TILE + 6, 22, 8, C.white); for (let index = 0; index < 5; index += 1) paint(20 + index * 4, 10 * TILE + 12 - index, 3, 1 + index, C.pinkDark);
  frame(paint, 128, 10 * TILE + 6, 20, 8, C.gold); paint(131, 10 * TILE + 9, 14, 1, C.redDark); paint(131, 10 * TILE + 11, 9, 1, C.redDark);
  // Test lab
  frame(paint, 440, 10 * TILE + 6, 24, 8, C.white); for (const x of [443, 449, 455]) { paint(x, 10 * TILE + 8, 3, 3, C.green); }
  frame(paint, 530, 10 * TILE + 6, 14, 8, C.red); paint(533, 10 * TILE + 8, 8, 1, C.white); paint(533, 10 * TILE + 10, 5, 1, C.white);
  // Chair rugs at the desks
  for (const desk of DESKS.slice(1)) { const x = desk.x * TILE + desk.dx - 4; paint(x, desk.y * TILE + 2, 24, 14, 'rgba(27,20,32,0.12)'); }
}

// ---------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------

const DESK_WOOD: Record<string, [string, string]> = { dev: ['#8a93b0', '#666e8c'], studio: [C.white, C.sand], market: [C.cream, C.sand], lab: ['#eef0f3', '#a9aebb'] };

function workDesk(room: string, variant: number): HTMLCanvasElement {
  const [top, front] = DESK_WOOD[room];
  return sprite(36, 32, (paint) => {
    paint(2, 15, 32, 9, top); paint(2, 15, 32, 1, C.white); paint(2, 24, 32, 6, front); paint(5, 26, 9, 2, C.ink); paint(22, 26, 9, 2, C.ink);
    // Monitor. What it shows is drawn every frame by the world.
    paint(10, 2, 16, 12, C.slate); paint(11, 3, 14, 9, C.screen); paint(16, 14, 4, 2, C.slate); paint(13, 16, 10, 1, C.slate);
    paint(12, 19, 11, 3, C.slateLight); for (let x = 13; x < 22; x += 2) paint(x, 20, 1, 1, C.stoneLight);
    paint(25, 20, 2, 2, C.stoneLight);
    if (variant % 4 === 0) { paint(4, 16, 4, 5, C.red); paint(8, 17, 1, 3, C.red); paint(5, 16, 2, 1, C.oakDark); }
    if (variant % 4 === 1) { paint(29, 13, 3, 5, C.tawnyDark); paint(28, 8, 5, 5, C.leafLight); paint(30, 7, 1, 6, C.leaf); }
    if (variant % 4 === 2) { paint(3, 17, 6, 5, C.gold); paint(4, 18, 4, 1, C.goldDark); paint(29, 17, 3, 4, C.blue); }
    if (variant % 4 === 3) { paint(29, 11, 3, 7, C.tawny); paint(30, 9, 1, 2, C.cream); paint(4, 18, 4, 3, C.pink); }
  }, true);
}

const bossDesk = sprite(60, 32, (paint) => {
  paint(2, 9, 56, 10, C.plankLight); paint(2, 9, 56, 1, C.honey); paint(2, 19, 56, 11, C.oak); paint(5, 21, 15, 7, C.oakDark); paint(40, 21, 15, 7, C.oakDark); paint(24, 20, 12, 9, C.oakDark);
  paint(11, 24, 3, 1, C.gold); paint(46, 24, 3, 1, C.gold);
  // Owl crest
  paint(27, 21, 6, 6, C.tawny); paint(28, 22, 1, 2, C.ink); paint(31, 22, 1, 2, C.ink); paint(29, 24, 2, 1, C.gold);
  // Laptop seen from behind, papers, lamp and a trophy mug
  paint(22, 3, 16, 9, C.stoneDark); paint(23, 4, 14, 7, C.stone); paint(29, 6, 2, 2, C.tawny); paint(20, 12, 20, 2, C.stoneDark);
  paint(5, 11, 9, 5, C.white); paint(6, 12, 6, 1, C.stone); paint(6, 14, 4, 1, C.stone);
  paint(49, 3, 5, 6, C.gold); paint(47, 3, 1, 3, C.gold); paint(55, 3, 1, 3, C.gold); paint(50, 9, 3, 2, C.goldDark); paint(48, 11, 7, 2, C.oakDark);
}, true);

const chairBack = (color: string, dark: string): HTMLCanvasElement => sprite(18, 18, (paint) => {
  paint(3, 1, 12, 9, color); paint(3, 8, 12, 2, dark); paint(5, 3, 8, 1, 'rgba(255,255,255,0.3)');
  paint(8, 10, 2, 4, C.slate); paint(4, 14, 10, 1, C.slate); paint(4, 15, 2, 1, C.ink); paint(12, 15, 2, 1, C.ink);
}, true);

const throne = sprite(26, 34, (paint) => {
  paint(3, 3, 20, 26, C.goldDark); paint(5, 5, 16, 22, C.wine); paint(7, 7, 12, 10, C.wineLight); paint(3, 1, 3, 4, C.gold); paint(20, 1, 3, 4, C.gold); paint(11, 1, 4, 3, C.gold);
  paint(4, 28, 3, 4, C.oakDark); paint(19, 28, 3, 4, C.oakDark);
}, true);

const armchair = (color: string, dark: string, light: string): HTMLCanvasElement => sprite(26, 26, (paint) => {
  paint(4, 1, 18, 14, color); paint(5, 2, 16, 2, light); paint(2, 9, 5, 13, color); paint(19, 9, 5, 13, color); paint(2, 9, 5, 2, light); paint(19, 9, 5, 2, light);
  paint(7, 15, 12, 7, dark); paint(2, 20, 22, 2, dark); paint(3, 22, 3, 2, C.bark); paint(20, 22, 3, 2, C.bark);
}, true);

const sideChair = (color: string, dark: string, light: string, flip: boolean): HTMLCanvasElement => sprite(24, 28, (paint, context) => {
  if (flip) { context.translate(24, 0); context.scale(-1, 1); }
  paint(2, 3, 6, 20, color); paint(3, 4, 4, 2, light); paint(2, 15, 19, 8, color); paint(8, 14, 13, 4, light); paint(2, 21, 19, 2, dark); paint(3, 23, 3, 3, C.bark); paint(17, 23, 3, 3, C.bark);
  context.setTransform(1, 0, 0, 1, 0, 0);
}, true);

const coffeeTable = sprite(82, 38, (paint) => {
  paint(3, 4, 76, 24, C.plankLight); paint(1, 7, 80, 18, C.plankLight); paint(3, 5, 74, 1, C.honey); paint(1, 25, 80, 6, C.oak); paint(3, 31, 5, 5, C.oakDark); paint(74, 31, 5, 5, C.oakDark);
  // Donuts, pizza, mugs and a half finished board game
  paint(9, 10, 18, 11, C.white); for (const [x, y, color] of [[11, 12, C.pink], [17, 12, C.oak], [22, 12, C.gold], [11, 16, C.gold], [17, 16, C.pink]] as const) { paint(x, y, 4, 3, color); paint(x + 1, y + 1, 2, 1, C.white); }
  paint(33, 9, 15, 14, C.oakDark); for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) paint(34 + x * 3 + (x ? 0 : 0), 10 + y * 3, 3, 3, (x + y) % 2 ? C.cream : C.redDark);
  paint(37, 12, 2, 3, C.blue); paint(43, 15, 2, 3, C.gold);
  paint(55, 9, 16, 13, C.sand); paint(57, 11, 12, 9, C.gold); paint(58, 12, 2, 2, C.red); paint(63, 14, 2, 2, C.red); paint(66, 11, 2, 2, C.red); paint(64, 17, 5, 3, C.sand);
  for (const [x, y, color] of [[29, 19, C.blue], [51, 11, C.red], [73, 19, C.teal]] as const) { paint(x, y, 3, 4, color); paint(x, y, 3, 1, C.oakDark); }
}, true);

const plant = (kind: number): HTMLCanvasElement => sprite(20, 30, (paint) => {
  if (kind === 0) {
    for (const [x, y, w, h] of [[8, 2, 4, 18], [3, 6, 5, 4], [1, 9, 5, 3], [12, 5, 5, 4], [14, 9, 4, 3], [4, 13, 5, 4], [11, 12, 6, 4]]) { paint(x, y, w, h, C.leaf); paint(x, y, w, 1, C.leafLight); }
  } else {
    paint(5, 4, 10, 15, C.leafLight); paint(4, 8, 12, 8, C.leafLight); paint(3, 9, 2, 4, C.leafLight); paint(15, 7, 2, 4, C.leafLight);
    for (const [x, y] of [[7, 6], [11, 8], [6, 11], [12, 13], [9, 15]]) paint(x, y, 1, 2, C.leafDark); paint(8, 2, 4, 2, C.pink);
  }
  paint(5, 19, 10, 9, C.tawnyDark); paint(4, 19, 12, 2, C.tawny); paint(7, 23, 6, 1, C.honey);
}, true);

const bookshelf = (seed: number): HTMLCanvasElement => sprite(34, 36, (paint) => {
  paint(1, 1, 32, 34, C.oak); paint(1, 1, 32, 2, C.plankLight);
  for (const y of [4, 15, 26]) {
    paint(3, y, 28, 8, C.bark);
    for (let x = 4; x < 29; x += 3) {
      const roll = noise(x, y, seed); if (roll < 0.14) continue;
      const tall = 5 + Math.floor(roll * 3); paint(x, y + 8 - tall, 2, tall, [C.red, C.blue, C.gold, C.teal, C.cream, C.pink, C.tawny][Math.floor(noise(y, x, seed) * 7)]);
    }
  }
}, true);

const PROPS: Record<string, () => HTMLCanvasElement> = {
  flag: () => sprite(16, 38, (paint) => { paint(3, 1, 2, 35, C.gold); paint(5, 3, 9, 14, C.tawny); paint(5, 17, 7, 2, C.tawnyDark); paint(7, 6, 5, 5, C.cream); paint(8, 8, 1, 1, C.ink); paint(10, 8, 1, 1, C.ink); paint(1, 34, 6, 2, C.goldDark); }, true),
  safe: () => sprite(20, 22, (paint) => { paint(1, 2, 18, 18, C.slate); paint(3, 4, 14, 14, C.slateLight); paint(8, 8, 5, 5, C.stoneLight); paint(10, 7, 1, 7, C.ink); paint(7, 10, 7, 1, C.ink); paint(15, 9, 1, 4, C.gold); }, true),
  beanbag: () => sprite(34, 20, (paint) => { paint(3, 5, 13, 12, C.tawny); paint(2, 10, 15, 8, C.tawny); paint(5, 6, 5, 2, C.honey); paint(2, 16, 15, 2, C.tawnyDark); paint(20, 6, 11, 12, C.teal); paint(18, 11, 15, 7, C.teal); paint(22, 7, 4, 2, C.sky); paint(18, 16, 15, 2, '#2c786c'); }, true),
  rack: () => sprite(34, 40, (paint) => { paint(1, 1, 32, 38, C.ink); paint(2, 2, 30, 35, C.slate); for (let y = 4; y < 34; y += 6) { paint(4, y, 26, 4, '#2b2b40'); paint(20, y + 1, 8, 1, C.stoneDark); } }, false),
  easel: () => sprite(22, 36, (paint) => { paint(3, 28, 2, 7, C.oak); paint(17, 28, 2, 7, C.oak); paint(10, 1, 2, 5, C.oak); paint(2, 5, 18, 22, C.white); paint(4, 7, 14, 10, C.sky); paint(4, 14, 14, 6, C.grassLight); paint(12, 8, 4, 4, C.gold); paint(6, 11, 5, 5, C.tawny); paint(7, 13, 1, 1, C.ink); paint(9, 13, 1, 1, C.ink); paint(1, 27, 20, 2, C.plank); }, true),
  sofa: () => sprite(50, 26, (paint) => { paint(3, 2, 44, 14, '#8b5fbf'); paint(4, 3, 42, 2, '#ab85d6'); paint(1, 9, 6, 13, '#8b5fbf'); paint(43, 9, 6, 13, '#8b5fbf'); paint(7, 14, 36, 8, '#754ba6'); paint(24, 14, 1, 7, '#5f3a8b'); paint(10, 9, 7, 6, C.gold); paint(33, 9, 7, 6, C.pink); paint(3, 22, 3, 2, C.bark); paint(44, 22, 3, 2, C.bark); }, true),
  vending: () => sprite(34, 40, (paint) => {
    paint(1, 2, 15, 35, C.red); paint(3, 5, 9, 20, C.screen); for (let y = 6; y < 24; y += 5) for (const x of [4, 7, 10]) paint(x, y, 2, 3, [C.gold, C.green, C.sky, C.tawny, C.pink][(x + y) % 5]); paint(13, 8, 2, 5, C.stoneLight); paint(4, 29, 8, 4, C.ink);
    paint(18, 12, 14, 25, C.stoneLight); paint(20, 3, 10, 10, C.sky); paint(21, 4, 3, 6, C.white); paint(22, 18, 2, 3, C.blue); paint(26, 18, 2, 3, C.red); paint(20, 23, 10, 2, C.stoneDark);
  }, true),
  coffee: () => sprite(20, 36, (paint) => { paint(1, 16, 18, 18, C.oak); paint(1, 16, 18, 2, C.plankLight); paint(9, 20, 1, 13, C.oakDark); paint(4, 3, 12, 13, C.slate); paint(5, 4, 10, 3, C.tawny); paint(7, 10, 6, 5, C.ink); paint(8, 12, 3, 3, C.white); }, true),
  boxes: () => sprite(34, 30, (paint) => { paint(1, 10, 17, 18, C.plankLight); paint(1, 10, 17, 2, C.honey); paint(8, 10, 3, 18, C.sand); paint(18, 15, 14, 13, C.plank); paint(18, 15, 14, 2, C.plankLight); paint(23, 15, 3, 13, C.sand); paint(4, 2, 11, 8, C.pink); paint(9, 2, 2, 8, C.white); paint(4, 5, 11, 1, C.white); }, true),
  stage: () => sprite(34, 26, (paint) => { paint(1, 15, 32, 9, C.pinkDark); paint(1, 15, 32, 2, C.pink); paint(5, 3, 10, 7, C.white); paint(14, 1, 3, 11, C.gold); paint(17, 4, 2, 5, C.gold); paint(7, 10, 2, 5, C.stoneDark); paint(22, 7, 8, 8, C.gold); paint(24, 9, 1, 2, C.ink); paint(27, 9, 1, 2, C.ink); paint(24, 12, 4, 1, C.ink); }, true),
  fridge: () => sprite(50, 38, (paint) => { paint(1, 1, 15, 35, C.stoneLight); paint(2, 2, 13, 11, C.white); paint(2, 14, 13, 20, C.white); paint(12, 6, 1, 5, C.stoneDark); paint(12, 17, 1, 7, C.stoneDark); paint(4, 17, 4, 4, C.gold); paint(5, 23, 3, 3, C.pink); paint(17, 18, 32, 18, C.teal); paint(17, 16, 32, 3, C.cream); paint(24, 22, 1, 12, '#2c786c'); paint(33, 22, 1, 12, '#2c786c'); paint(41, 22, 1, 12, '#2c786c'); paint(20, 9, 8, 7, C.slate); paint(21, 11, 5, 3, C.sky); paint(33, 11, 5, 5, C.red); paint(42, 13, 5, 3, C.gold); }, true),
  lab: () => sprite(34, 28, (paint) => { paint(1, 13, 32, 6, C.white); paint(1, 19, 32, 7, C.stone); paint(5, 5, 4, 8, C.sky); paint(4, 9, 6, 4, C.green); paint(14, 7, 5, 6, C.sky); paint(14, 10, 5, 3, C.pink); paint(24, 3, 2, 9, C.slate); paint(22, 4, 5, 3, C.slate); paint(21, 11, 8, 2, C.slate); }, true),
  cactus: () => sprite(16, 28, (paint) => { paint(6, 3, 5, 16, C.leafLight); paint(2, 8, 3, 6, C.leafLight); paint(4, 12, 3, 2, C.leafLight); paint(11, 6, 3, 6, C.leafLight); paint(7, 5, 1, 12, C.leaf); paint(7, 2, 3, 2, C.pink); paint(4, 19, 9, 7, C.blue); paint(3, 19, 11, 2, C.sky); }, true)
};

/** Everything that has height. `base` is where it touches the floor and decides who is in front. */
export function furniture(): Prop[] {
  const props: Prop[] = [];
  const add = (image: HTMLCanvasElement, tileX: number, tileY: number, dx = 0, lift = 0): void => {
    const base = (tileY + 1) * TILE - lift;
    props.push({ image, x: tileX * TILE + dx, y: base - image.height + 1, base });
  };
  const make = (name: string): HTMLCanvasElement => PROPS[name]();
  // Head office
  add(bossDesk, 4, 4, -6); props.push({ image: throne, x: 5 * TILE - 5, y: 4 * TILE - 34, base: 4 * TILE - 8 });
  add(bookshelf(1), 1, 2, -1); add(make('safe'), 9, 2, -2); add(make('flag'), 8, 2); add(plant(0), 1, 6, -2); add(plant(1), 9, 6, -2);
  // Desks with their chairs. Chairs stand in front of whoever sits there.
  DESKS.slice(1).forEach((desk, index) => {
    add(workDesk(desk.room, index), desk.x, desk.y - 1, desk.dx - 10);
    const color = ({ dev: [C.blue, C.blueDark], studio: ['#8b5fbf', '#694395'], market: [C.pink, C.pinkDark], lab: [C.teal, '#2c786c'] } as Record<string, [string, string]>)[desk.room];
    props.push({ image: chairBack(...color), x: desk.x * TILE + desk.dx - 1, y: (desk.y + 1) * TILE - 16, base: (desk.y + 1) * TILE + 1 });
  });
  // Dev cave
  add(make('beanbag'), 11, 6, -1); add(make('rack'), 22, 6, -1); add(plant(0), 25, 6, -3);
  // Design studio
  add(make('easel'), 35, 3, -3); add(plant(1), 27, 6, -2); add(make('sofa'), 34, 6, -1);
  // Hall
  add(make('coffee'), 1, 8, -2); add(make('vending'), 35, 8, -1); add(coffeeTable, 16, 13, -1); add(plant(0), 11, 15, -2); add(plant(1), 25, 15, -2); add(make('cactus'), 11, 10); add(make('cactus'), 25, 10);
  for (const [index, seat] of SEATS.entries()) {
    const colors: [string, string, string] = index === 0 ? [C.wine, '#5f2430', C.gold] : index % 2 ? ['#4d8a6d', '#376651', '#6db08d'] : ['#5a7fb5', '#416192', '#83a5d3'];
    const x = seat.x * TILE; const floorY = (seat.y + 1) * TILE;
    if (seat.facing === 'down') props.push({ image: armchair(...colors), x: x - 5, y: floorY - 24, base: floorY - 6 });
    else props.push({ image: sideChair(...colors, seat.facing === 'left'), x: seat.facing === 'left' ? x - 2 : x - 6, y: floorY - 26, base: floorY - 6 });
  }
  // Marketing
  add(make('boxes'), 1, 15, -1); add(plant(0), 9, 15, -2); add(make('stage'), 5, 14, -1);
  // Test lab
  add(make('fridge'), 27, 15, -1); add(plant(1), 36, 15, -2); add(make('lab'), 32, 14, -1);
  return props.sort((a, b) => a.base - b.base);
}

let building: HTMLCanvasElement | undefined;

/** The empty building, painted once and reused for every size of window. */
export function paintBuilding(): HTMLCanvasElement {
  if (building) return building;
  const [canvas, context] = makeCanvas(WORLD_WIDTH + 4, WORLD_HEIGHT + 6);
  const paint = painter(context);
  shell(paint);
  decorate(paint);
  building = canvas;
  return canvas;
}
