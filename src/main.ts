import { snapRect } from './align';
import { classify, toBoard, type CellRecognition } from './classify';
import { cellCrop, extractFeatures, type Rect } from './features';
import { DIRECTIONS, inferSpawn, spawnDistFromSingleSeedShare, type Board, type Direction, type Rules } from './game';
import seedJson from './seed-examples.json';
import { adaptiveDepth, expectimax, type Recommendation } from './solver';
import {
  loadExamples,
  loadRect,
  loadSettings,
  loadStages,
  parseExamples,
  saveExamples,
  saveRect,
  saveSettings,
  saveStages,
} from './storage';
import './style.css';
import { IDLE, watchStep, type Frame, type WatchState } from './watch';

const SAMPLE_MS = 250;
const THUMB_PX = 64;
const MIN_DRAG_PX = 20;
const ARROWS: Record<Direction, string> = { up: '↑', down: '↓', left: '←', right: '→' };
const WATCH_LABELS: Record<WatchState['kind'], string> = {
  idle: 'Idle',
  watching: 'Watching for your next move',
  changing: 'Board is changing',
  settled: 'Board settled',
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  startCapture: byId<HTMLButtonElement>('start-capture'),
  stopCapture: byId<HTMLButtonElement>('stop-capture'),
  file: byId<HTMLInputElement>('file'),
  reselect: byId<HTMLButtonElement>('reselect'),
  status: byId<HTMLParagraphElement>('status'),
  live: byId<HTMLVideoElement>('live'),
  selectPanel: byId<HTMLElement>('select-panel'),
  frame: byId<HTMLCanvasElement>('frame'),
  rectInputs: (['x', 'y', 'w', 'h'] as const).map((k) => [k, byId<HTMLInputElement>(`rect-${k}`)] as const),
  useBoard: byId<HTMLButtonElement>('use-board'),
  boardPanel: byId<HTMLElement>('board-panel'),
  unresolved: byId<HTMLParagraphElement>('unresolved'),
  cells: byId<HTMLDivElement>('cells'),
  resultPanel: byId<HTMLElement>('result-panel'),
  arrow: byId<HTMLSpanElement>('arrow'),
  moveName: byId<HTMLSpanElement>('move-name'),
  scores: byId<HTMLTableElement>('scores'),
  afterBlock: byId<HTMLDivElement>('after-block'),
  after: byId<HTMLDivElement>('after'),
  heuristicNote: byId<HTMLParagraphElement>('heuristic-note'),
  spawnStats: byId<HTMLParagraphElement>('spawn-stats'),
  stages: byId<HTMLTextAreaElement>('stages'),
  saveStages: byId<HTMLButtonElement>('save-stages'),
  seedShare: byId<HTMLInputElement>('seed-share'),
  topMerges: byId<HTMLInputElement>('top-merges'),
  exampleCount: byId<HTMLSpanElement>('example-count'),
  clearExamples: byId<HTMLButtonElement>('clear-examples'),
  restoreExamples: byId<HTMLButtonElement>('restore-examples'),
  saveDebug: byId<HTMLButtonElement>('save-debug'),
};

type Source =
  | { readonly kind: 'capture'; readonly stream: MediaStream }
  | { readonly kind: 'image'; readonly image: HTMLImageElement; readonly url: string };

interface Snapshot {
  readonly region: HTMLCanvasElement;
  readonly rect: Rect;
  readonly features: Frame;
  cells: CellRecognition[];
  counted: boolean;
}

let source: Source | null = null;
let boardRect = loadRect();
let alignedSize: { width: number; height: number } | null = null;
let selection: { frame: ImageData; rect: Rect | null } | null = null;
let watch: WatchState = IDLE;
let timer: number | undefined;
let snapshot: Snapshot | null = null;
let lastBoard: Board | null = null;
let stages = loadStages();
let settings = loadSettings();
let examples = loadExamples(seedJson);
const spawnCounts = { piles: 0, seeds: 0 };

