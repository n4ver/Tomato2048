export interface ImageLike {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type Features = readonly number[];

export const CROP_FRACTION = 0.65;
export const GRID = 12;
export const FEATURE_LENGTH = GRID * GRID * 3;

export function cellCrop(board: Rect, cell: number): Rect {
  const cw = board.w / 4;
  const ch = board.h / 4;
  const w = cw * CROP_FRACTION;
  const h = ch * CROP_FRACTION;
  return {
    x: board.x + (cell % 4) * cw + (cw - w) / 2,
    y: board.y + Math.floor(cell / 4) * ch + (ch - h) / 2,
    w,
    h,
  };
}

export function extractFeatures(img: ImageLike, board: Rect): Features[] {
  return Array.from({ length: 16 }, (_, cell) => cropFeatures(img, cellCrop(board, cell)));
}

export function distance(a: Features, b: Features): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - b[i]!;
    sum += d * d;
  }
  return Math.sqrt(sum / a.length);
}

function cropFeatures(img: ImageLike, crop: Rect): Features {
  const cols = binWeights(crop.x, crop.w, img.width);
  const rows = binWeights(crop.y, crop.h, img.height);
  const out = new Array<number>(FEATURE_LENGTH);
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let total = 0;
      for (const row of rows[gy]!) {
        for (const col of cols[gx]!) {
          const w = row.w * col.w;
          const i = (row.i * img.width + col.i) * 4;
          r += img.data[i]! * w;
          g += img.data[i + 1]! * w;
          b += img.data[i + 2]! * w;
          total += w;
        }
      }
      const o = (gy * GRID + gx) * 3;
      const scale = total > 0 ? 1 / (255 * total) : 0;
      out[o] = r * scale;
      out[o + 1] = g * scale;
      out[o + 2] = b * scale;
    }
  }
  return out;
}

function binWeights(start: number, length: number, limit: number): { i: number; w: number }[][] {
  const size = length / GRID;
  return Array.from({ length: GRID }, (_, bin) => {
    const a = start + bin * size;
    const b = a + size;
    const pixels: { i: number; w: number }[] = [];
    for (let i = Math.max(0, Math.floor(a)); i < Math.min(limit, Math.ceil(b)); i++) {
      pixels.push({ i, w: Math.min(b, i + 1) - Math.max(a, i) });
    }
    return pixels;
  });
}
