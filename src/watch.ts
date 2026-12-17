import { distance, type Features } from './features';

export type Frame = readonly Features[];

export type WatchState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'watching'; readonly stable: Frame }
  | { readonly kind: 'changing'; readonly stable: Frame | null; readonly candidate: Frame; readonly still: number }
  | { readonly kind: 'settled'; readonly stable: Frame };

export type WatchEvent = { readonly type: 'frame'; readonly frame: Frame } | { readonly type: 'reset' };

export const CHANGE_THRESHOLD = 0.02;
export const SETTLE_SAMPLES = 3;

export const IDLE: WatchState = { kind: 'idle' };

export function watchStep(state: WatchState, event: WatchEvent): WatchState {
  if (event.type === 'reset') return IDLE;
  const { frame } = event;
  switch (state.kind) {
    case 'idle':
      return { kind: 'changing', stable: null, candidate: frame, still: 1 };
    case 'watching':
    case 'settled':
      return sameFrame(frame, state.stable)
        ? { kind: 'watching', stable: state.stable }
        : { kind: 'changing', stable: state.stable, candidate: frame, still: 1 };
    case 'changing': {
      if (!sameFrame(frame, state.candidate)) return { ...state, candidate: frame, still: 1 };
      const still = state.still + 1;
      if (still < SETTLE_SAMPLES) return { ...state, still };
      if (state.stable !== null && sameFrame(state.candidate, state.stable)) {
        return { kind: 'watching', stable: state.stable };
      }
      return { kind: 'settled', stable: state.candidate };
    }
  }
}

function sameFrame(a: Frame, b: Frame): boolean {
  return a.every((cell, i) => distance(cell, b[i]!) <= CHANGE_THRESHOLD);
}
