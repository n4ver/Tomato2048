import type { Example } from './classify';
import { FEATURE_LENGTH, type Rect } from './features';
import { DEFAULT_RULES } from './game';

export const DEFAULT_STAGES: readonly string[] = [
  'Seed pile',
  'Seed',
  'Sprout',
  'Seedling',
  'Young plant',
  'Bud',
  'Flower',
  'Green tomato',
  'Ripening tomato',
  'Ripe tomato',
  'Red tomato'
];

export interface Settings {
  readonly topStageMerges: boolean;
  readonly singleSeedShare: number;
}

export const DEFAULT_SETTINGS: Settings = {
  topStageMerges: DEFAULT_RULES.topStageMerges,
  singleSeedShare: DEFAULT_RULES.spawn.find((s) => s.rank === 2)?.p ?? 0,
};

const KEYS = {
  stages: 'tomato2048.v2.stages',
  examples: 'tomato2048.v2.examples',
  rect: 'tomato2048.boardRect',
  settings: 'tomato2048.settings',
} as const;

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

function parseStages(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || !raw.every((s) => typeof s === 'string' && s.trim() !== '')) return null;
  return raw.length >= 2 ? raw : null;
}

function parseRect(raw: unknown): Rect | null {
  if (!isRecord(raw)) return null;
  const { x, y, w, h } = raw;
  const unit = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
  return unit(x) && unit(y) && unit(w) && unit(h) && w > 0 && h > 0 ? { x, y, w, h } : null;
}

function parseSettings(raw: unknown): Settings | null {
  if (!isRecord(raw)) return null;
  const { topStageMerges, singleSeedShare } = raw;
  return typeof topStageMerges === 'boolean' &&
    typeof singleSeedShare === 'number' &&
    singleSeedShare >= 0 &&
    singleSeedShare <= 1
    ? { topStageMerges, singleSeedShare }
    : null;
}

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

export const loadStages = (): string[] => parseStages(read(KEYS.stages)) ?? [...DEFAULT_STAGES];
export const saveStages = (stages: readonly string[]) => write(KEYS.stages, stages);

export const loadExamples = (seed: unknown): Example[] => parseExamples(read(KEYS.examples)) ?? parseExamples(seed) ?? [];
export const saveExamples = (examples: readonly Example[]) =>
  write(KEYS.examples, { featureLength: FEATURE_LENGTH, examples });

export const loadRect = (): Rect | null => parseRect(read(KEYS.rect));
export const saveRect = (rect: Rect) => write(KEYS.rect, rect);

export const loadSettings = (): Settings => parseSettings(read(KEYS.settings)) ?? DEFAULT_SETTINGS;
export const saveSettings = (settings: Settings) => write(KEYS.settings, settings);
