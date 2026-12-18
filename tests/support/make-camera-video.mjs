// Writes tests/fixtures/camera.y4m: a few frames of one flat color, which the phone project's Chromium serves as the
// camera (--use-file-for-fake-video-capture). Usage: node tests/support/make-camera-video.mjs [R G B]
// The default is the color the Match test expects; keep it in step with CAMERA_RGB in tests/support/camera.ts.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [r, g, b] = process.argv.slice(2).map(Number).length === 3 ? process.argv.slice(2).map(Number) : [34, 139, 160];
const WIDTH = 64, HEIGHT = 48, FRAMES = 5;

// BT.601 limited range, the usual y4m convention.
const y = Math.round(16 + (65.481 * r + 128.553 * g + 24.966 * b) / 255);
const u = Math.round(128 + (-37.797 * r - 74.203 * g + 112 * b) / 255);
const v = Math.round(128 + (112 * r - 93.786 * g - 18.214 * b) / 255);

const header = Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F30:1 Ip A1:1 C420jpeg\n`);
const frame = Buffer.concat([
  Buffer.from('FRAME\n'),
  Buffer.alloc(WIDTH * HEIGHT, y),
  Buffer.alloc((WIDTH / 2) * (HEIGHT / 2), u),
  Buffer.alloc((WIDTH / 2) * (HEIGHT / 2), v),
]);
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'camera.y4m');
writeFileSync(out, Buffer.concat([header, ...Array.from({ length: FRAMES }, () => frame)]));
console.log(`wrote ${out} (${r}, ${g}, ${b})`);
