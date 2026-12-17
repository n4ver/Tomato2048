import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng, type RgbaImage } from '../scripts/png.mjs';
import { toBoard, type CellRecognition } from '../src/classify';
import { extractFeatures, type Features, type Rect } from '../src/features';
import { DEFAULT_RULES, DIRECTIONS, emptyCells, slide, type Board, type Rank } from '../src/game';
import seedJson from '../src/seed-examples.json';
import { parseExamples } from '../src/storage';
import { track, type TrackResult } from '../src/track';
import { seededRandom } from './random';

interface RealBoard {
  image: string;
  rect: Rect;
  ranks: number[];
}
const [metaA, metaB] = JSON.parse(readFileSync('samples/real-boards.json', 'utf8')) as RealBoard[];
const imgA = decodePng(readFileSync('samples/real-board.png'));
const imgB = decodePng(readFileSync('samples/real-board-2.png'));
const seeds = parseExamples(seedJson)!;
const rules = DEFAULT_RULES;

// Every tile of one stage is the same sprite in the game, so each rank renders from one fixed cell of a real
// screenshot. Seed piles and seeds come from cells that the shipped examples were not taken from.
interface Sprite {
  img: RgbaImage;
  rect: Rect;
  cell: number;
  recolor?: boolean;
}
const SPRITES: Record<Rank, Sprite> = {
  0: { img: imgB, rect: metaB!.rect, cell: 12 },
  1: { img: imgA, rect: metaA!.rect, cell: 8 },
  2: { img: imgB, rect: metaB!.rect, cell: 9 },
  3: { img: imgA, rect: metaA!.rect, cell: 4 },
  4: { img: imgB, rect: metaB!.rect, cell: 5 },
  5: { img: imgB, rect: metaB!.rect, cell: 4 },
  6: { img: imgB, rect: metaB!.rect, cell: 3 },
  7: { img: imgB, rect: metaB!.rect, cell: 0 },
  8: { img: imgB, rect: metaB!.rect, cell: 2 },
  // No screenshot shows stage 9, so it is the green tomato with its green and blue channels swapped.
  9: { img: imgB, rect: metaB!.rect, cell: 2, recolor: true },
  10: { img: imgB, rect: metaB!.rect, cell: 1 },
};

function render(board: Board, sprites = SPRITES): RgbaImage {
  const out = { width: imgB.width, height: imgB.height, data: new Uint8Array(imgB.data) };
  const dst = metaB!.rect;
  const size = Math.round(dst.w / 4);
  board.forEach((rank, cell) => {
    const s = sprites[rank]!;
    const pitch = s.rect.w / 4;
    const sx = Math.round(s.rect.x + (s.cell % 4) * pitch);
    const sy = Math.round(s.rect.y + Math.floor(s.cell / 4) * pitch);
    const dx = Math.round(dst.x + (cell % 4) * (dst.w / 4));
    const dy = Math.round(dst.y + Math.floor(cell / 4) * (dst.w / 4));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = ((sy + y) * s.img.width + sx + x) * 4;
        const [r, g, b] = s.img.data.subarray(i, i + 3);
        out.data.set(s.recolor ? [r!, b!, g!] : [r!, g!, b!], ((dy + y) * out.width + dx + x) * 4);
      }
    }
  });
  return out;
}

// The board boxes a live capture reads with: exact, the box measured from the user's misread (6.4% short and
// 0.1 cell low), and a box shifted by a few pixels.
const cellB = metaB!.rect.h / 4;
const READ_RECTS: Record<string, Rect> = {
  exact: metaB!.rect,
  'short and low': { ...metaB!.rect, y: metaB!.rect.y + 0.103 * cellB, h: metaB!.rect.h * 0.936 },
  shifted: { ...metaB!.rect, x: metaB!.rect.x + 0.08 * cellB, y: metaB!.rect.y - 0.06 * cellB },
};

const read = (board: Board, rect: Rect): Features[] => extractFeatures(render(board), rect);

