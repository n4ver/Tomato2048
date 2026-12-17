import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng, type RgbaImage } from '../scripts/png.mjs';
import { snapRect } from '../src/align';
import { classify, toBoard, type CellRecognition, type Example } from '../src/classify';
import { CROP_FRACTION, extractFeatures, type ImageLike, type Rect } from '../src/features';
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

describe('real screenshots with seeded examples', () => {
  interface RealBoard {
    image: string;
    rect: Rect;
    ranks: number[];
    seedCells: number[];
  }
  const boards = (JSON.parse(readFileSync('samples/real-boards.json', 'utf8')) as RealBoard[]).map((board) => ({
    ...board,
    img: decodePng(readFileSync(`samples/${board.image}`)),
  }));
  const seeds = parseExamples(seedJson)!;
  const seedsFrom = boards.map((board, k) => {
    const start = boards.slice(0, k).reduce((n, b) => n + b.seedCells.length, 0);
    return seeds.slice(start, start + board.seedCells.length);
  });
  const read = (board: (typeof boards)[number], examples: readonly Example[], rect = board.rect) =>
    extractFeatures(board.img, rect).map((f) => rankOf(classify(f, examples)));

  it('ships seeds that match the current feature extractor', () => {
    boards.forEach((board, k) => {
      const fresh = extractFeatures(board.img, board.rect);
      expect(seedsFrom[k]!.map((e) => e.rank)).toEqual(board.seedCells.map((c) => board.ranks[c]));
      seedsFrom[k]!.forEach((example, i) => {
        const expected = fresh[board.seedCells[i]!]!;
        example.features.forEach((v, j) => expect(v).toBeCloseTo(expected[j]!, 3));
      });
    });
  });

  it.each([0, 1])('reads every cell of board %i, including the repeats it was not seeded with', (k) => {
    expect(read(boards[k]!, seeds)).toEqual(boards[k]!.ranks);
  });

  it.each([
    [0, 1],
    [1, 0],
  ])('reads board %i from board %i seeds alone: shared stages right, missing stages uncertain', (k, from) => {
    const known = new Set(seedsFrom[from]!.map((e) => e.rank));
    expect(read(boards[k]!, seedsFrom[from]!)).toEqual(boards[k]!.ranks.map((r) => (known.has(r) ? r : null)));
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 10])('reports held-out stage %i as uncertain, never as another stage', (heldOut) => {
    const known = seeds.filter((e) => e.rank !== heldOut);
    for (const board of boards) {
      expect(read(board, known)).toEqual(board.ranks.map((r) => (r === heldOut ? null : r)));
    }
  });

  it.each([
    [0, 1, { x: 6, y: -5, w: 10, h: -4 }],
    [0, 0.6, { x: -7, y: 8, w: -12, h: 9 }],
    [1, 0.6, { x: 12, y: 12, w: 0, h: 0 }],
    [1, 1, { x: -9, y: 7, w: 14, h: 6 }],
  ])('snaps a hand-drawn rect on board %i at %fx and reads every cell', (k, scale, jitter) => {
    const board = boards[k]!;
    const frame = scale === 1 ? board.img : downscale(board.img, scale);
    const drawn: Rect = {
      x: board.rect.x * scale + jitter.x,
      y: board.rect.y * scale + jitter.y,
      w: board.rect.w * scale + jitter.w,
      h: board.rect.h * scale + jitter.h,
    };
    const unsnapped = extractFeatures(frame, drawn).map((f) => classify(f, seeds));
    expect(unsnapped.filter((c, i) => c.kind === 'confident' && c.rank !== board.ranks[i])).toEqual([]);

    const cells = extractFeatures(frame, snapRect(frame, drawn, seeds)).map((f) => rankOf(classify(f, seeds)));
    expect(cells).toEqual(board.ranks);
  });

  describe('seed piles and seeds away from the cell they were labelled on', () => {
    const PILE = 1;
    const SEED = 2;
    const spawnCells = (ranks: readonly number[]) => ranks.flatMap((r, i) => (r === PILE || r === SEED ? [i] : []));

    it('reads board B piles and seeds under a box off by 8% of a cell, from one of each labelled on board A', () => {
      const [a, b] = boards;
      const fromA = extractFeatures(a!.img, a!.rect);
      const labels: Example[] = [
        { rank: PILE, features: fromA[8]! },
        { rank: SEED, features: fromA[9]! },
      ];
      const cell = b!.rect.w / 4;
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const rect = { ...b!.rect, x: b!.rect.x + 0.08 * dx * cell, y: b!.rect.y + 0.08 * dy * cell };
        const features = extractFeatures(b!.img, rect);
        const cells = spawnCells(b!.ranks);
        expect(cells.map((i) => rankOf(classify(features[i]!, labels)))).toEqual(cells.map((i) => b!.ranks[i]));
      }
    });

    describe('in the thumbnails of a live capture whose icons sit higher in row 1 and lower in row 4', () => {
      const thumbs = JSON.parse(readFileSync('samples/app-thumbnails.json', 'utf8')) as {
        image: string;
        size: number;
        xs: number[];
        ys: number[];
        ranks: number[];
      };
      const img = decodePng(readFileSync(`samples/${thumbs.image}`));
      const cellPx = thumbs.size / CROP_FRACTION;
      // Each thumbnail is one cell crop, so read it as cell 0 of a board placed around it.
      const features = thumbs.ranks.map(
        (_, i) =>
          extractFeatures(img, {
            x: thumbs.xs[i % 4]! - (cellPx - thumbs.size) / 2,
            y: thumbs.ys[Math.floor(i / 4)]! - (cellPx - thumbs.size) / 2,
            w: 4 * cellPx,
            h: 4 * cellPx,
          })[0]!,
      );
      const cells = spawnCells(thumbs.ranks);

      it('reads every seed pile and seed from the shipped seeds', () => {
        expect(cells.map((i) => rankOf(classify(features[i]!, seeds)))).toEqual(cells.map((i) => thumbs.ranks[i]));
      });

      it('never reads the seed at row 4 column 2 as a seed pile, even with this capture\'s piles labelled', () => {
        const labelled = [...seeds, { rank: PILE, features: features[2]! }, { rank: PILE, features: features[12]! }];
        expect(rankOf(classify(features[13]!, labelled))).not.toBe(PILE);
      });
    });
  });

  describe('a capture whose board box is 6.4% short and 0.1 cell low (measured from a live misread)', () => {
    const misdrawn = (rect: Rect): Rect => {
      const cell = rect.h / 4;
      return { x: rect.x, y: rect.y + 0.103 * cell, w: rect.w, h: rect.h * 0.936 };
    };

    it.each([0, 1])('snaps board %i back and reads every cell', (k) => {
      const board = boards[k]!;
      const snapped = snapRect(board.img, misdrawn(board.rect), seeds);
      expect(read(board, seeds, snapped)).toEqual(board.ranks);
    });

    it.each([0, 1])('never reads a cell of board %i wrong-confidently from labels taken on the misdrawn box', (k) => {
      const board = boards[k]!;
      const features = extractFeatures(board.img, misdrawn(board.rect));
      const firstOfEachRank = new Map<number, number>();
      board.ranks.forEach((rank, cell) => firstOfEachRank.has(rank) || firstOfEachRank.set(rank, cell));
      const labelled: Example[] = [...firstOfEachRank].map(([rank, cell]) => ({ rank, features: features[cell]! }));
      const wrong = features
        .map((f, cell) => ({ cell, read: classify(f, labelled), truth: board.ranks[cell] }))
        .filter(({ read, truth }) => read.kind === 'confident' && read.rank !== truth);
      expect(wrong).toEqual([]);
    });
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
