/**
 * How engines behave, and what they sound like. The sound is made of the bangs
 * of every cylinder, echoing through the exhaust. It's recorded into loops at a
 * few speeds, which synth.ts plays faster or slower, and blends.
 */

/** Of the recordings. Plenty for engines. */
export const RATE = 32000;
/** Revolutions per minute, when idling and at most. */
const IDLE_RPM = 950;
const TOP_RPM = 7400;
/** What there are recordings of. */
export const LOOP_RPMS = [1000, 1900, 3300, 5200, 7200];
const LOOP_SECONDS = 0.9;
/** How loud loops are, on average. */
const LOUDNESS = 0.25;
/** How much sharper to make them, or small speakers would only hum. */
const BITE = 3.2;

export const rpmAt = (revs: number) => IDLE_RPM + (TOP_RPM - IDLE_RPM) * revs;

interface EngineType {
  /**
   * When each cylinder fires, as part of the two turns that they all take, how
   * hard, and which of the two pipes it goes through.
   */
  bangs: [when: number, strength: number, pipe: 0 | 1][];
  /** In seconds, there and back. Different lengths make it burble. */
  pipes: [number, number];
  /** The body of the sound: frequency, sharpness and strength. */
  tones: [frequency: number, q: number, level: number][];
  /** How raspy it is. */
  drive: number;
}

export const ENGINE_TYPES: readonly EngineType[] = [
  // A flat four, with that uneven rally burble.
  {
    bangs: [[0, 1, 0], [0.27, 0.62, 1], [0.5, 0.95, 0], [0.77, 0.58, 1]],
    pipes: [0.0062, 0.0091],
    tones: [[95, 1.4, 1], [230, 2, 1], [560, 2.2, 0.9], [1500, 1.5, 0.8]],
    drive: 2.4,
  },
  // Five in a row, with a warble.
  {
    bangs: [
      [0, 1, 0],
      [0.2, 0.86, 0],
      [0.4, 0.95, 1],
      [0.6, 0.8, 0],
      [0.8, 0.92, 1],
    ],
    pipes: [0.0051, 0.0058],
    tones: [[130, 1.6, 0.9], [340, 2.4, 1.1], [820, 2.5, 0.8], [2100, 2, 0.4]],
    drive: 3,
  },
  // A V8, whose sides take turns unevenly.
  {
    bangs: [
      [0, 1, 0],
      [0.125, 0.7, 1],
      [0.25, 0.75, 1],
      [0.375, 0.95, 0],
      [0.5, 0.72, 1],
      [0.625, 1, 0],
      [0.75, 0.9, 0],
      [0.875, 0.68, 1],
    ],
    pipes: [0.0085, 0.0099],
    tones: [[75, 1.3, 1.5], [170, 1.8, 1.1], [420, 2, 0.6], [1200, 1.5, 0.25]],
    drive: 2.2,
  },
  // A small four that likes to rev.
  {
    bangs: [[0, 1, 0], [0.25, 0.9, 0], [0.5, 0.97, 0], [0.75, 0.86, 1]],
    pipes: [0.0043, 0.0049],
    tones: [[150, 1.5, 0.9], [420, 2.4, 1], [1050, 2.6, 0.8], [2700, 2, 0.4]],
    drive: 3.2,
  },
];

