import { resolve } from 'node:path';

/** The flat color of the fake camera's picture (tests/support/make-camera-video.mjs). */
export const CAMERA_RGB = { r: 34, g: 139, b: 160 };
export const CAMERA_HEX = '#228BA0';
/** How far the browser's video decoding may move each channel from the file's color. */
export const CAMERA_TOLERANCE = 12;
export const CAMERA_VIDEO = resolve(__dirname, '..', 'fixtures', 'camera.y4m');
