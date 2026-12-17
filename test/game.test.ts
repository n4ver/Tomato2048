import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  emptyCells,
  inferSpawn,
  slide,
  spawn,
  spawnDistFromSingleSeedShare,
  type Board,
  type Rules,
} from '../src/game';
import { seededRandom } from './random';

const rules: Rules = { ...DEFAULT_RULES, n: 8 };
const row = (cells: number[]): Board => [...cells, ...Array<number>(12).fill(0)];
const firstRow = (board: Board) => board.slice(0, 4);

describe('slide', () => {
  it.each([
    [[1, 1, 1, 1], [2, 2, 0, 0]],
    [[1, 1, 2, 0], [2, 2, 0, 0]],
    [[0, 1, 1, 1], [2, 1, 0, 0]],
    [[2, 0, 0, 2], [3, 0, 0, 0]],
    [[3, 2, 1, 1], [3, 2, 2, 0]],
  ])('left %j -> %j (one merge per tile, priority toward the move)', (input, expected) => {
    expect(firstRow(slide(row(input), 'left', rules).board)).toEqual(expected);
  });

  it('moves in each direction', () => {
    const board: Board = [
      1, 0, 0, 1,
      0, 0, 0, 0,
      0, 0, 0, 0,
      1, 0, 0, 2,
    ];
    expect(slide(board, 'left', rules).board).toEqual([
      2, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      1, 2, 0, 0,
    ]);
    expect(slide(board, 'right', rules).board).toEqual([
      0, 0, 0, 2,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 1, 2,
    ]);
    expect(slide(board, 'up', rules).board).toEqual([
      2, 0, 0, 1,
      0, 0, 0, 2,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ]);
    expect(slide(board, 'down', rules).board).toEqual([
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 1,
      2, 0, 0, 2,
    ]);
  });

  it('reports a move that changes nothing as illegal', () => {
    const board = row([3, 1, 2, 0]);
    const result = slide(board, 'left', rules);
    expect(result.moved).toBe(false);
    expect(result.board).toEqual(board);
    expect(slide(board, 'up', rules).moved).toBe(false);
  });

  it('does not merge two top-stage tiles by default', () => {
    expect(slide(row([8, 8, 0, 0]), 'left', rules).moved).toBe(false);
    expect(slide(row([0, 8, 0, 8]), 'left', rules).board.slice(0, 4)).toEqual([8, 8, 0, 0]);
  });

  it('merges two top-stage tiles into one when topStageMerges is on', () => {
    const merging: Rules = { ...rules, topStageMerges: true };
    expect(firstRow(slide(row([8, 8, 0, 0]), 'left', merging).board)).toEqual([8, 0, 0, 0]);
  });
});

describe('emptyCells', () => {
  it('lists empty indices', () => {
    expect(emptyCells(row([1, 0, 2, 0]))).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });
});

describe('spawn', () => {
  it('places one tile from the spawn distribution into an empty cell', () => {
    const board = row([1, 2, 3, 4]);
    const random = seededRandom(7);
    const counts = new Map<number, number>();
    const cellsHit = new Set<number>();
    const trials = 4000;
    for (let t = 0; t < trials; t++) {
      const next = spawn(board, rules, random);
      const added = next.flatMap((r, i) => (r === board[i] ? [] : [i]));
      expect(added).toHaveLength(1);
      const cell = added[0]!;
      expect(board[cell]).toBe(0);
      cellsHit.add(cell);
      counts.set(next[cell]!, (counts.get(next[cell]!) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1, 2]);
    expect(counts.get(2)! / trials).toBeCloseTo(0.1, 1);
    expect(cellsHit.size).toBe(12);
  });

  it('honours an edited single-seed share', () => {
    const allSeeds: Rules = { ...rules, spawn: spawnDistFromSingleSeedShare(1) };
    const next = spawn(row([1, 1, 1, 0]), allSeeds, seededRandom(1));
    expect(next.filter((r) => r === 2)).toHaveLength(1);
  });
});

describe('inferSpawn', () => {
  it('finds the move and the spawned rank between two settled boards', () => {
    const prev = row([1, 1, 0, 3]);
    const next = [...slide(prev, 'left', rules).board];
    next[9] = 2;
    expect(inferSpawn(prev, next, rules)).toEqual({ dir: 'left', cell: 9, rank: 2 });
  });

  it('returns null when no single move plus one spawn explains the change', () => {
    expect(inferSpawn(row([1, 1, 0, 3]), row([4, 4, 4, 4]), rules)).toBeNull();
  });
});
