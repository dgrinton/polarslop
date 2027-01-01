/**
 * Smooth noise as a picture, for anything that covers much of the screen. It
 * looks like noise() and clouds() in particles.ts, but those take far longer to
 * work out, which slows down graphics chips that are built into processors.
 */
// @ts-types="@types/three"
import * as THREE from "three";

/** How much of the noise there is before it repeats. */
const PERIOD = 32;
/** Enough for a few pixels across the finest of it. */
const SIZE = 512;
/** As in clouds(), but so that each fits into the picture a whole number of times. */
const DETAIL = [
  { scale: 1, share: 0.55 },
  { scale: 74 / PERIOD, share: 0.3 },
  { scale: 163 / PERIOD, share: 0.15 },
];

/** Always the same, so that everyone sees the same mountain. */
function values(cells: number, seed: number) {
  return Float32Array.from(
    { length: cells ** 2 },
    () => (seed = seed * 16807 % 2147483647) / 2147483647,
  );
}

function drawNoise(scale: number, seed: number) {
  const cells = PERIOD * scale;
  const corners = values(cells, seed);
  const steps = Array.from({ length: SIZE }, (_, i) => {
    const at = (i + 0.5) / SIZE * cells;
    const from = Math.floor(at);
    const part = at - from;
    return {
      from: from % cells,
      next: (from + 1) % cells,
      part: part * part * (3 - 2 * part),
    };
  });
  const drawn = new Float32Array(SIZE ** 2);
  steps.forEach((row, j) => {
    const [top, bottom] = [row.from * cells, row.next * cells];
    steps.forEach(({ from, next, part }, i) => {
      const a = corners[top + from];
      const b = corners[bottom + from];
      const upper = a + (corners[top + next] - a) * part;
      const lower = b + (corners[bottom + next] - b) * part;
      drawn[j * SIZE + i] = upper + (lower - upper) * row.part;
    });
  });
  return drawn;
}

function drawPicture() {
  const layers = DETAIL.map(({ scale }, i) => drawNoise(scale, 4321 + i));
  const pixels = new Uint8Array(SIZE ** 2 * 2);
  for (let i = 0; i < SIZE ** 2; i++) {
    const clouds = DETAIL.reduce(
      (sum, d, k) => sum + d.share * layers[k][i],
      0,
    );
    pixels[2 * i] = Math.round(layers[0][i] * 255);
    pixels[2 * i + 1] = Math.round(clouds * 255);
  }
  const picture = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RGFormat);
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  return picture;
}

let picture: THREE.DataTexture | null = null;
/** For the uniform below. Drawn when it's first needed. */
export const noisePicture = () => picture ??= drawPicture();

/** For shaders: the same as NOISE, but out of the picture. */
export const DRAWN_NOISE = `
  uniform sampler2D noisePicture;
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    return texture2D(noisePicture, p / float(${PERIOD})).r;
  }
  float clouds(vec2 p) {
    return texture2D(noisePicture, p / float(${PERIOD})).g;
  }`;
