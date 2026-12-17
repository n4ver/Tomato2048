import { DIRECTIONS, emptyCells, slide, type Board, type Direction, type Rules } from './game';

export interface SolverOptions {
  readonly rules: Rules;
  readonly depth?: number;
  readonly probCutoff?: number;
}

export type Scores = Record<Direction, number | null>;

export interface Recommendation {
  readonly best: Direction | null;
  readonly scores: Scores;
  readonly afterMove: Board | null;
}

export const PROB_CUTOFF = 1e-4;
export const GAME_OVER_SCORE = -1000;
const WEIGHTS = { empty: 2.7, monotonic: 1, smooth: 0.1, corner: 1 };

export function adaptiveDepth(board: Board, rules: Rules): number {
  const roomiest = Math.max(
    0,
    ...DIRECTIONS.map((dir) => slide(board, dir, rules))
      .filter((next) => next.moved)
      .map((next) => emptyCells(next.board).length),
  );
  return roomiest > 5 ? 3 : 4;
}

export function expectimax(board: Board, opts: SolverOptions): Recommendation {
  const { rules } = opts;
  const cutoff = opts.probCutoff ?? PROB_CUTOFF;
  const depth = opts.depth ?? adaptiveDepth(board, rules);

  const maxNode = (b: Board, d: number, prob: number): number => {
    if (d === 0) return heuristic(b);
    let best = -Infinity;
    for (const dir of DIRECTIONS) {
      const next = slide(b, dir, rules);
      if (next.moved) best = Math.max(best, chanceNode(next.board, d, prob));
    }
    return best === -Infinity ? GAME_OVER_SCORE : best;
  };

  const chanceNode = (b: Board, d: number, prob: number): number => {
    if (prob < cutoff) return heuristic(b);
    const empties = emptyCells(b);
    let total = 0;
    for (const cell of empties) {
      for (const { rank, p } of rules.spawn) {
        const next = b.slice();
        next[cell] = rank;
        total += p * maxNode(next, d - 1, (prob * p) / empties.length);
      }
    }
    return total / empties.length;
  };

  const scores: Scores = { up: null, down: null, left: null, right: null };
  let best: Direction | null = null;
  let afterMove: Board | null = null;
  for (const dir of DIRECTIONS) {
    const next = slide(board, dir, rules);
    if (!next.moved) continue;
    const score = chanceNode(next.board, depth, 1);
    scores[dir] = score;
    if (best === null || score > scores[best]!) {
      best = dir;
      afterMove = next.board;
    }
  }
  return { best, scores, afterMove };
}

function heuristic(b: Board): number {
  let empty = 0;
  let monotonic = 0;
  let smooth = 0;
  let max = 0;
  for (let i = 0; i < 16; i++) {
    const r = b[i]!;
    if (r === 0) empty++;
    if (r > max) max = r;
  }
  for (let line = 0; line < 4; line++) {
    let incRow = 0;
    let decRow = 0;
    let incCol = 0;
    let decCol = 0;
    for (let k = 0; k < 3; k++) {
      const row = b[line * 4 + k]!;
      const rowNext = b[line * 4 + k + 1]!;
      const col = b[k * 4 + line]!;
      const colNext = b[(k + 1) * 4 + line]!;
      if (rowNext > row) incRow += rowNext - row;
      else decRow += row - rowNext;
      if (colNext > col) incCol += colNext - col;
      else decCol += col - colNext;
      if (row !== 0 && rowNext !== 0) smooth -= Math.abs(row - rowNext);
      if (col !== 0 && colNext !== 0) smooth -= Math.abs(col - colNext);
    }
    monotonic -= Math.min(incRow, decRow) + Math.min(incCol, decCol);
  }
  const corner = [b[0], b[3], b[12], b[15]].includes(max) ? max : 0;
  return (
    WEIGHTS.empty * empty +
    WEIGHTS.monotonic * monotonic +
    WEIGHTS.smooth * smooth +
    WEIGHTS.corner * corner
  );
}
