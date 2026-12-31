/**
 * Works out the waves of the drums in the music, a little crushed, like an old
 * sampler would. No recordings: it's all sums.
 */

export const DRUMS = [
  "kick",
  "snare",
  "ghost",
  "hat",
  "open",
  "crash",
  "conga",
  "bell",
  "shaker",
  "tom",
] as const;
export type Drum = typeof DRUMS[number];

/** Old samplers kept this many samples per second, in this many steps. */
const CRUSHED_RATE = 24000;
const STEPS = 2 ** 9;
/** Seconds to fade out at the end, so that it doesn't click. */
const FADE = 0.01;

const TAU = 2 * Math.PI;
const noise = () => Math.random() * 2 - 1;
const square = (t: number, pitch: number) => (t * pitch) % 1 < 0.5 ? 1 : -1;

/** Noise without its low parts. The sharper, the thinner. */
function hiss(sharpness: number) {
  const last = Array(sharpness).fill(0);
  return () => {
    let value = noise();
    for (let i = 0; i < sharpness; i++) {
      const change = (value - last[i]) / 2;
      last[i] = value;
      value = change;
    }
    return value;
  };
}

/** A note that falls from one pitch to another, given how quickly. */
const falling = (t: number, from: number, to: number, speed: number) =>
  Math.sin(TAU * (to * t + (from - to) * (1 - Math.exp(-speed * t)) / speed));

/** Cheap cymbals: squares that don't fit together. */
const metal = (t: number) =>
  [2050, 3080, 3690, 4310, 5420].reduce((sum, p) => sum + square(t, p), 0) / 5;

interface Recipe {
  seconds: number;
  make: () => (t: number) => number;
}

function snare(body: number, rattle: number, decay: number): () => Wave {
  return () => {
    const wires = hiss(1);
    return (t) =>
      Math.tanh(
        body * Math.exp(-24 * t) *
            (falling(t, 330, 185, 60) + 0.5 * falling(t, 520, 330, 60)) +
          rattle * Math.exp(-decay * t) * wires(),
      );
  };
}
type Wave = (t: number) => number;

const RECIPES: Record<Drum, Recipe> = {
  kick: {
    seconds: 0.32,
    make: () => (t) =>
      Math.tanh(
        2.4 * Math.exp(-11 * t) * falling(t, 210, 50, 38) +
          0.5 * Math.exp(-300 * t) * noise(),
      ),
  },
  snare: { seconds: 0.3, make: snare(1.3, 2.6, 15) },
  ghost: { seconds: 0.12, make: snare(0.5, 1.2, 38) },
  hat: {
    seconds: 0.07,
    make: () => {
      const air = hiss(2);
      return (t) => Math.exp(-65 * t) * (1.3 * air() + 0.25 * metal(t));
    },
  },
  open: {
    seconds: 0.32,
    make: () => {
      const air = hiss(2);
      return (t) => Math.exp(-11 * t) * (1.2 * air() + 0.25 * metal(t));
    },
  },
  crash: {
    seconds: 1.5,
    make: () => {
      const air = hiss(1);
      return (t) => Math.exp(-3 * t) * (air() + 0.2 * metal(t));
    },
  },
  conga: {
    seconds: 0.2,
    make: () => (t) =>
      Math.exp(-20 * t) * falling(t, 330, 235, 50) +
      0.3 * Math.exp(-200 * t) * noise(),
  },
  bell: {
    seconds: 0.18,
    make: () => (t) =>
      Math.exp(-20 * t) * 0.5 * (square(t, 587) + square(t, 871)),
  },
  shaker: {
    seconds: 0.09,
    make: () => {
      const beads = hiss(2);
      return (t) => Math.min(1, t * 60) * Math.exp(-45 * t) * 1.5 * beads();
    },
  },
  tom: {
    seconds: 0.3,
    make: () => (t) =>
      Math.tanh(1.8 * Math.exp(-12 * t) * falling(t, 220, 95, 22)),
  },
};

/** One hit, at this many samples per second. */
export function recordDrum(
  drum: Drum,
  rate: number,
): Float32Array<ArrayBuffer> {
  const { seconds, make } = RECIPES[drum];
  const wave = make();
  const samples = new Float32Array(Math.ceil(seconds * rate));
  let taken = -1;
  let value = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.floor(i / rate * CRUSHED_RATE);
    // Steps through every crushed sample, even if there are more than of ours.
    for (; taken < sample; taken++) value = wave((taken + 1) / CRUSHED_RATE);
    const left = (samples.length - 1 - i) / rate;
    samples[i] = Math.round(value * STEPS) / STEPS * Math.min(1, left / FADE);
  }
  return samples;
}
