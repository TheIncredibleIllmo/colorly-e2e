import { crc32, deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const bytesOf = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** A PNG of vertical bands of flat color, as wide as each other: a "photo" whose color at any place is known. */
export function bandsPng(hexes: string[], width = 600, height = 400): Buffer {
  const row = Buffer.alloc(1 + width * 3); // the first byte is the row's filter: none
  for (let x = 0; x < width; x++) row.set(bytesOf(hexes[Math.floor((x * hexes.length) / width)]), 1 + x * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits a channel, RGB
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

/** How far apart two colors are on their most different channel (0 to 255). */
export function channelGap(a: string, b: string): number {
  const [x, y] = [bytesOf(a), bytesOf(b)];
  return Math.max(...x.map((value, i) => Math.abs(value - y[i])));
}

/** A random color away from black and white, so it is never mistaken for a dark or a light one. */
export function randomHex(): string {
  return `#${Array.from({ length: 3 }, () => (64 + Math.floor(Math.random() * 150)).toString(16)).join('')}`.toUpperCase();
}