/** A resonance: what comes out rings at some frequency. */
function ringing(frequency: number, q: number) {
  const w = 2 * Math.PI * frequency / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b = alpha / a0;
  const a1 = -2 * Math.cos(w) / a0;
  const a2 = (1 - alpha) / a0;
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x: number) => {
    const y = b * (x - x2) - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

/** A pipe that's closed at one end, so that echoes come back upside down. */
function pipe(seconds: number, echo: number) {
  const line = new Float32Array(Math.max(1, Math.round(seconds * RATE)));
  let at = 0;
  let dull = 0;
  return (x: number) => {
    dull += (line[at] - dull) * 0.45;
    const y = x - echo * dull;
    line[at] = y;
    at = (at + 1) % line.length;
    return y;
  };
}

/**
 * A recording that can be repeated without a seam. pulls: whether the engine is
 * working, or being turned by the wheels.
 */
export function recordLoop(type: EngineType, rpm: number, pulls: boolean) {
  const cycle = Math.round(RATE * 120 / rpm);
  const cycles = Math.max(2, Math.round(LOOP_SECONDS * RATE / cycle));
  const length = cycle * cycles;

  // Every bang is a little different, and some hardly burn without throttle.
  const pressure = [new Float32Array(length), new Float32Array(length)];
  const hiss = new Float32Array(length);
  const width = RATE * (pulls ? 0.0011 : 0.0019) * (rpm > 4000 ? 0.7 : 1);
  for (let c = 0; c < cycles; c++) {
    for (const [when, strength, pipe] of type.bangs) {
      const vary = pulls
        ? 0.88 + Math.random() * 0.24
        : 0.25 + Math.random() ** 2 * 0.9;
      const start = Math.round(
        (c + when) * cycle +
          (Math.random() - 0.5) * cycle * 0.006,
      );
      const count = Math.round(width * 9);
      for (let i = 0; i < count; i++) {
        const t = i / width;
        const push = strength * vary * t * Math.exp(1 - t);
        const at = (start + i + length) % length;
        pressure[pipe][at] += push;
        hiss[at] += push * (Math.random() * 2 - 1);
      }
    }
  }

  const pipes = type.pipes.map((s) => pipe(s, pulls ? 0.62 : 0.74));
  const tones = type.tones.map(([f, q, level]) => ({
    ring: ringing(f, q),
    level: f > 700 && !pulls ? level * 0.35 : level,
  }));
  const breath = ringing(pulls ? 2300 : 900, 0.8);
  const drive = type.drive * (pulls ? 1 : 0.55);
  const out = new Float32Array(length);
  let steady = 0;
  let soft = 0;
  // The second time round, everything still rings from the end of the first.
  for (let i = 0; i < 2 * length; i++) {
    const at = i % length;
    const echo = pipes[0](pressure[0][at]) + pipes[1](pressure[1][at]);
    steady += (echo - steady) * 0.004;
    const x = echo - steady;
    let y = x * 0.35 + breath(hiss[at]) * (pulls ? 0.7 : 0.35);
    for (const { ring, level } of tones) y += ring(x) * level;
    const rough = Math.tanh(y * drive);
    soft += (rough - soft) * 0.2;
    out[at] = rough + (rough - soft) * (pulls ? BITE : BITE / 2);
  }
  const middle = out.reduce((sum, v) => sum + v, 0) / length;
  const power = out.reduce((sum, v) => sum + (v - middle) ** 2, 0) / length;
  const gain = LOUDNESS / Math.sqrt(power);
  return out.map((v) => (v - middle) * gain);
}

/** The speed each gear is good for, as a fraction of the top speed. */
const GEARS = [0.2, 0.36, 0.55, 0.78, 1.12];
/** Change up at these revs, and down when the lower gear would be at those. */
const CHANGE_UP = 0.96;
const CHANGE_DOWN = 0.66;
/** The same with the throttle down, so that it pulls instead of bogging down. */
const KICK_DOWN = 0.85;
/** Sideways, as a fraction of the top speed: from here on it's a slide. */
const SLIDING = 0.05;
/** Don't change up in a slide, or for this many seconds after catching it. */
const HOLD_SECONDS = 0.4;
/** Seconds without power while changing gear. */
const CHANGE_SECONDS = 0.11;
/** The limiter cuts the power for this long. */
const LIMIT_SECONDS = 0.06;
/** Wheels spin on the ice, so revs are at least this when pulling away. */
const WHEELSPIN = 0.42;
/** And they go up by this much when the wheels break loose in a bend. */
const FLARE = 0.3;
/** How quickly revs follow the wheels, and rise and fall without them. */
const GRIP = 16;
const FREE_UP = 2.6;
const FREE_DOWN = 1.3;

export interface Driving {
  /** As a fraction of the top speed. Negative when reversing. */
  speed: number;
  /**
   * How fast it slides sideways, either way, as a fraction of the same. That
   * doesn't turn the wheels, so it's only for telling when to change gear.
   */
  sideways: number;
  /** How far the wheels have broken loose, from 0 to 1. */
  wheelspin?: number;
  /** From -1, which brakes or reverses, to 1. */
  throttle: number;
  /** Whether the wheels aren't driving the car: in the air, or on the grid. */
  isFree: boolean;
}

/** Turns driving into engine speed. */
export class Gearbox {
  gear = 0;
  /** From 0 when idling to 1. */
  revs = 0;
  /** How hard the engine works, from 0 to 1. */
  load = 0;
  #cut = 0;
  #hold = 0;

  update(
    { speed, sideways, wheelspin = 0, throttle, isFree }: Driving,
    dt: number,
  ) {
    const isReversing = speed < 0.02 && throttle < 0;
    const wantsPower = throttle > 0 || isReversing;
    const going = Math.abs(speed);
    this.#cut = Math.max(0, this.#cut - dt);
    this.#hold = wantsPower && Math.abs(sideways) > SLIDING
      ? HOLD_SECONDS
      : Math.max(0, this.#hold - dt);

    if (isFree) {
      this.gear = 0;
      const way = wantsPower && this.#cut === 0 ? FREE_UP : -FREE_DOWN;
      this.revs = Math.max(0, this.revs + way * dt);
      if (this.revs >= 1) {
        this.revs = 1;
        this.#cut = LIMIT_SECONDS;
      }
    } else {
      if (
        going > GEARS[this.gear] * CHANGE_UP &&
        this.gear < GEARS.length - 1 && this.#hold === 0
      ) {
        this.gear++;
        if (wantsPower) this.#cut = CHANGE_SECONDS;
      } else if (
        this.gear > 0 &&
        going < GEARS[this.gear - 1] * (wantsPower ? KICK_DOWN : CHANGE_DOWN)
      ) this.gear--;
      let wanted = going / GEARS[this.gear];
      if (wantsPower && this.gear === 0) {
        wanted = WHEELSPIN + (1 - WHEELSPIN) * wanted;
      }
      wanted += FLARE * wheelspin;
      this.revs += (Math.min(1, wanted) - this.revs) *
        (1 - Math.exp(-GRIP * dt));
    }

    const wanted = wantsPower && this.#cut === 0 ? 1 : 0;
    this.load += (wanted - this.load) * (1 - Math.exp(-dt / 0.035));
  }
}
