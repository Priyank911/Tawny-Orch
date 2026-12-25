/** One palette for the whole game, so rooms, people and menus belong together. */
export const C = {
  ink: '#1b1420', night: '#2f2340', dusk: '#43325a', plum: '#5a4576',
  bark: '#3d2a2a', oakDark: '#5c3b2a', oak: '#7a5232', plank: '#a06c3c', plankLight: '#b9834a', honey: '#dba862',
  cream: '#fbe6bd', paper: '#f2d9a8', sand: '#d8b57c', white: '#fffaf0',
  tawny: '#e8842c', tawnyDark: '#b85c1e', gold: '#ffd25e', goldDark: '#d99a2b',
  grass: '#6a9f43', grassLight: '#7fb54e', grassDark: '#558838', leaf: '#3f7239', leafLight: '#5b9447', leafDark: '#2c5230',
  stone: '#9a98a6', stoneDark: '#6d6a7c', stoneLight: '#bfbdc8', slate: '#4a4a62', slateLight: '#5b5c78',
  red: '#d6493b', redDark: '#96302f', wine: '#7c2f3b', wineLight: '#93404a', pink: '#e98aa6', pinkDark: '#b95f80',
  blue: '#4a8fc0', blueDark: '#33648f', sky: '#9ad6ec', teal: '#3fa796', green: '#6fc05a', screen: '#1d2b3a'
} as const;

export type Paint = (x: number, y: number, width: number, height: number, color: string) => void;

export function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This PC could not open a drawing surface.');
  context.imageSmoothingEnabled = false;
  return [canvas, context];
}

export const painter = (context: CanvasRenderingContext2D, dx = 0, dy = 0): Paint =>
  (x, y, width, height, color) => { context.fillStyle = color; context.fillRect(x + dx, y + dy, width, height); };

/** Draw a sprite once. `edge` adds the dark one pixel outline that makes it readable on any floor. */
export function sprite(width: number, height: number, draw: (paint: Paint, context: CanvasRenderingContext2D) => void, edge = false): HTMLCanvasElement {
  const [canvas, context] = makeCanvas(width, height);
  draw(painter(context), context);
  if (edge) outline(context, width, height);
  return canvas;
}

function outline(context: CanvasRenderingContext2D, width: number, height: number): void {
  const { data } = context.getImageData(0, 0, width, height);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 200;
  context.fillStyle = C.ink;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) context.fillRect(x, y, 1, 1);
    }
  }
}

/** The same "random" number for the same place, so scenery never jumps between redraws. */
export function noise(x: number, y: number, seed = 0): number {
  let value = Math.imul(x + 101, 374761393) ^ Math.imul(y + 57, 668265263) ^ Math.imul(seed + 13, 1274126177);
  value = Math.imul(value ^ (value >>> 13), 1103515245);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}
