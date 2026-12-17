import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, slide, type Board, type Rules } from '../src/game';
import { expectimax } from '../src/solver';

const rules: Rules = DEFAULT_RULES;

describe('expectimax', () => {
  it('returns no move when no direction is legal', () => {
    const stuck: Board = [
      1, 2, 1, 2,
      2, 1, 2, 1,
      1, 2, 1, 2,
      2, 1, 2, 1,
    ];
    expect(expectimax(stuck, { rules })).toEqual({
      best: null,
      scores: { up: null, down: null, left: null, right: null },
      afterMove: null,
    });
  });

  it('returns the only legal direction', () => {
    const board: Board = [
      1, 2, 3, 0,
      2, 3, 1, 0,
      3, 1, 2, 0,
      1, 2, 3, 0,
    ];
    const result = expectimax(board, { rules });
    expect(result.best).toBe('right');
    expect(result.scores).toMatchObject({ up: null, down: null, left: null });
    expect(result.afterMove).toEqual(slide(board, 'right', rules).board);
  });

  it('prefers the axis that merges and frees space over a legal move that does not', () => {
    const board: Board = [
      1, 2, 1, 2,
      2, 1, 2, 1,
      1, 2, 1, 2,
      3, 3, 0, 4,
    ];
    const result = expectimax(board, { rules });
    expect(result.scores.up).toBeNull();
    expect(result.scores.down).not.toBeNull();
    expect(['left', 'right']).toContain(result.best);
    expect(result.scores[result.best!]!).toBeGreaterThan(result.scores.down!);
  });

  it('weights each spawn rank by its probability at the chance node', () => {
    const board: Board = [
      3, 2, 1, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ];
    const downScore = (spawn: Rules['spawn']) =>
      expectimax(board, { rules: { ...rules, spawn }, depth: 1 }).scores.down!;
    const onlyPiles = downScore([{ rank: 1, p: 1 }]);
    const onlySeeds = downScore([{ rank: 2, p: 1 }]);
    const mixed = downScore([
      { rank: 1, p: 0.7 },
      { rank: 2, p: 0.3 },
    ]);
    expect(onlyPiles).not.toBeCloseTo(onlySeeds, 3);
    expect(mixed).toBeCloseTo(0.7 * onlyPiles + 0.3 * onlySeeds, 9);
  });
});
