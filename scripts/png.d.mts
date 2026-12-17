export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export function decodePng(buf: Uint8Array): RgbaImage;
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer;
