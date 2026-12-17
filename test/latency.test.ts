import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from '../scripts/png.mjs';
import { classify } from '../src/classify';
import { extractFeatures, type ImageLike } from '../src/features';
import { DEFAULT_RULES, type Board } from '../src/game';
import seedJson from '../src/seed-examples.json';
import { adaptiveDepth, expectimax } from '../src/solver';
import { parseExamples } from '../src/storage';
import { IDLE, watchStep } from '../src/watch';

const RUNS = 7;

function timeIt(fn: () => void, runs: number): { medianMs: string; maxMs: string } {
  fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { medianMs: times[runs >> 1]!.toFixed(2), maxMs: times[runs - 1]!.toFixed(2) };
}

it('recommends well under a second on typical boards', () => {
  const boards: Record<string, Board> = {
    sparse: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
    realBoard: [7, 6, 3, 2, 3, 4, 2, 1, 1, 2, 0, 0, 0, 0, 0, 0],
    realBoard2: [7, 10, 8, 6, 5, 4, 2, 1, 1, 2, 1, 2, 0, 0, 0, 0],
    halfFull: [6, 5, 4, 3, 1, 2, 3, 2, 0, 1, 0, 0, 0, 0, 1, 0],
    tight: [6, 5, 4, 3, 1, 2, 3, 2, 2, 1, 4, 1, 0, 0, 1, 0],
    oneEmpty: [6, 5, 4, 3, 1, 2, 3, 2, 2, 1, 4, 1, 3, 5, 1, 0],
    mergesOpenSpace: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 0, 0, 0, 0],
    worstOfRandomSweep: [1, 4, 4, 0, 0, 6, 5, 1, 1, 5, 3, 0, 1, 4, 4, 5],
  };
  const rows = Object.entries(boards).map(([name, board]) => ({
    name,
    depth: adaptiveDepth(board, DEFAULT_RULES),
    ...timeIt(() => expect(expectimax(board, { rules: DEFAULT_RULES }).best).not.toBeNull(), RUNS),
  }));
  console.table(rows);
  for (const row of rows) expect(Number(row.maxMs)).toBeLessThan(1000);
}, 30_000);

it('processes a captured frame in a few milliseconds', () => {
  const img = decodePng(readFileSync('samples/real-board.png'));
  const boardRegion = (scale: number): ImageLike => {
    const size = Math.round(417 * scale);
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const src = ((246 + Math.floor(y / scale)) * img.width + 92 + Math.floor(x / scale)) * 4;
        data.set(img.data.subarray(src, src + 4), (y * size + x) * 4);
      }
    }
    return { data, width: size, height: size };
  };
  const rows = [1, 2].map((scale) => {
    const region = boardRegion(scale);
    const rect = { x: 0, y: 0, w: region.width, h: region.height };
    let state = watchStep(IDLE, { type: 'frame', frame: extractFeatures(region, rect) });
    return {
      boardPx: region.width,
      ...timeIt(() => {
        state = watchStep(state, { type: 'frame', frame: extractFeatures(region, rect) });
      }, 50),
    };
  });
  console.table(rows);
  for (const row of rows) expect(Number(row.maxMs)).toBeLessThan(50);
});

it('reads all 16 cells against about 60 examples well under 50 ms', () => {
  const a = decodePng(readFileSync('samples/real-board.png'));
  const b = decodePng(readFileSync('samples/real-board-2.png'));
  const labelled = [-6, 0, 6].flatMap((dx) =>
    extractFeatures(a, { x: 92 + dx, y: 246, w: 417, h: 417 }).map((features, i) => ({ rank: i, features })),
  );
  const examples = [...parseExamples(seedJson)!, ...labelled];
  const frame = extractFeatures(b, { x: 95, y: 215, w: 417, h: 417 });
  const row = { examples: examples.length, ...timeIt(() => frame.forEach((f) => classify(f, examples)), 15) };
  console.table([row]);
  expect(Number(row.maxMs)).toBeLessThan(50);
});
