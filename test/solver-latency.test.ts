import { expect, it } from 'vitest';
import { DEFAULT_RULES, type Board } from '../src/game';
import { adaptiveDepth, expectimax } from '../src/solver';

const BUDGET_MS = 1000;
const RUNS = 7;

const boards: Record<string, Board> = {
  sparse: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
  realBoard: [6, 5, 3, 2, 3, 4, 2, 1, 1, 2, 0, 0, 0, 0, 0, 0],
  halfFull: [6, 5, 4, 3, 1, 2, 3, 2, 0, 1, 0, 0, 0, 0, 1, 0],
  tight: [6, 5, 4, 3, 1, 2, 3, 2, 2, 1, 4, 1, 0, 0, 1, 0],
  oneEmpty: [6, 5, 4, 3, 1, 2, 3, 2, 2, 1, 4, 1, 3, 5, 1, 0],
};

it('recommends well under a second on typical boards', () => {
  const rows = Object.entries(boards).map(([name, board]) => {
    expectimax(board, { rules: DEFAULT_RULES });
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      const result = expectimax(board, { rules: DEFAULT_RULES });
      times.push(performance.now() - start);
      expect(result.best).not.toBeNull();
    }
    times.sort((a, b) => a - b);
    return { name, depth: adaptiveDepth(board), medianMs: times[RUNS >> 1]!, maxMs: times[RUNS - 1]! };
  });
  console.table(rows.map((r) => ({ ...r, medianMs: r.medianMs.toFixed(1), maxMs: r.maxMs.toFixed(1) })));
  for (const row of rows) expect(row.maxMs).toBeLessThan(BUDGET_MS);
});
