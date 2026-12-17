// Measures icon recognition across board positions and capture conditions.
// Run with `npm run eval`.
//
// Task "first board": read every cell from the shipped seed examples, as the page does on the first frame.
// Task "held out": drop one stage from the seeds and read that stage's cells, which must come out uncertain.
// Task "spawn": label one seed pile and one seed, then decide pile or seed for every other pile and seed cell.
// Each row counts confident-correct / uncertain / wrong-confident reads.
import { readFileSync } from 'node:fs';
import { decodePng } from './png.mjs';
import { CROP_FRACTION, distance, extractFeatures, GRID } from '../src/features.ts';
import { classify, MAX_DISTANCE, MIN_MARGIN } from '../src/classify.ts';

const PILE = 1;
const SEED = 2;
const samples = new URL('../samples/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, samples), 'utf8'));
const readPng = (name) => decodePng(readFileSync(new URL(name, samples)));
const seeds = JSON.parse(readFileSync(new URL('../src/seed-examples.json', import.meta.url), 'utf8')).examples;

// Each board is a list of cells, each with the board rect whose cell `index` is that cell's crop.
const boards = readJson('real-boards.json').map((b, k) => ({
  name: `board ${'AB'[k]}`,
  img: readPng(b.image),
  ranks: b.ranks,
  seeded: new Set(b.seedCells),
  cells: b.ranks.map((_, index) => ({ rect: b.rect, index })),
  geometry: true,
}));
const thumbs = readJson('app-thumbnails.json');
const cellPx = thumbs.size / CROP_FRACTION;
boards.push({
  name: 'app thumbnails',
  img: readPng(thumbs.image),
  ranks: thumbs.ranks,
  seeded: new Set(),
  cells: thumbs.ranks.map((_, i) => ({
    rect: {
      x: thumbs.xs[i % 4] - (cellPx - thumbs.size) / 2,
      y: thumbs.ys[Math.floor(i / 4)] - (cellPx - thumbs.size) / 2,
      w: 4 * cellPx,
      h: 4 * cellPx,
    },
    index: 0,
  })),
  // The thumbnails hold only the crop, so conditions that move the crop do not apply.
  geometry: false,
});

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const jitter = (amount, trial) => {
  const random = mulberry32(trial + 1);
  return (r) => {
    const cell = r.w / 4;
    return { ...r, x: r.x + (2 * random() - 1) * amount * cell, y: r.y + (2 * random() - 1) * amount * cell };
  };
};
const CONDITIONS = [
  { name: 'exact', scale: 1 },
  { name: 'jitter ±4%', scale: 1, moves: true, trials: 4, rect: (trial) => jitter(0.04, trial) },
  { name: 'jitter ±8%', scale: 1, moves: true, trials: 4, rect: (trial) => jitter(0.08, trial) },
  { name: 'height 6% short', scale: 1, moves: true, rect: () => (r) => ({ ...r, y: r.y + 0.03 * r.h, h: 0.94 * r.h }) },
  { name: 'downscale 0.6', scale: 0.6 },
  { name: 'downscale 0.4', scale: 0.4 },
];

function downscale(img, s) {
  const width = Math.round(img.width * s);
  const height = Math.round(img.height * s);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const acc = [0, 0, 0, 0];
      let n = 0;
      for (let yy = Math.floor(y / s); yy < Math.min(img.height, Math.ceil((y + 1) / s)); yy++) {
        for (let xx = Math.floor(x / s); xx < Math.min(img.width, Math.ceil((x + 1) / s)); xx++) {
          for (let k = 0; k < 4; k++) acc[k] += img.data[(yy * img.width + xx) * 4 + k];
          n++;
        }
      }
      data.set(acc.map((v) => v / n), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const scaleRect = (r, s) => ({ x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s });

// One entry per condition trial: the features of every cell of every board that the condition applies to.
const instances = CONDITIONS.flatMap((cond) =>
  Array.from({ length: cond.trials ?? 1 }, (_, trial) => {
    const move = cond.rect?.(trial) ?? ((r) => r);
    const read = boards
      .filter((b) => b.geometry || !cond.moves)
      .map((b) => {
        const img = cond.scale === 1 ? b.img : downscale(b.img, cond.scale);
        const features = b.cells.map(({ rect, index }) => extractFeatures(img, move(scaleRect(rect, cond.scale)))[index]);
        return { board: b, features };
      });
    return { cond, read };
  }),
);

function shiftDistance(maxShift) {
  return (a, b) => {
    let best = Infinity;
    for (let dy = -maxShift; dy <= maxShift; dy++) {
      for (let dx = -maxShift; dx <= maxShift; dx++) {
        let sum = 0;
        let n = 0;
        for (let y = Math.max(0, -dy); y < Math.min(GRID, GRID - dy); y++) {
          for (let x = Math.max(0, -dx); x < Math.min(GRID, GRID - dx); x++) {
            const i = (y * GRID + x) * 3;
            const j = ((y + dy) * GRID + x + dx) * 3;
            for (let k = 0; k < 3; k++) sum += (a[i + k] - b[j + k]) ** 2;
            n += 3;
          }
        }
        best = Math.min(best, sum / n);
      }
    }
    return Math.sqrt(best);
  };
}

const VARIANTS = [
  { name: 'plain RMS', dist: distance },
  { name: 'shift ±1 bin', dist: shiftDistance(1) },
  { name: 'shift ±2 bins', dist: shiftDistance(2) },
  { name: 'shift ±3 bins', dist: shiftDistance(3) },
];

// A read is the truth plus the nearest distance per class, sorted.
function nearestByClass(dist, f, examples) {
  const nearest = new Map();
  for (const e of examples) nearest.set(e.rank, Math.min(nearest.get(e.rank) ?? Infinity, dist(f, e.features)));
  return [...nearest].map(([rank, d]) => ({ rank, d })).sort((a, b) => a.d - b.d);
}

// Calls `visit(task, cond, truth, features, examples, target)` for every read, where target names the read board.
function eachRead(visit) {
  for (const { cond, read } of instances) {
    for (const { board, features } of read) {
      features.forEach((f, cell) => {
        if (cond.name === 'exact' && board.seeded.has(cell)) return;
        visit('first board', cond.name, board.ranks[cell], f, seeds, board.name);
      });
      features.forEach((f, cell) => {
        const truth = board.ranks[cell];
        if (seeds.some((e) => e.rank === truth)) {
          visit('held out', cond.name, truth, f, seeds.filter((e) => e.rank !== truth), board.name);
        }
      });
    }
    const spawnCells = read.flatMap(({ board, features }) =>
      features.flatMap((f, cell) => ([PILE, SEED].includes(board.ranks[cell]) ? [{ board, cell, f }] : [])),
    );
    const labelSets = [{ from: null, examples: seeds.filter((e) => e.rank === PILE || e.rank === SEED) }];
    for (const pile of spawnCells.filter((c) => c.board.ranks[c.cell] === PILE)) {
      for (const seed of spawnCells.filter((c) => c.board === pile.board && c.board.ranks[c.cell] === SEED)) {
        labelSets.push({
          from: [pile, seed],
          examples: [
            { rank: PILE, features: pile.f },
            { rank: SEED, features: seed.f },
          ],
        });
      }
    }
    for (const { from, examples } of labelSets) {
      for (const target of spawnCells) {
        if (from?.includes(target)) continue;
        visit('spawn', cond.name, target.board.ranks[target.cell], target.f, examples, target.board.name);
      }
    }
  }
}

const emptyCounts = () => ({ all: [0, 0, 0], pile: [0, 0, 0], seed: [0, 0, 0] });
function tally(table, task, cond, truth, outcome) {
  const key = `${task}|${cond}`;
  const row = (table[key] ??= emptyCounts());
  const slot = { cc: 0, unc: 1, wc: 2 }[outcome];
  row.all[slot]++;
  if (truth === PILE) row.pile[slot]++;
  if (truth === SEED) row.seed[slot]++;
}

const outcomeOf = (ranked, truth, t, m) => {
  const [best, runnerUp] = ranked;
  if (!best || best.d > t || (runnerUp && runnerUp.d - best.d < m)) return 'unc';
  return best.rank === truth ? 'cc' : 'wc';
};

// Pick the thresholds with zero wrong-confident reads anywhere that keep the most pile and seed reads
// confident-correct. On that plateau take the widest margin, then the middle of the distance range,
// so the distance limit sits as far from the nearest wrong read as from the farthest needed right one.
function tune(reads) {
  const plateau = [];
  let top = -1;
  for (let t = 0.01; t <= 0.2001; t += 0.0025) {
    for (let m = 0; m <= 0.1001; m += 0.0025) {
      let wrong = 0;
      let score = 0;
      for (const r of reads) {
        const o = outcomeOf(r.ranked, r.truth, t, m);
        if (o === 'wc') wrong++;
        else if (o === 'cc' && (r.truth === PILE || r.truth === SEED)) score++;
      }
      if (wrong > 0 || score < top) continue;
      if (score > top) plateau.length = 0;
      top = score;
      plateau.push({ t, m });
    }
  }
  if (plateau.length === 0) return null;
  const m = Math.max(...plateau.map((p) => p.m));
  const ts = plateau.filter((p) => p.m === m).map((p) => p.t);
  return { t: (Math.min(...ts) + Math.max(...ts)) / 2, m };
}

const fmt = ([cc, unc, wc]) => `${cc} / ${unc} / ${wc}`;
const rows = [];
const addRows = (variant, thresholds, table) => {
  for (const [key, c] of Object.entries(table)) {
    const [task, condition] = key.split('|');
    rows.push({ variant, thresholds, task, condition, 'all cc/unc/wc': fmt(c.all), pile: fmt(c.pile), seed: fmt(c.seed) });
  }
};

// How far the tuned thresholds sit from the first wrong-confident read: raise the distance limit to
// `wrong at distance`, or lower the margin to `wrong at margin`, and a wrong read turns confident.
function headroom(reads, { t, m }) {
  let wrongAtDistance = Infinity;
  let wrongAtMargin = -Infinity;
  for (const { ranked, truth } of reads) {
    const [best, runnerUp] = ranked;
    if (!best || best.rank === truth) continue;
    const margin = runnerUp ? runnerUp.d - best.d : Infinity;
    if (margin >= m) wrongAtDistance = Math.min(wrongAtDistance, best.d);
    if (best.d <= t) wrongAtMargin = Math.max(wrongAtMargin, margin);
  }
  return {
    thresholds: `${t.toFixed(4)} / ${m.toFixed(4)}`,
    'wrong at distance': wrongAtDistance.toFixed(4),
    'wrong at margin': wrongAtMargin === -Infinity ? 'none' : wrongAtMargin.toFixed(4),
  };
}

// Tune on the reads of two boards, then count wrong-confident and pile/seed confident-correct on the third.
function leaveOneOut(reads) {
  const out = {};
  for (const name of boards.map((b) => b.name)) {
    const held = reads.filter((r) => r.target === name);
    const best = tune(reads.filter((r) => r.target !== name));
    const outcomes = held.map((r) => ({ r, o: best ? outcomeOf(r.ranked, r.truth, best.t, best.m) : 'unc' }));
    const wrong = outcomes.filter(({ o }) => o === 'wc').length;
    const spawns = outcomes.filter(({ r }) => r.truth === PILE || r.truth === SEED);
    out[`held-out ${name}: wc, pile+seed cc`] = `${wrong}, ${spawns.filter(({ o }) => o === 'cc').length}/${spawns.length}`;
  }
  return out;
}

const checks = [];
const shipped = {};
eachRead((task, cond, truth, f, examples) => {
  const c = classify(f, examples);
  tally(shipped, task, cond, truth, c.kind !== 'confident' ? 'unc' : c.rank === truth ? 'cc' : 'wc');
});
addRows('shipped classify()', `${MAX_DISTANCE} / ${MIN_MARGIN}`, shipped);

for (const v of VARIANTS) {
  const reads = [];
  eachRead((task, cond, truth, f, examples, target) =>
    reads.push({ task, cond, truth, target, ranked: nearestByClass(v.dist, f, examples) }),
  );
  const best = tune(reads);
  const table = {};
  for (const r of reads) tally(table, r.task, r.cond, r.truth, best ? outcomeOf(r.ranked, r.truth, best.t, best.m) : 'unc');
  addRows(v.name, best ? `${best.t.toFixed(4)} / ${best.m.toFixed(4)}` : 'none safe', table);
  if (best) checks.push({ variant: v.name, ...headroom(reads, best), ...leaveOneOut(reads) });
}

console.log('Counts are confident-correct / uncertain / wrong-confident. Thresholds are max distance / min margin.');
console.log('Prototype variants use the thresholds the eval tuned for zero wrong-confident reads over every row.');
for (const task of ['first board', 'held out', 'spawn']) {
  console.log(`\nTask: ${task}`);
  console.table(rows.filter((r) => r.task === task).map(({ task: _, ...r }) => r));
}
console.log('\nThreshold headroom, and wrong-confident reads on a board left out of tuning');
console.table(checks);
