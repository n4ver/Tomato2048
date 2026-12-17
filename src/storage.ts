import type { Example } from './classify';
import { FEATURE_LENGTH } from './features';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const isExample = (v: unknown): v is Example =>
  isRecord(v) &&
  Number.isInteger(v.rank) &&
  (v.rank as number) >= 0 &&
  Array.isArray(v.features) &&
  v.features.length === FEATURE_LENGTH &&
  v.features.every((x) => typeof x === 'number' && Number.isFinite(x));

export function parseExamples(raw: unknown): Example[] | null {
  if (!isRecord(raw) || raw.featureLength !== FEATURE_LENGTH || !Array.isArray(raw.examples)) return null;
  return raw.examples.every(isExample) ? raw.examples : null;
}

export function serializeExamples(examples: readonly Example[]): string {
  return JSON.stringify({ featureLength: FEATURE_LENGTH, examples });
}