const rules = (): Rules => ({
  n: stages.length,
  topStageMerges: settings.topStageMerges,
  spawn: spawnDistFromSingleSeedShare(settings.singleSeedShare),
});
const usableExamples = () => examples.filter((e) => e.rank <= stages.length);
const stageName = (rank: number) => (rank === 0 ? 'Empty' : (stages[rank - 1] ?? `Stage ${rank}`));
const cellName = (i: number) => `row ${Math.floor(i / 4) + 1} col ${(i % 4) + 1}`;

function sourceElement(src: Source): CanvasImageSource {
  return src.kind === 'capture' ? ui.live : src.image;
}

function sourceSize(src: Source): { width: number; height: number } {
  return src.kind === 'capture'
    ? { width: ui.live.videoWidth, height: ui.live.videoHeight }
    : { width: src.image.naturalWidth, height: src.image.naturalHeight };
}

const toPixels = (r: Rect, s: { width: number; height: number }): Rect => ({
  x: r.x * s.width,
  y: r.y * s.height,
  w: r.w * s.width,
  h: r.h * s.height,
});
const toUnit = (r: Rect, s: { width: number; height: number }): Rect => ({
  x: r.x / s.width,
  y: r.y / s.height,
  w: r.w / s.width,
  h: r.h / s.height,
});

function grab(src: Source, area: Rect): { canvas: HTMLCanvasElement; image: ImageData; rect: Rect } {
  const size = sourceSize(src);
  const x0 = Math.max(0, Math.floor(area.x));
  const y0 = Math.max(0, Math.floor(area.y));
  const width = Math.max(1, Math.min(size.width, Math.ceil(area.x + area.w)) - x0);
  const height = Math.max(1, Math.min(size.height, Math.ceil(area.y + area.h)) - y0);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(sourceElement(src), x0, y0, width, height, 0, 0, width, height);
  return {
    canvas,
    image: ctx.getImageData(0, 0, width, height),
    rect: { x: area.x - x0, y: area.y - y0, w: area.w, h: area.h },
  };
}

function useSource(next: Source) {
  source = next;
  snapshot = null;
  lastBoard = null;
  ui.reselect.disabled = false;
  ui.saveDebug.disabled = false;
  ui.stopCapture.hidden = next.kind !== 'capture';
  ui.live.hidden = next.kind !== 'capture';
  ui.boardPanel.hidden = true;
  ui.resultPanel.hidden = true;
  if (!boardRect) {
    enterSelection();
    return;
  }
  const size = sourceSize(next);
  const { image } = grab(next, { x: 0, y: 0, w: size.width, h: size.height });
  boardRect = toUnit(snapRect(image, toPixels(boardRect, size), usableExamples()), size);
  alignedSize = size;
  saveRect(boardRect);
  startWatching();
}

function releaseSource() {
  stopWatching();
  if (source?.kind === 'capture') {
    source.stream.getTracks().forEach((t) => t.stop());
    ui.live.srcObject = null;
  }
  if (source?.kind === 'image') URL.revokeObjectURL(source.url);
  source = null;
}

async function startCapture() {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch (err) {
    ui.status.textContent = `Capture did not start: ${(err as Error).message}`;
    return;
  }
  releaseSource();
  ui.live.srcObject = stream;
  ui.status.textContent = 'Waiting for the first captured frame.';
  await ui.live.play();
  if (ui.live.videoWidth === 0) {
    await new Promise((resolve) => ui.live.addEventListener('loadeddata', resolve, { once: true }));
  }
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    if (source?.kind === 'capture' && source.stream === stream) stopCapture();
  });
  useSource({ kind: 'capture', stream });
}

function stopCapture() {
  releaseSource();
  ui.stopCapture.hidden = true;
  ui.live.hidden = true;
  ui.reselect.disabled = true;
  ui.saveDebug.disabled = true;
  ui.status.textContent = 'Capture stopped.';
}

function loadFile(file: File) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    releaseSource();
    useSource({ kind: 'image', image, url });
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    ui.status.textContent = 'That file could not be read as an image.';
  };
  image.src = url;
}

