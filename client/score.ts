/**
 * The music as it's written: what to play in each bar. It's only notes, so
 * music.ts decides how they sound.
 */
import type { Drum } from "./drums.ts";

/** Sixteenths in a bar. */
export const STEPS = 16;
/** Bars before a theme repeats. */
export const LOOP_BARS = 16;
/** There's a fill at the end of every one of these. */
export const PHRASE_BARS = 8;

/** How much is going on: the fewer cars are left, the more. */
export type Intensity = 1 | 2 | 3;

export const THEMES = ["swagger", "black ice", "harbour", "cargo"] as const;
export type ThemeName = typeof THEMES[number];
export const MENU_THEME: ThemeName = "swagger";
export const RACE_THEMES = THEMES.filter((t) => t !== MENU_THEME);

export interface Hit {
  step: number;
  drum: Drum;
  /** From 0 to 1. */
  level: number;
}

export interface Note {
  step: number;
  /** In semitones above the root, like all pitches here. */
  pitch: number;
  /** Where it slides from. The same as pitch if it doesn't. */
  from: number;
  /** How many steps it lasts. */
  steps: number;
  accent: boolean;
}

export interface Stab {
  step: number;
  chord: number[];
  accent: boolean;
}

export interface Extra {
  kind: "scratch" | "siren" | "riser";
  step: number;
  steps: number;
}

export interface Bar {
  hits: Hit[];
  bass: Note[];
  stabs: Stab[];
  /** Backs up the bass, higher up. */
  riff: Note[];
  extras: Extra[];
}

export interface Theme {
  /** Beats per minute. */
  bpm: number;
  /** The root of the bass, as a MIDI note. */
  root: number;
  /** How late every other sixteenth is, as a part of one. */
  swing: number;
  wave: "sawtooth" | "square";
  /** How bright the bass starts out, in hertz. */
  tone: number;
  /** Two bars each: the usual riff, and the one to answer it. See readNotes. */
  bass: [string, string];
  answer: [string, string];
  /** Takes turns, a bar each. See readHits. */
  kick: string[];
  snare: string[];
  hat: string[];
  conga: string[];
  bell: string[];
  /** a and b are the chords, and A and B are louder. */
  stabs: string[];
  chords: { a: number[]; b: number[] };
  /** Fills and scratches. The menu does without: it's only there to set a mood. */
  frills: boolean;
}

