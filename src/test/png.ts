import { inflateSync } from 'node:zlib';

// Reads the size and the colours of a small PNG image: 8-bit RGB or RGBA, or a palette, not interlaced.

const SIGNATURE = '89504e470d0a1a0a';

export interface PngImage {
  width: number;
  height: number;
  /** Lower-case #rrggbb of every pixel, or of every palette entry. */
  colours: Set<string>;
}

function paeth(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft;
  const [dl, du, dul] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
  if (dl <= du && dl <= dul) return left;
  return du <= dul ? up : upLeft;
}

function unfilter(raw: Buffer, stride: number, height: number, channels: number): Buffer {
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= channels ? (out[at - channels] ?? 0) : 0;
      const up = y > 0 ? (out[at - stride] ?? 0) : 0;
      const upLeft = x >= channels && y > 0 ? (out[at - stride - channels] ?? 0) : 0;
      const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter] ?? 0;
      out[at] = ((raw[y * (stride + 1) + 1 + x] ?? 0) + predicted) & 255;
    }
  }
  return out;
}

function coloursOf(bytes: Buffer, step: number): Set<string> {
  const colours = new Set<string>();
  for (let at = 0; at + 3 <= bytes.length; at += step) colours.add(`#${bytes.toString('hex', at, at + 3)}`);
  return colours;
}

export function readPng(file: Buffer): PngImage {
  if (file.toString('hex', 0, 8) !== SIGNATURE) throw new Error('not a PNG file');
  const chunks: { type: string; data: Buffer }[] = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    chunks.push({ type: file.toString('latin1', at + 4, at + 8), data: file.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  const dataOf = (type: string): Buffer => Buffer.concat(chunks.filter((c) => c.type === type).map((c) => c.data));

  const header = dataOf('IHDR');
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, colourType, interlace] = [header.readUInt8(8), header.readUInt8(9), header.readUInt8(12)];
  if (colourType === 3) return { width, height, colours: coloursOf(dataOf('PLTE'), 3) };
  if (depth !== 8 || interlace !== 0 || (colourType !== 2 && colourType !== 6)) {
    throw new Error(`a PNG of depth ${depth}, colour type ${colourType} and interlace ${interlace} is not read here`);
  }
  const channels = colourType === 6 ? 4 : 3;
  const pixels = unfilter(inflateSync(dataOf('IDAT')), width * channels, height, channels);
  return { width, height, colours: coloursOf(pixels, channels) };
}
