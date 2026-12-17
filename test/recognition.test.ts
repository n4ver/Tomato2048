import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng, type RgbaImage } from '../scripts/png.mjs';
import { snapRect } from '../src/align';
import { classify, toBoard, type CellRecognition, type Example } from '../src/classify';
import { extractFeatures, type ImageLike, type Rect } from '../src/features';
import seedJson from '../src/seed-examples.json';
import { parseExamples } from '../src/storage';

type Rgb = readonly [number, number, number];

const STAGE_COLORS: readonly Rgb[] = [
  [233, 140, 125],
  [150, 110, 60],
  [240, 225, 170],
  [60, 170, 60],
  [20, 90, 40],
  [230, 200, 30],
  [250, 120, 20],
];
const GAP: Rgb = [90, 40, 30];

function syntheticBoard(ranksOrColors: readonly (number | Rgb)[], cell = 40, gap = 8): { img: ImageLike; rect: Rect } {
  const size = cell * 4;
  const margin = 10;
  const width = size + 2 * margin;
  const data = new Uint8ClampedArray(width * width * 4);
  const paint = (x0: number, y0: number, w: number, h: number, [r, g, b]: Rgb) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) data.set([r, g, b, 255], (y * width + x) * 4);
    }
  };
  paint(0, 0, width, width, GAP);
  ranksOrColors.forEach((v, i) => {
    const color = typeof v === 'number' ? STAGE_COLORS[v]! : v;
    paint(margin + (i % 4) * cell + gap / 2, margin + Math.floor(i / 4) * cell + gap / 2, cell - gap, cell - gap, color);
  });
  return { img: { data, width, height: width }, rect: { x: margin, y: margin, w: size, h: size } };
}

const rankOf = (cell: CellRecognition) => (cell.kind === 'uncertain' ? null : cell.rank);

describe('synthetic board', () => {
  const layout = [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1];
  const { img, rect } = syntheticBoard(layout);
  const features = extractFeatures(img, rect);
  const oneExamplePerClass: Example[] = [0, 1, 2, 3, 4, 5, 6].map((cell) => ({
    rank: layout[cell]!,
    features: features[cell]!,
  }));

  it('classifies every cell from one labelled example per class', () => {
    const cells = features.map((f) => classify(f, oneExamplePerClass));
    expect(cells.every((c) => c.kind === 'confident')).toBe(true);
    expect(cells.map(rankOf)).toEqual(layout);
  });

  it('marks an unseen colour as uncertain', () => {
    const withUnseen = syntheticBoard([...layout.slice(0, 15), [40, 60, 220]]);
    const cell = classify(extractFeatures(withUnseen.img, withUnseen.rect)[15]!, oneExamplePerClass);
    expect(cell.kind).toBe('uncertain');
  });

  it('marks everything uncertain when there are no examples', () => {
    for (const f of features) expect(classify(f, [])).toEqual({ kind: 'uncertain', best: null, runnerUp: null });
  });

  it('recognises the same board rendered at a different scale', () => {
    const big = syntheticBoard(layout, 100, 20);
    const cells = extractFeatures(big.img, big.rect).map((f) => classify(f, oneExamplePerClass));
    expect(cells.map(rankOf)).toEqual(layout);
  });
});

describe('toBoard', () => {
  it('rejects a board with uncertain cells and lists them', () => {
    const cells: CellRecognition[] = Array.from({ length: 16 }, () => ({ kind: 'confident', rank: 0, distance: 0 }));
    cells[3] = { kind: 'uncertain', best: { rank: 0, distance: 0.2 }, runnerUp: null };
    cells[9] = { kind: 'uncertain', best: null, runnerUp: null };
    expect(toBoard(cells)).toEqual({ ok: false, unresolved: [3, 9] });
  });

  it('accepts confident and confirmed cells', () => {
    const cells: CellRecognition[] = Array.from({ length: 16 }, (_, i) =>
      i % 2 ? { kind: 'confirmed', rank: 2 } : { kind: 'confident', rank: 1, distance: 0.01 },
    );
    expect(toBoard(cells)).toEqual({ ok: true, board: Array.from({ length: 16 }, (_, i) => (i % 2 ? 2 : 1)) });
  });
});

describe('real screenshot with seeded examples', () => {
  const meta = JSON.parse(readFileSync('samples/real-board.json', 'utf8')) as {
    rect: Rect;
    ranks: number[];
    seedCells: number[];
  };
  const img = decodePng(readFileSync('samples/real-board.png'));
  const seeds = parseExamples(seedJson)!;

  it('ships seeds that match the current feature extractor', () => {
    const fresh = extractFeatures(img, meta.rect);
    expect(seeds.map((e) => e.rank)).toEqual(meta.seedCells.map((c) => meta.ranks[c]));
    seeds.forEach((example, i) => {
      const expected = fresh[meta.seedCells[i]!]!;
      example.features.forEach((v, k) => expect(v).toBeCloseTo(expected[k]!, 3));
    });
  });

  it('classifies all 16 cells, including the 9 it was not seeded with', () => {
    const cells = extractFeatures(img, meta.rect).map((f) => classify(f, seeds));
    expect(cells.map(rankOf)).toEqual(meta.ranks);
  });

  it.each([0, 1, 2, 3, 4, 5, 6])('reports held-out stage %i as uncertain, never as another stage', (heldOut) => {
    const known = seeds.filter((e) => e.rank !== heldOut);
    const cells = extractFeatures(img, meta.rect).map((f) => classify(f, known));
    expect(cells.map(rankOf)).toEqual(meta.ranks.map((r) => (r === heldOut ? null : r)));
  });

  it.each([
    [1, { x: 6, y: -5, w: 10, h: -4 }],
    [0.6, { x: -7, y: 8, w: -12, h: 9 }],
    [0.6, { x: 12, y: 12, w: 0, h: 0 }],
  ])('snaps a hand-drawn rect on a %fx frame and classifies every cell', (scale, jitter) => {
    const frame = scale === 1 ? img : downscale(img, scale);
    const drawn: Rect = {
      x: meta.rect.x * scale + jitter.x,
      y: meta.rect.y * scale + jitter.y,
      w: meta.rect.w * scale + jitter.w,
      h: meta.rect.h * scale + jitter.h,
    };
    const unsnapped = extractFeatures(frame, drawn).map((f) => classify(f, seeds));
    expect(unsnapped.filter((c, i) => c.kind === 'confident' && c.rank !== meta.ranks[i])).toEqual([]);

    const cells = extractFeatures(frame, snapRect(frame, drawn, seeds)).map((f) => classify(f, seeds));
    expect(cells.map(rankOf)).toEqual(meta.ranks);
  });
});

function downscale(img: RgbaImage, s: number): ImageLike {
  const width = Math.round(img.width * s);
  const height = Math.round(img.height * s);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const acc = [0, 0, 0, 0];
      let n = 0;
      for (let yy = Math.floor(y / s); yy < Math.min(img.height, Math.ceil((y + 1) / s)); yy++) {
        for (let xx = Math.floor(x / s); xx < Math.min(img.width, Math.ceil((x + 1) / s)); xx++) {
          for (let k = 0; k < 4; k++) acc[k]! += img.data[(yy * img.width + xx) * 4 + k]!;
          n++;
        }
      }
      data.set(acc.map((v) => v / n), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}