function startWatching() {
  stopWatching();
  ui.selectPanel.hidden = true;
  timer = window.setInterval(sample, SAMPLE_MS);
  sample();
}

function stopWatching() {
  window.clearInterval(timer);
  timer = undefined;
  watch = watchStep(watch, { type: 'reset' });
}

function sample() {
  if (!source || !boardRect) return;
  const size = sourceSize(source);
  if (size.width === 0) return;
  const started = performance.now();
  const pixels = toPixels(boardRect, size);
  const { canvas, image, rect } = grab(source, pixels);
  const frame = extractFeatures(image, rect);
  watch = watchStep(watch, { type: 'frame', frame });
  const frameMs = performance.now() - started;
  if (watch.kind === 'settled') onSettled(canvas, rect, frame);
  const resized =
    alignedSize && (alignedSize.width !== size.width || alignedSize.height !== size.height)
      ? ` The frame changed size from ${alignedSize.width}×${alignedSize.height} since the board was aligned, so the board box may be off. Click Reselect board.`
      : '';
  ui.status.textContent =
    `${WATCH_LABELS[watch.kind]}. Frame ${size.width}×${size.height}, board ${Math.round(pixels.w)}×${Math.round(pixels.h)} px. ` +
    `Frame processing ${frameMs.toFixed(1)} ms.${resized}`;
}

function onSettled(region: HTMLCanvasElement, rect: Rect, features: Frame) {
  const known = usableExamples();
  snapshot = { region, rect, features, cells: features.map((f) => classify(f, known)), counted: false };
  renderBoard();
  recommend();
}

function label(cell: number, rank: number) {
  if (!snapshot) return;
  examples = [...examples, { rank, features: snapshot.features[cell]! }];
  saveExamples(examples);
  snapshot.cells[cell] = { kind: 'confirmed', rank };
  reclassify();
}

function reclassify() {
  renderExampleCount();
  if (!snapshot) return;
  const known = usableExamples();
  const { features } = snapshot;
  snapshot.cells = snapshot.cells.map((c, i) => (c.kind === 'confirmed' ? c : classify(features[i]!, known)));
  renderBoard();
  recommend();
}

function recommend() {
  if (!snapshot) return;
  const result = toBoard(snapshot.cells);
  if (!result.ok) {
    ui.unresolved.hidden = false;
    ui.unresolved.textContent = `Recommendation on hold. Pick the stage for: ${result.unresolved.map(cellName).join(', ')}.`;
    ui.resultPanel.hidden = true;
    return;
  }
  ui.unresolved.hidden = true;
  if (!snapshot.counted && lastBoard) {
    const spawned = inferSpawn(lastBoard, result.board, rules());
    if (spawned?.rank === 1) spawnCounts.piles++;
    if (spawned?.rank === 2) spawnCounts.seeds++;
  }
  snapshot.counted = true;
  lastBoard = result.board;
  const started = performance.now();
  const recommendation = expectimax(result.board, { rules: rules() });
  renderResult(recommendation, adaptiveDepth(result.board, rules()), performance.now() - started);
}

function renderBoard() {
  if (!snapshot) return;
  const { region, rect, cells } = snapshot;
  ui.boardPanel.hidden = false;
  ui.cells.replaceChildren(
    ...cells.map((cell, i) => {
      const box = document.createElement('div');
      box.className = `cell ${cell.kind}`;

      const thumb = document.createElement('canvas');
      thumb.width = THUMB_PX;
      thumb.height = THUMB_PX;
      const crop = cellCrop(rect, i);
      thumb.getContext('2d')!.drawImage(region, crop.x, crop.y, crop.w, crop.h, 0, 0, THUMB_PX, THUMB_PX);

      const text = document.createElement('div');
      text.textContent =
        cell.kind === 'uncertain'
          ? cell.best
            ? `Unsure, maybe ${stageName(cell.best.rank)}`
            : 'Unknown'
          : `${stageName(cell.rank)}${cell.kind === 'confirmed' ? ' (set)' : ''}`;

      const picker = document.createElement('select');
      picker.setAttribute('aria-label', `Stage at ${cellName(i)}`);
      if (cell.kind === 'uncertain') picker.add(new Option('Pick stage…', '', true, true));
      for (let rank = 0; rank <= stages.length; rank++) {
        picker.add(new Option(stageName(rank), String(rank), false, cell.kind !== 'uncertain' && cell.rank === rank));
      }
      picker.onchange = () => label(i, Number(picker.value));

      box.append(thumb, text, picker);
      return box;
    }),
  );
}

