import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from '../scripts/png.mjs';
import { classify, toBoard } from '../src/classify';
import { extractFeatures, type Rect } from '../src/features';
import { DEFAULT_RULES, type Direction } from '../src/game';
import { expectimax } from '../src/solver';

const meta = JSON.parse(readFileSync('samples/sample-board.json', 'utf8')) as {
  rect: Rect;
  ranks: number[];
  expectedBest: Direction;
};

it('the generated sample reads back as its layout and recommends the intended move', () => {
  const features = extractFeatures(decodePng(readFileSync('samples/sample-board.png')), meta.rect);
  const examples = [...new Set(meta.ranks)].map((rank) => ({
    rank,
    features: features[meta.ranks.indexOf(rank)]!,
  }));
  const result = toBoard(features.map((f) => classify(f, examples)));
  expect(result).toEqual({ ok: true, board: meta.ranks });
  expect(expectimax(meta.ranks, { rules: DEFAULT_RULES }).best).toBe(meta.expectedBest);
});
