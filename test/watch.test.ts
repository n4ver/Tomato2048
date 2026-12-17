import { describe, expect, it } from 'vitest';
import { FEATURE_LENGTH } from '../src/features';
import { IDLE, watchStep, type Frame, type WatchState } from '../src/watch';

const frame = (cells: Record<number, number> = {}, base = 0.5): Frame =>
  Array.from({ length: 16 }, (_, i) => Array<number>(FEATURE_LENGTH).fill(cells[i] ?? base));

const A = frame();
const noisyA = frame({}, 0.505);
const B = frame({ 5: 0.9 });
const midAnimation = frame({ 5: 0.7, 6: 0.3 });

function run(frames: readonly Frame[], from: WatchState = IDLE) {
  const kinds: string[] = [];
  let state = from;
  for (const f of frames) {
    state = watchStep(state, { type: 'frame', frame: f });
    kinds.push(state.kind);
  }
  return { kinds, state };
}

const watchingA: WatchState = { kind: 'watching', stable: A };

describe('watchStep', () => {
  it('settles the first board once it has been still for three samples', () => {
    const { kinds, state } = run([A, A, A, A]);
    expect(kinds).toEqual(['changing', 'changing', 'settled', 'watching']);
    expect(state).toEqual({ kind: 'watching', stable: A });
  });

  it('ignores sample noise below the change threshold', () => {
    expect(run([noisyA, A, noisyA, noisyA], watchingA).kinds).toEqual(['watching', 'watching', 'watching', 'watching']);
  });

  it('detects a change confined to one cell and settles on the new board', () => {
    const { kinds, state } = run([B, B, B], watchingA);
    expect(kinds).toEqual(['changing', 'changing', 'settled']);
    expect(state).toEqual({ kind: 'settled', stable: B });
  });

  it('waits for the animation to finish before settling', () => {
    expect(run([midAnimation, B, B, midAnimation, B, B, B], watchingA).kinds).toEqual([
      'changing',
      'changing',
      'changing',
      'changing',
      'changing',
      'changing',
      'settled',
    ]);
  });

  it('returns to watching without settling when the board comes back unchanged', () => {
    const { kinds, state } = run([B, A, A, A], watchingA);
    expect(kinds).toEqual(['changing', 'changing', 'changing', 'watching']);
    expect(state).toEqual(watchingA);
  });

  it('goes idle on reset from any state', () => {
    expect(watchStep(watchingA, { type: 'reset' })).toEqual(IDLE);
    expect(watchStep({ kind: 'changing', stable: null, candidate: B, still: 2 }, { type: 'reset' })).toEqual(IDLE);
  });
});