function move(board: Board, random: () => number): { board: Board; spawn: number } | null {
  const moves = DIRECTIONS.map((dir) => slide(board, dir, rules)).filter((m) => m.moved);
  if (moves.length === 0) return null;
  const slid = moves[Math.floor(random() * moves.length)]!.board.slice();
  const empties = emptyCells(slid);
  const spawn = empties[Math.floor(random() * empties.length)]!;
  slid[spawn] = random() < 0.5 ? 1 : 2;
  return { board: slid, spawn };
}

const wrongCells = (cells: readonly CellRecognition[], truth: Board) =>
  cells.flatMap((c, i) => (c.kind !== 'uncertain' && c.rank !== truth[i] ? [i] : []));

describe('track', () => {
  it.each(Object.keys(READ_RECTS))(
    'follows a simulated game from real-board-2.png with no labels added, box %s',
    (rectName) => {
      const rect = READ_RECTS[rectName]!;
      const outcomes = { tracked: 0, lost: 0, uncertainSpawn: 0, uncertainOther: 0, wrong: 0 };
      for (let game = 0; game < 10; game++) {
        const random = seededRandom(100 + game);
        let board: Board = metaB!.ranks;
        let frame = read(board, rect);
        for (let step = 0; step < 25; step++) {
          const next = move(board, random);
          if (!next) break;
          const nextFrame = read(next.board, rect);
          const result = track(board, frame, nextFrame, seeds, rules);
          if (result.kind === 'lost') {
            outcomes.lost++;
          } else {
            outcomes.tracked++;
            outcomes.wrong += wrongCells(result.cells, next.board).length;
            result.cells.forEach((c, i) => {
              if (c.kind === 'uncertain') outcomes[i === next.spawn ? 'uncertainSpawn' : 'uncertainOther']++;
            });
          }
          board = next.board;
          frame = nextFrame;
        }
      }
      console.table({ [rectName]: outcomes });
      expect(outcomes).toMatchObject({ lost: 0, uncertainSpawn: 0, uncertainOther: 0, wrong: 0 });
    },
    30_000,
  );

  it('names a merged stage that has no example yet', () => {
    const before = [8, 8, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const after = [9, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0];
    const result = track(before, read(before, metaB!.rect), read(after, metaB!.rect), seeds, rules);
    expect(result.kind).toBe('tracked');
    expect(toBoard((result as Extract<TrackResult, { kind: 'tracked' }>).cells)).toEqual({ ok: true, board: after });
  });

  describe('falls back instead of guessing', () => {
    const expectLost = (prev: Board, prevFrame: Features[], nextFrame: Features[]) =>
      expect(track(prev, prevFrame, nextFrame, seeds, rules).kind).toBe('lost');

    it('after two moves inside one settle', () => {
      const random = seededRandom(7);
      let checked = 0;
      let board: Board = metaB!.ranks;
      for (let step = 0; step < 20; step++) {
        const first = move(board, random);
        const second = first && move(first.board, random);
        if (!second) break;
        expectLost(board, read(board, metaB!.rect), read(second.board, metaB!.rect));
        checked++;
        board = first.board;
      }
      expect(checked).toBe(20);
    });

    it('when the game merges two top-stage tiles that the rules keep apart', () => {
      const before = [10, 10, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const merged = [10, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
      expectLost(before, read(before, metaB!.rect), read(merged, metaB!.rect));
    });

    it('when the previous board had a misread tile that then moved', () => {
      const truth = [3, 0, 0, 5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const misread = truth.map((r, i) => (i === 0 ? 4 : r));
      const after = slide(truth, 'down', rules).board.map((r, i) => (i === 13 ? 1 : r));
      expectLost(misread, read(truth, metaB!.rect), read(after, metaB!.rect));
    });

    it('when a tile changes without any slide', () => {
      const before = metaB!.ranks;
      const changed = before.map((r, i) => (i === 5 ? 6 : r));
      expectLost(before, read(before, metaB!.rect), read(changed, metaB!.rect));
    });
  });
});
