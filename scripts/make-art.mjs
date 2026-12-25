// Draws the app icon and mouse cursors from code, so every pixel is original
// and nothing has to be exported by hand. Run with `pnpm art`.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = (path) => `${root}/${path}`;

const PALETTE = {
  '.': null, k: '#1b1420', n: '#2f2340', N: '#43325a', m: '#5a4576',
  o: '#e8842c', O: '#b85c1e', b: '#7a3d1a', h: '#ffb057',
  c: '#fbe6bd', C: '#e2bd83', y: '#ffd25e', Y: '#d99a2b', w: '#fffaf0', r: '#d6493b', g: '#8a7f8f'
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([size, body, sum]);
};

/** Rows of palette letters, enlarged by whole pixels so nothing is ever blurred. */
function png(rows, scale) {
  const width = rows[0].length * scale;
  const height = rows.length * scale;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = PALETTE[rows[Math.floor(y / scale)][Math.floor(x / scale)]];
      if (color === undefined) throw new Error(`Unknown letter in row ${Math.floor(y / scale)}: ${rows[Math.floor(y / scale)]}`);
      if (!color) continue;
      const at = y * (width * 4 + 1) + 1 + x * 4;
      raw.writeUInt32BE(parseInt(`${color.slice(1)}ff`, 16), at);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function ico(images) {
  const header = Buffer.alloc(6); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size % 256; entry[1] = size % 256;
    entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8); entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

const mirror = (rows) => rows.map((row) => row + [...row].reverse().join(''));

// The tawny owl who runs the office, crown included. Left half only.
const OWL_32 = mirror([
  '....kkkkkkkkkkkk',
  '..kkNNNNNNNNNNNN',
  '.kNNnnnnnnnnnnnn',
  '.kNnnnnnnnnnnnnn',
  'kNnnnnnnnnnnnnky',
  'kNnnnnnnkknnnnky',
  'kNnnnnnkyyknnkyy',
  'kNnnnnnkyyyknkyr',
  'kNnnnnnkyyyykyyr',
  'kNnkknnkyYyyyyyy',
  'kNkbbkkkYYYYYYYY',
  'kNkbobbkkkkkkkkk',
  'kNkbooobbbbbbbbb',
  'kNkbohhhoooooooo',
  'kNnkohhccccccooo',
  'kNnkohccccccccco',
  'kNnkocckkkkkkccc',
  'kNnkockyyyyyykcc',
  'kNnkockywkkkykck',
  'kNnkockykkkkykck',
  'kNnkockykkkkykky',
  'kNnkockyykkyykky',
  'kNnkocckkkkkkckY',
  'kNnkohcccccccccy',
  'kNnkoohccccccccc',
  'kNnnkoohhcCcccCc',
  'kNnkbooohCccCccC',
  'kNnkbbooocCcccCc',
  'kNnkbbboohccCccC',
  '.kNkbbbboocCcccC',
  '..kkkkkkkkkkkkkk',
  '....kkkkkkkkkkkk'
]);
const OWL_16 = mirror([
  '..kkkkkk',
  '.kNNNNNN',
  'kNnnnnky',
  'kNnkknkr',
  'kNkyyyyy',
  'kkbkkkkk',
  'kbobbbbb',
  'kkohcooo',
  'kkckkkkc',
  'kkckwykc',
  'kkckyykk',
  'kkcckkky',
  'kkohcccy',
  'kbbohCcC',
  '.kbbocCc',
  '..kkkkkk'
]);

const ARROW = [
  'kk..........', 'kwk.........', 'kwwk........', 'kwwwk.......', 'kwwwwk......', 'kwwwwwk.....', 'kwwwwwwk....', 'kwwwwwwwk...',
  'kwwwwwwwwk..', 'kwwwwwCkkkk.', 'kwwkwCk.....', 'kwk.kwCk....', 'kk..kwCk....', '.....kwCk...', '.....kkk....', '............'
];
const HAND = [
  '....kk......', '...kwwk.....', '...kwwk.....', '...kwwk.....', '...kwwkkk...', '...kwwkwwkk.', '.kkkwwkwwkwk', 'kwwkwwwwwwwk',
  'kwwkwwwwwwwk', '.kwwwwwwwwCk', '.kwwwwwwwwCk', '..kwwwwwwCk.', '..kwwwwwwCk.', '...kCCCCCk..', '...kooooOk..', '...kkkkkkk..'
];
const TEXT = [
  'kkk.kkk.....', 'kwwkwwk.....', 'kkkwkkk.....', '..kwk.......', '..kwk.......', '..kwk.......', '..kwk.......', '..kwk.......',
  '..kwk.......', '..kwk.......', '..kwk.......', '..kwk.......', '..kwk.......', 'kkkwkkk.....', 'kwwkwwk.....', 'kkk.kkk.....'
];
const NO = [
  '...kkkkkk...', '..krrrrrrk..', '.krrkkkkrrk.', 'krrrk...krrk', 'krkrrk...krk', 'krkkrrk..krk', 'krk.krrk.krk', 'krk..krrkkrk',
  'krk...krrkrk', 'krrk...krrrk', '.krrkkkkrrk.', '..krrrrrrk..', '...kkkkkk...', '............', '............', '............'
];

for (const directory of ['public/icons', 'build', 'src/renderer/assets']) mkdirSync(out(directory), { recursive: true });
writeFileSync(out('public/icons/icon-32.png'), png(OWL_32, 1));
writeFileSync(out('public/icons/icon-256.png'), png(OWL_32, 8));
writeFileSync(out('build/icon.png'), png(OWL_32, 16));
writeFileSync(out('build/icon.ico'), ico([[OWL_16, 1], [OWL_32, 1], [OWL_16, 3], [OWL_32, 2], [OWL_32, 4], [OWL_32, 8]]
  .map(([rows, scale]) => ({ size: rows.length * scale, data: png(rows, scale) }))));
for (const [name, rows] of Object.entries({ arrow: ARROW, hand: HAND, text: TEXT, no: NO })) {
  writeFileSync(out(`src/renderer/assets/cursor-${name}.png`), png(rows, 2));
  writeFileSync(out(`src/renderer/assets/cursor-${name}@2x.png`), png(rows, 4));
}
// A contact sheet for checking the art by eye: node scripts/make-art.mjs preview.png
if (process.argv[2]) {
  const pad = (rows, w) => rows.map((row) => row.padEnd(w, '.'));
  const sheet = Array.from({ length: 32 }, (_, y) => OWL_32[y] + '..' + [OWL_16, ARROW, HAND, TEXT, NO].map((rows) => (pad(rows, 16)[y] ?? '.'.repeat(16))).join('.'));
  writeFileSync(process.argv[2], png(sheet, 8));
}