function renderResult(rec: Recommendation, depth: number, ms: number) {
  ui.resultPanel.hidden = false;
  ui.arrow.textContent = rec.best ? ARROWS[rec.best] : '×';
  ui.moveName.textContent = rec.best ? rec.best[0]!.toUpperCase() + rec.best.slice(1) : 'No legal move. The board is stuck.';
  ui.scores.replaceChildren(
    ...DIRECTIONS.map((dir) => {
      const row = document.createElement('tr');
      row.className = dir === rec.best ? 'best' : '';
      row.insertCell().textContent = `${ARROWS[dir]} ${dir}`;
      row.insertCell().textContent = rec.scores[dir]?.toFixed(2) ?? 'not possible';
      return row;
    }),
  );
  ui.afterBlock.hidden = rec.afterMove === null;
  ui.after.replaceChildren(
    ...(rec.afterMove ?? []).map((rank) => {
      const box = document.createElement('div');
      box.className = rank === 0 ? 'cell empty' : 'cell';
      box.textContent = stageName(rank);
      return box;
    }),
  );
  ui.heuristicNote.textContent = `Expectimax search ${depth} moves deep with a hand-tuned score, computed in ${ms.toFixed(0)} ms. It is a heuristic, not a proven optimal move.`;
  const spawns = spawnCounts.piles + spawnCounts.seeds;
  ui.spawnStats.textContent = spawns
    ? `Spawns seen this session: ${spawnCounts.piles} ${stageName(1)}, ${spawnCounts.seeds} ${stageName(2)} (${Math.round((100 * spawnCounts.seeds) / spawns)}% ${stageName(2)}).`
    : '';
}

function enterSelection() {
  if (!source) return;
  const size = sourceSize(source);
  if (size.width === 0) return;
  stopWatching();
  const { image } = grab(source, { x: 0, y: 0, w: size.width, h: size.height });
  selection = { frame: image, rect: boardRect ? toPixels(boardRect, size) : null };
  ui.frame.width = image.width;
  ui.frame.height = image.height;
  ui.selectPanel.hidden = false;
  ui.status.textContent = 'Select the board.';
  drawSelection();
}

function drawSelection() {
  if (!selection) return;
  const ctx = ui.frame.getContext('2d')!;
  ctx.putImageData(selection.frame, 0, 0);
  const { rect } = selection;
  ui.useBoard.disabled = !rect || rect.w < MIN_DRAG_PX || rect.h < MIN_DRAG_PX;
  for (const [key, input] of ui.rectInputs) input.value = rect ? rect[key].toFixed(0) : '';
  if (!rect) return;
  const px = Math.max(1, ui.frame.width / Math.max(1, ui.frame.clientWidth));
  ctx.lineWidth = 2 * px;
  ctx.strokeStyle = '#00e05a';
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  ctx.lineWidth = px;
  ctx.setLineDash([4 * px, 3 * px]);
  for (let i = 0; i < 16; i++) {
    const c = cellCrop(rect, i);
    ctx.strokeRect(c.x, c.y, c.w, c.h);
  }
  ctx.setLineDash([]);
}

function canvasPoint(e: PointerEvent) {
  const box = ui.frame.getBoundingClientRect();
  return {
    x: ((e.clientX - box.left) * ui.frame.width) / box.width,
    y: ((e.clientY - box.top) * ui.frame.height) / box.height,
  };
}

