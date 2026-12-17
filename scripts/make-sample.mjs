import { mkdirSync, writeFileSync } from 'node:fs';
import { encodePng } from './png.mjs';

const LAYOUT = [
  6, 6, 4, 3,
  5, 4, 2, 1,
  1, 2, 0, 0,
  0, 0, 0, 0,
];
const EXPECTED_BEST = 'left';

const TILE = 90;
const GAP = 12;
const PITCH = TILE + GAP;
const MARGIN = 26;
const SIZE = MARGIN * 2 + PITCH * 4;

const CREAM = [238, 232, 222];
const SALMON = [232, 140, 125];
const FRAME = [214, 80, 60];
const BROWN = [120, 80, 40];
const BEIGE = [222, 205, 150];
const GREEN = [70, 160, 60];
const DARK_GREEN = [30, 100, 40];
const YELLOW = [245, 205, 40];
const RED = [215, 45, 35];

const data = new Uint8Array(SIZE * SIZE * 4);
const fill = (test, color) => (x0, y0) => {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      if (!test(x - TILE / 2, y - TILE / 2)) continue;
      data.set([...color, 255], ((y0 + y) * SIZE + x0 + x) * 4);
    }
  }
};
const disc = (cx, cy, r, color) => fill((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, color);
const box = (x0, y0, x1, y1, color) => fill((x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1, color);
const triangle = (h, color) => fill((x, y) => y >= -h && y <= h && Math.abs(x) <= (y + h) / 2, color);

const STAGES = [
  [fill(() => true, SALMON)],
  [fill(() => true, CREAM), disc(-14, 8, 8, BROWN), disc(0, 12, 8, BROWN), disc(14, 8, 8, BROWN), disc(0, 0, 8, BROWN)],
  [fill(() => true, CREAM), fill((x, y) => (x / 14) ** 2 + (y / 20) ** 2 <= 1, BEIGE)],
  [fill(() => true, CREAM), box(-3, -4, 3, 22, DARK_GREEN), disc(-10, -8, 9, GREEN), disc(10, -8, 9, GREEN)],
  [fill(() => true, CREAM), triangle(24, GREEN), box(-3, 20, 3, 30, BROWN)],
  [fill(() => true, CREAM), box(-2, -30, 2, 30, DARK_GREEN), box(-14, -14, 14, -10, GREEN), box(-14, 6, 14, 10, GREEN)],
  [fill(() => true, CREAM), box(-3, -4, 3, 28, DARK_GREEN), disc(0, -14, 12, GREEN), disc(0, -18, 6, YELLOW)],
  [fill(() => true, CREAM), box(-3, 0, 3, 30, DARK_GREEN), disc(0, -8, 22, YELLOW), disc(0, -8, 8, BROWN)],
  [fill(() => true, CREAM), disc(0, 4, 26, GREEN), box(-10, -26, 10, -20, DARK_GREEN)],
  [fill(() => true, CREAM), disc(0, 4, 26, RED), box(-10, -26, 10, -20, DARK_GREEN)],
];

for (let i = 0; i < SIZE * SIZE; i++) data.set([...FRAME, 255], i * 4);
LAYOUT.forEach((rank, cell) => {
  const x0 = MARGIN + (cell % 4) * PITCH + GAP / 2;
  const y0 = MARGIN + Math.floor(cell / 4) * PITCH + GAP / 2;
  for (const draw of STAGES[rank]) draw(x0, y0);
});

const dir = new URL('../samples/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('sample-board.png', dir), encodePng(SIZE, SIZE, data));
writeFileSync(
  new URL('sample-board.json', dir),
  JSON.stringify(
    {
      image: 'sample-board.png',
      rect: { x: MARGIN, y: MARGIN, w: PITCH * 4, h: PITCH * 4 },
      ranks: LAYOUT,
      expectedBest: EXPECTED_BEST,
    },
    null,
    2,
  ) + '\n',
);
console.log(`wrote samples/sample-board.png (${SIZE}x${SIZE})`);
