import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from './png.mjs';
import { extractFeatures, FEATURE_LENGTH } from '../src/features.ts';

const meta = JSON.parse(readFileSync(new URL('../samples/real-board.json', import.meta.url), 'utf8'));
const img = decodePng(readFileSync(new URL(`../samples/${meta.image}`, import.meta.url)));
const features = extractFeatures(img, meta.rect);
const examples = meta.seedCells.map((cell) => ({
  rank: meta.ranks[cell],
  features: features[cell].map((v) => Math.round(v * 1e4) / 1e4),
}));

const out = new URL('../src/seed-examples.json', import.meta.url);
writeFileSync(out, JSON.stringify({ featureLength: FEATURE_LENGTH, examples }) + '\n');
console.log(`wrote ${examples.length} examples to ${out.pathname}`);
