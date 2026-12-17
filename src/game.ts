export type Rank = number;
export type Board = readonly Rank[];
export type Direction = 'up' | 'down' | 'left' | 'right';
export type SpawnDist = readonly { readonly rank: Rank; readonly p: number }[];

export interface Rules {
  readonly n: number;
  readonly topStageMerges: boolean;
  readonly spawn: SpawnDist;
}

export const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

export const DEFAULT_RULES: Rules = {
  n: 10,
  topStageMerges: false,
  spawn: [
    { rank: 1, p: 0.9 },
    { rank: 2, p: 0.1 },
  ],
};

export function spawnDistFromSingleSeedShare(share: number): SpawnDist {
  return [
    { rank: 1, p: 1 - share },
    { rank: 2, p: share },
  ];
}

const range4 = [0, 1, 2, 3];
const LINES: Record<Direction, readonly (readonly number[])[]> = {
  left: range4.map((r) => range4.map((c) => r * 4 + c)),
  right: range4.map((r) => range4.map((c) => r * 4 + 3 - c)),
  up: range4.map((c) => range4.map((r) => r * 4 + c)),
  down: range4.map((c) => range4.map((r) => (3 - r) * 4 + c)),
};

export function slide(board: Board, dir: Direction, rules: Rules): { board: Board; moved: boolean } {
  const out = board.slice();
  let moved = false;
  for (const line of LINES[dir]) {
    const tiles = line.map((i) => board[i]!).filter((r) => r !== 0);
    const merged: Rank[] = [];
    for (let k = 0; k < tiles.length; k++) {
      const r = tiles[k]!;
      if (r === tiles[k + 1] && (r < rules.n || rules.topStageMerges)) {
        merged.push(Math.min(r + 1, rules.n));
        k++;
      } else {
        merged.push(r);
      }
    }
    line.forEach((cell, j) => {
      const r = merged[j] ?? 0;
      if (out[cell] !== r) moved = true;
      out[cell] = r;
    });
  }
  return { board: out, moved };
}

export function emptyCells(board: Board): number[] {
  const cells: number[] = [];
  board.forEach((r, i) => {
    if (r === 0) cells.push(i);
  });
  return cells;
}

export function spawn(board: Board, rules: Rules, random: () => number = Math.random): Board {
  const empties = emptyCells(board);
  const cell = empties[Math.floor(random() * empties.length)];
  if (cell === undefined) return board;
  let roll = random();
  const pick = rules.spawn.find(({ p }) => (roll -= p) < 0) ?? rules.spawn[rules.spawn.length - 1]!;
  const out = board.slice();
  out[cell] = pick.rank;
  return out;
}

export function inferSpawn(
  prev: Board,
  next: Board,
  rules: Rules,
): { dir: Direction; cell: number; rank: Rank } | null {
  for (const dir of DIRECTIONS) {
    const after = slide(prev, dir, rules);
    if (!after.moved) continue;
    const diff = after.board.flatMap((r, i) => (r === next[i] ? [] : [i]));
    const cell = diff[0];
    if (diff.length === 1 && cell !== undefined && after.board[cell] === 0) {
      return { dir, cell, rank: next[cell]! };
    }
  }
  return null;
}