let dragFrom: { x: number; y: number } | null = null;

ui.frame.addEventListener('pointerdown', (e) => {
  if (!selection) return;
  ui.frame.setPointerCapture(e.pointerId);
  dragFrom = canvasPoint(e);
});

ui.frame.addEventListener('pointermove', (e) => {
  if (!selection || !dragFrom) return;
  const to = canvasPoint(e);
  selection.rect = {
    x: Math.min(dragFrom.x, to.x),
    y: Math.min(dragFrom.y, to.y),
    w: Math.abs(to.x - dragFrom.x),
    h: Math.abs(to.y - dragFrom.y),
  };
  drawSelection();
});

ui.frame.addEventListener('pointerup', () => {
  if (!selection || !dragFrom) return;
  dragFrom = null;
  const { rect } = selection;
  if (rect && rect.w >= MIN_DRAG_PX && rect.h >= MIN_DRAG_PX) {
    selection.rect = snapRect(selection.frame, rect, usableExamples());
  }
  drawSelection();
});

for (const [key, input] of ui.rectInputs) {
  input.addEventListener('change', () => {
    if (!selection?.rect || !Number.isFinite(input.valueAsNumber)) return;
    selection.rect = { ...selection.rect, [key]: input.valueAsNumber };
    drawSelection();
  });
}

ui.useBoard.addEventListener('click', () => {
  if (!source || !selection?.rect) return;
  alignedSize = sourceSize(source);
  boardRect = toUnit(selection.rect, alignedSize);
  saveRect(boardRect);
  selection = null;
  snapshot = null;
  lastBoard = null;
  startWatching();
});

ui.startCapture.addEventListener('click', () => void startCapture());
ui.stopCapture.addEventListener('click', stopCapture);
ui.reselect.addEventListener('click', enterSelection);
ui.saveDebug.addEventListener('click', saveDebugSnapshot);

function saveDebugSnapshot() {
  if (!source) return;
  const size = sourceSize(source);
  const { canvas } = grab(source, { x: 0, y: 0, w: size.width, h: size.height });
  const report = {
    savedAt: new Date().toISOString(),
    frameSize: size,
    alignedSize,
    boardRectUnit: boardRect,
    boardRectPx: boardRect && toPixels(boardRect, size),
    stages,
    settings,
    cells: snapshot?.cells ?? null,
    examples,
    framePng: canvas.toDataURL('image/png'),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `tomato2048-debug-${report.savedAt.replace(/[:.]/g, '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
ui.file.addEventListener('change', () => {
  const file = ui.file.files?.[0];
  if (file) loadFile(file);
  ui.file.value = '';
});

ui.saveStages.addEventListener('click', () => {
  const next = ui.stages.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (next.length < 2) {
    ui.stages.setCustomValidity('List at least two stages.');
    ui.stages.reportValidity();
    return;
  }
  ui.stages.setCustomValidity('');
  stages = next;
  saveStages(stages);
  reclassify();
});

ui.seedShare.addEventListener('change', () => {
  const pct = Math.min(100, Math.max(0, ui.seedShare.valueAsNumber || 0));
  ui.seedShare.value = String(pct);
  settings = { ...settings, singleSeedShare: pct / 100 };
  saveSettings(settings);
  recommend();
});

ui.topMerges.addEventListener('change', () => {
  settings = { ...settings, topStageMerges: ui.topMerges.checked };
  saveSettings(settings);
  recommend();
});

ui.clearExamples.addEventListener('click', () => {
  examples = [];
  saveExamples(examples);
  reclassify();
});

ui.restoreExamples.addEventListener('click', () => {
  examples = parseExamples(seedJson) ?? [];
  saveExamples(examples);
  reclassify();
});

function renderExampleCount() {
  ui.exampleCount.textContent = `${examples.length} labelled examples stored. `;
}

ui.stages.value = stages.join('\n');
ui.seedShare.value = String(Math.round(settings.singleSeedShare * 100));
ui.topMerges.checked = settings.topStageMerges;
renderExampleCount();
