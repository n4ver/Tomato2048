import type { CellRecognition, Example } from './classify';
import type { Features } from './features';
import type { Board, Direction, Rules } from './game';

export type TrackResult =
  | {
      readonly kind: 'tracked';
      readonly dir: Direction;
      readonly spawn: number;
      readonly cells: readonly CellRecognition[];
    }
  | { readonly kind: 'lost'; readonly reason: string };

export function track(
  _prev: Board,
  _prevFrame: readonly Features[],
  _next: readonly Features[],
  _examples: readonly Example[],
  _rules: Rules,
): TrackResult {
  return { kind: 'lost', reason: 'not implemented' };
}