/** All are in a minor key, most of them Dorian: that's what the 9 is for. */
const SCORES: Record<ThemeName, Theme> = {
  // Struts about in no hurry, and isn't here to make friends.
  "swagger": {
    bpm: 104,
    root: 30,
    swing: 0.06,
    wave: "sawtooth",
    tone: 850,
    bass: [
      "0! - - -  - . . .  0 - . .  . . 3 .",
      "0! - - -  - . . .  -2 - - .  . . . .",
    ],
    answer: [
      "0! - - -  - . . .  0 - . .  . . 3 .",
      "-4! - - -  - - . .  -2 - - -  - - . .",
    ],
    kick: ["X.........X....."],
    snare: ["....X.......X..."],
    hat: ["o.x.o.x.o.x.o.x."],
    conga: ["...x......x.....", "...x......x..x.."],
    bell: ["................"],
    stabs: ["......a.........", "..........b....."],
    chords: { a: [12, 15, 19, 22], b: [12, 15, 18, 22] },
    frills: false,
  },
  // Restless, always tripping over its own feet.
  "black ice": {
    bpm: 132,
    root: 28,
    swing: 0.14,
    wave: "sawtooth",
    tone: 1100,
    bass: [
      "0! . 0 12  . 0 . .  10! . 0 .  9 . 3 .",
      "0! . 0 12  . 0 . .  6 . 5 .  3 . 0 -2",
    ],
    answer: [
      "0! . 0 12  . 0 . .  10! . 0 .  9 . 3 .",
      "5! . 5 17  . 5 . .  3~ - . 3  . 0 -2 .",
    ],
    kick: ["X.....x...X.....", "X.x.......X..x.."],
    snare: ["....X..o.o..X..o", "....X..o.o..X.o."],
    hat: ["x.x.x.x.x.x.x.x.", "x.x.x.xxx.x.x.x."],
    conga: ["...x..x...xx..x.", "...x..x....x..xx"],
    bell: ["x..x..x...x.x..."],
    stabs: ["...A.........a..", "...A......b..b.."],
    chords: { a: [24, 27, 31, 34], b: [26, 29, 33, 36] },
    frills: true,
  },
  // Electro, square and stubborn.
  "harbour": {
    bpm: 138,
    root: 31,
    swing: 0.08,
    wave: "square",
    tone: 1300,
    bass: [
      "0! . . 0  . 0 . 3  . . 2 .  0 . -5 .",
      "0! . . 0  . 0 . 3  . 7 . 5  . 2 . .",
    ],
    answer: [
      "0! . . 0  . 0 . 3  . . 2 .  0 . -5 .",
      "-4! . . -4  . -4 . 0  . . -2! .  . -2 1~ -",
    ],
    kick: ["X..x..x...X.....", "X..x......X...x."],
    snare: ["....X.....o.X..o", "....X..o....X.oo"],
    hat: ["..x...x...x...x.", "..x...xx..x...x."],
    conga: ["x..x..x..x..x.x."],
    bell: ["..x..x....x..x..", "..x..x....x....."],
    stabs: ["A.........a.....", "A.....b......a.."],
    chords: { a: [12, 15, 19, 26], b: [15, 19, 22, 26] },
    frills: true,
  },
  // Dirty funk, with holes in it.
  "cargo": {
    bpm: 128,
    root: 33,
    swing: 0.2,
    wave: "sawtooth",
    tone: 1000,
    bass: [
      "0! . . .  12 . 0 .  . 9 . 10  . . 7 .",
      "0! . . .  12 . 0 .  3 . 2~ -  0 . . .",
    ],
    answer: [
      "0! . . .  12 . 0 .  . 9 . 10  . . 7 .",
      "5! . . 5  . 3 . .  2 . 3 .  6~ - 7 .",
    ],
    kick: ["X.x....x..X.....", "X.x.......X..x.."],
    snare: ["....X..o.o..X.o.", "....X.o..o..X..o"],
    hat: ["x.xxx.x.x.xxx.x.", "x.x.x.xxx.x.x.xx"],
    conga: ["..xx...x..x..x..", "..xx...x..x..xx."],
    bell: ["x...x..x..x.x..."],
    stabs: ["..A....a....A...", "..A....a...b...."],
    chords: { a: [12, 15, 19, 21], b: [17, 21, 24, 27] },
    frills: true,
  },
};
export const themeOf = (name: ThemeName) => SCORES[name];

/** For the last bar of a phrase. They take turns. */
const FILLS: Partial<Record<Drum, string>>[] = [
  {
    kick: "X.....x...X.....",
    snare: "....X..o.oxxX.XX",
    tom: "........x..x.x..",
  },
  {
    kick: "X..x..X.........",
    snare: "....X.xxo.X.xxXX",
    tom: "........x..x....",
  },
];
/** On top of everything, once there are only two cars left. */
const FULL: Partial<Record<Drum, string>> = {
  hat: "xoxoxoxoxoxoxoxo",
  open: "..x...x...x...x.",
};
const SHAKER = "xoxxxoxxxoxxxoxx";

const LEVELS: Record<string, number> = { X: 1, x: 0.65, o: 0.3 };

/** A letter for every step: X is loud, x is normal and o is soft. */
export function readHits(drum: Drum, pattern: string): Hit[] {
  return [...pattern].flatMap((mark, step) =>
    mark in LEVELS ? [{ step, drum, level: LEVELS[mark] }] : []
  );
}

/**
 * A word for every step. A number is a pitch, . is silence and - makes the last
 * note longer. After a number, ! is an accent and ~ slides there from the last.
 */
export function readNotes(pattern: string): Note[] {
  const notes: Note[] = [];
  pattern.trim().split(/\s+/).forEach((word, step) => {
    const last = notes.at(-1);
    if (word === "-" && last) last.steps++;
    if (word === "-" || word === ".") return;
    const pitch = parseInt(word);
    const from = word.endsWith("~") && last ? last.pitch : pitch;
    notes.push({ step, pitch, from, steps: 1, accent: word.endsWith("!") });
  });
  return notes;
}

