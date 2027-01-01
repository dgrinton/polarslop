/**
 * The sound of a blink: like something bionic in slow motion, on television in
 * the seventies. The same metallic chord surges again and again, and loses its
 * high notes as it fades.
 */

/** Seconds from one surge to the next. */
const GAP = 0.115;
/** Samples per second. There is nothing very high in it. */
export const RATE = 22050;
/** How long it all lasts. */
const BIONIC_SECONDS = 1.5;
/** How loud it still is between surges, compared to their peaks. */
const FLOOR = 0.2;
/** How long surges take to rise and fall, in seconds: at first, and at the end. */
const RISE = [0.01, 0.026];
const FALL = [0.022, 0.032];

/** How loud the surges are at some times, in seconds. */
const LOUDNESS: readonly Key[] = [
  [0, 0],
  [0.04, 0.2],
  [0.11, 0.45],
  [0.15, 1],
  [0.75, 0.95],
  [0.85, 0.6],
  [1.2, 0.38],
  [1.38, 0.15],
  [BIONIC_SECONDS, 0],
];
type Key = readonly [time: number, value: number];

/** The times that the levels below are for. */
const TIMES = [0.22, 0.5, 0.75, 1.05];
/** Each note in hertz, and how loud it is at those times. */
const NOTES: readonly (readonly [pitch: number, ...levels: number[]])[] = [
  [122, 16, 8, 6, 2],
  [171, 30, 24, 48, 16],
  [206, 16, 26, 8, 4],
  [245, 20, 23, 12, 8],
  [288, 10, 12, 12, 5],
  [335, 13, 11, 11, 9],
  [393, 12, 11, 7, 9],
  [429, 17, 9, 6, 9],
  [486, 9, 9, 9, 10],
  [568, 8, 6, 6, 7],
  [650, 11, 8, 7, 7],
  [745, 7, 7, 6, 6],
  [829, 9, 8, 7, 7],
  [940, 7, 7, 7, 5],
  [1050, 8, 9, 7, 5],
  [1176, 9, 11, 13, 16],
  [1247, 15, 19, 12, 9],
  [1400, 10, 8, 9, 7],
  [1482, 10, 12, 15, 26],
  [1572, 9, 9, 15, 21],
  [1655, 14, 10, 8, 16],
  [1762, 10, 12, 7, 9],
  [1867, 9, 10, 7, 3],
  [1975, 9, 10, 6, 5],
  [2096, 13, 14, 8, 3],
  [2222, 10, 14, 9, 3],
  [2356, 16, 38, 18, 12],
  [2493, 8, 9, 9, 6],
  [2640, 11, 18, 11, 3],
  [2805, 9, 9, 11, 2],
  [2981, 7, 7, 10, 1],
  [3143, 12, 16, 12, 2],
  [3500, 8, 9, 5, 1],
  [3740, 9, 7, 4, 1],
  [4090, 6, 6, 4, 1],
  [4480, 5, 5, 3, 0],
];
const NOTE_LEVEL = 1 / 45;

/** Breath in every surge, and how high it gets, in hertz, over time. */
const BREATH = 2.8;
const BREATH_TONE: readonly Key[] = [[0, 2400], [0.5, 2400], [0.8, 1500], [
  BIONIC_SECONDS,
  500,
]];
/** The low throb that the first surges start with: how high, and how loud. */
const THROB = { from: 370, to: 150, level: 0.5, until: 0.8 };

/** Straight lines between keys. */
function at(keys: readonly Key[], time: number) {
  const next = keys.findIndex(([t]) => t > time);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys[keys.length - 1][1];
  const [[t1, a], [t2, b]] = [keys[next - 1], keys[next]];
  return a + (b - a) * (time - t1) / (t2 - t1);
}

/** All of it, as samples from -1 to 1. */
export function recordBionic() {
  const samples = new Float32Array(Math.round(BIONIC_SECONDS * RATE));
  const gap = Math.round(GAP * RATE);
  // The same each time, or it would sound like wind.
  const noise = Float32Array.from({ length: gap }, () => Math.random() * 2 - 1);
  const notes = NOTES.map(([pitch, ...levels]) => {
    const keys = levels.map((level, i): Key => [TIMES[i], level * NOTE_LEVEL]);
    const turn = 2 * Math.PI * pitch / RATE;
    return { keys, turn, phase: Math.random() * 2 * Math.PI };
  });
  let soft = 0, softer = 0, throb = 0;
  let levels: number[] = [];
  let [loudness, smooth] = [0, 0];
  for (let i = 0; i < samples.length; i++) {
    const time = i / RATE;
    // These change slowly, so there's no need to work them out every time.
    if (i % 64 === 0) {
      levels = notes.map(({ keys }) => at(keys, time));
      loudness = at(LOUDNESS, time);
      smooth = 1 - Math.exp(-2 * Math.PI * at(BREATH_TONE, time) / RATE);
    }
    const part = time / BIONIC_SECONDS;
    const between = ([a, b]: number[]) => a + (b - a) * part;
    // From the peak of the nearest surge. They're in the middle of each gap.
    const away = (i % gap - gap / 2) / RATE;
    const surge = Math.exp(
      -0.5 * (away / between(away < 0 ? RISE : FALL)) ** 2,
    );
    let chord = 0;
    for (let n = 0; n < notes.length; n++) {
      const { turn, phase } = notes[n];
      chord += levels[n] * Math.sin(turn * i + phase);
    }
    soft += (noise[i % gap] - soft) * smooth;
    softer += (soft - softer) * smooth;
    const into = (i % gap) / gap;
    throb += 2 * Math.PI * THROB.from * (THROB.to / THROB.from) ** into / RATE;
    const low = Math.max(0, 1 - time / THROB.until) * THROB.level *
      Math.sin(throb);
    samples[i] = loudness * (FLOOR + (1 - FLOOR) * surge) *
        (chord + softer * BREATH) + loudness * surge * low;
  }
  const peak = samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);
  return samples.map((s) => s / peak);
}
