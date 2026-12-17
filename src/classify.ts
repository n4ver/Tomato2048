import { alignedDistance, type Features } from './features.ts';
import type { Board, Rank } from './game';

export interface Example {
  readonly rank: Rank;
  readonly features: Features;
}

export interface Match {
  readonly rank: Rank;
  readonly distance: number;
}

export type CellRecognition =
  | { readonly kind: 'confident'; readonly rank: Rank; readonly distance: number }
  | { readonly kind: 'uncertain'; readonly best: Match | null; readonly runnerUp: Match | null }
  | { readonly kind: 'confirmed'; readonly rank: Rank };

// Tuned with `npm run eval` for zero wrong-confident reads.
export const MAX_DISTANCE = 0.08;
export const MIN_MARGIN = 0.0125;

function nearestByClass(features: Features, examples: readonly Example[]): Match[] {
  const nearest = new Map<Rank, number>();
  for (const example of examples) {
    const d = alignedDistance(features, example.features);
    if (d < (nearest.get(example.rank) ?? Infinity)) nearest.set(example.rank, d);
  }
  return [...nearest].map(([rank, d]) => ({ rank, distance: d })).sort((a, b) => a.distance - b.distance);
}

export function classify(features: Features, examples: readonly Example[]): CellRecognition {
  const [best = null, runnerUp = null] = nearestByClass(features, examples);
  const clear =
    best !== null &&
    best.distance <= MAX_DISTANCE &&
    (runnerUp === null || runnerUp.distance - best.distance >= MIN_MARGIN);
  return clear ? { kind: 'confident', rank: best.rank, distance: best.distance } : { kind: 'uncertain', best, runnerUp };
}

export function toBoard(
  cells: readonly CellRecognition[],
): { ok: true; board: Board } | { ok: false; unresolved: number[] } {
  const board: Rank[] = [];
  const unresolved: number[] = [];
  cells.forEach((cell, i) => (cell.kind === 'uncertain' ? unresolved.push(i) : board.push(cell.rank)));
  return unresolved.length > 0 ? { ok: false, unresolved } : { ok: true, board };
}