function readStabs(pattern: string, chords: Theme["chords"]): Stab[] {
  return [...pattern].flatMap((mark, step) => {
    const name = mark.toLowerCase();
    if (name !== "a" && name !== "b") return [];
    return [{ step, chord: chords[name], accent: mark !== name }];
  });
}

const turn = <T>(patterns: T[], bar: number) => patterns[bar % patterns.length];

/** What to play in a bar, counting from 0. */
export function barOf(name: ThemeName, bar: number, level: Intensity): Bar {
  const theme = SCORES[name];
  const at = bar % LOOP_BARS;
  const isFill = theme.frills && at % PHRASE_BARS === PHRASE_BARS - 1;
  const fill = isFill ? turn(FILLS, Math.floor(at / PHRASE_BARS)) : {};
  const hits = (drum: Drum, pattern = "") => readHits(drum, pattern);

  // The usual riff three times, and then the answer.
  const riff = at % 8 < 6 ? theme.bass : theme.answer;
  const bass = readNotes(riff[at % 2]);
  const result: Bar = {
    hits: [
      ...hits("kick", fill.kick ?? turn(theme.kick, at)),
      ...withGhosts(hits("snare", fill.snare ?? turn(theme.snare, at))),
      ...hits("tom", fill.tom),
      ...hits("hat", level === 3 ? FULL.hat : turn(theme.hat, at)),
      ...hits("crash", at === 0 ? "x" : ""),
    ],
    bass,
    stabs: [],
    riff: [],
    extras: [],
  };
  if (level >= 2) {
    result.hits.push(
      ...hits("conga", turn(theme.conga, at)),
      ...hits("bell", turn(theme.bell, at)),
    );
    result.stabs = readStabs(turn(theme.stabs, at), theme.chords);
    if (theme.frills && at % 8 === 3) {
      result.extras.push({ kind: "scratch", step: 12, steps: 4 });
    }
    if (at === LOOP_BARS - 1) {
      result.extras.push({ kind: "riser", step: 0, steps: STEPS });
    }
  }
  if (level === 3) {
    result.hits.push(...hits("open", FULL.open), ...hits("shaker", SHAKER));
    result.riff = bass.map((n) => ({
      ...n,
      pitch: n.pitch + 24,
      from: n.from + 24,
    }));
    if (at === PHRASE_BARS) {
      result.extras.push({ kind: "siren", step: 0, steps: STEPS });
    }
  }
  return result;
}

/** Soft ones are a lighter touch, not only quieter. */
function withGhosts(hits: Hit[]): Hit[] {
  return hits.map((hit) =>
    hit.level > LEVELS.o ? hit : { ...hit, drum: "ghost", level: 0.6 }
  );
}

/** The end of a round, in one bar. */
export function stingOf(name: ThemeName, won: boolean): Bar {
  const { chords: { a, b } } = SCORES[name];
  const stab = (step: number, chord: number[]) => ({
    step,
    chord,
    accent: true,
  });
  if (won) {
    return {
      hits: [
        ...readHits("kick", "X..X..X........."),
        ...readHits("snare", "X..X..X...x.xxXX"),
        ...readHits("crash", "X.....X........."),
        ...readHits("bell", "........x.x.x.x."),
      ],
      bass: readNotes("0! . . 3!  . . 12! -  - - . .  . 7 9 10"),
      stabs: [stab(0, a), stab(3, b), stab(6, a.map((n) => n + 12))],
      riff: readNotes("24! . . 27!  . . 36! -  - - . .  . . . ."),
      extras: [{ kind: "scratch", step: 10, steps: 4 }],
    };
  }
  // Falls down the stairs, and lands in a heap.
  return {
    hits: [
      ...readHits("kick", "X.........X....."),
      ...readHits("snare", "X...x..x..X....."),
      ...readHits("tom", "..x..x..x......."),
    ],
    bass: readNotes("7! . 6 .  5 . 3 .  1 . -12~ -  - - - ."),
    stabs: [stab(0, b), stab(10, a.map((n) => n - 1))],
    riff: [],
    extras: [{ kind: "scratch", step: 0, steps: 3 }],
  };
}
