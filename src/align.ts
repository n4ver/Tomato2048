import type { Example } from './classify';
import { distance, extractFeatures, type ImageLike, type Rect } from './features';

const COARSE_RANGE = 0.12;
const COARSE_STEP = 0.03;
const FINE_START = 0.04;
const FINE_END = 0.005;
const MAX_FINE_ROUNDS = 100;

export function snapRect(img: ImageLike, rect: Rect, examples: readonly Example[]): Rect {
  if (examples.length === 0) return rect;
  const cost = (r: Rect) =>
    extractFeatures(img, r).reduce(
      (sum, f) => sum + examples.reduce((min, e) => Math.min(min, distance(f, e.features)), Infinity),
      0,
    );
  const cell = Math.min(rect.w, rect.h) / 4;
  let best = rect;
  let bestCost = cost(rect);
  const consider = (candidate: Rect) => {
    const c = cost(candidate);
    if (c >= bestCost) return false;
    best = candidate;
    bestCost = c;
    return true;
  };

  for (let dy = -COARSE_RANGE; dy <= COARSE_RANGE + 1e-9; dy += COARSE_STEP) {
    for (let dx = -COARSE_RANGE; dx <= COARSE_RANGE + 1e-9; dx += COARSE_STEP) {
      consider({ ...rect, x: rect.x + dx * cell, y: rect.y + dy * cell });
    }
  }

  let step = FINE_START * cell;
  for (let round = 0; round < MAX_FINE_ROUNDS && step >= FINE_END * cell; round++) {
    let improved = false;
    for (const key of ['x', 'y', 'w', 'h'] as const) {
      for (const sign of [-1, 1]) {
        improved = consider({ ...best, [key]: best[key] + sign * step }) || improved;
      }
    }
    if (!improved) step /= 2;
  }
  return best;
}
