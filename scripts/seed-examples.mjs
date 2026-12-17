import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from './png.mjs';
import { extractFeatures, FEATURE_LENGTH } from '../src/features.ts';

const samples = new URL('../samples/', import.meta.url);
const boards = JSON.parse(readFileSync(new URL('real-boards.json', samples), 'utf8'));
const examples = boards.flatMap((board) => {
  const features = extractFeatures(decodePng(readFileSync(new URL(board.image, samples))), board.rect);
  return board.seedCells.map((cell) => ({
    rank: board.ranks[cell],
    features: features[cell].map((v) => Math.round(v * 1e4) / 1e4),
  }));
});

const out = new URL('../src/seed-examples.json', import.meta.url);
writeFileSync(out, JSON.stringify({ featureLength: FEATURE_LENGTH, examples }) + '\n');
console.log(`wrote ${examples.length} examples to ${out.pathname}`);
