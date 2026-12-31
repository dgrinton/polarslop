import { assert, assertEquals } from "@std/assert";
import { DRUMS, recordDrum } from "./drums.ts";
import {
  type Bar,
  barOf,
  type Intensity,
  LOOP_BARS,
  MENU_THEME,
  PHRASE_BARS,
  RACE_THEMES,
  readNotes,
  STEPS,
  stingOf,
  themeOf,
  THEMES,
} from "./score.ts";

const LEVELS: Intensity[] = [1, 2, 3];

function checkFits({ hits, bass, stabs, riff, extras }: Bar) {
  for (const { step } of [...hits, ...stabs]) {
    assert(step >= 0 && step < STEPS);
  }
  for (const { step, steps } of [...bass, ...riff, ...extras]) {
    assert(step >= 0 && steps > 0 && step + steps <= STEPS);
  }
}

Deno.test("every pattern is exactly one bar long", () => {
  for (const name of THEMES) {
    const { bass, answer, kick, snare, hat, conga, bell, stabs } = themeOf(
      name,
    );
    for (const p of [kick, snare, hat, conga, bell, stabs].flat()) {
      assertEquals(p.length, STEPS, `${name}: ${p}`);
    }
    for (const p of [...bass, ...answer]) {
      assertEquals(p.trim().split(/\s+/).length, STEPS, `${name}: ${p}`);
    }
  }
});

Deno.test("everything fits in its bar, so that themes loop", () => {
  for (const name of THEMES) {
    for (const level of LEVELS) {
      for (let bar = 0; bar < LOOP_BARS; bar++) {
        checkFits(barOf(name, bar, level));
        assertEquals(
          barOf(name, bar, level),
          barOf(name, bar + LOOP_BARS, level),
        );
      }
    }
    checkFits(stingOf(name, true));
    checkFits(stingOf(name, false));
  }
});

Deno.test("there's a loud snare on 2 and 4, except in fills", () => {
  for (const name of THEMES) {
    for (let bar = 0; bar < LOOP_BARS; bar++) {
      if (bar % PHRASE_BARS === PHRASE_BARS - 1) continue;
      const loud = barOf(name, bar, 1).hits
        .filter((h) => h.drum === "snare" && h.level === 1).map((h) => h.step);
      assertEquals(loud, [STEPS / 4, STEPS * 3 / 4]);
    }
  }
});

Deno.test("each intensity adds to the one before", () => {
  for (const name of THEMES) {
    const [low, middle, high] = LEVELS.map((level) => barOf(name, 0, level));
    assert(low.bass.length > 0 && low.hits.length > 0);
    assertEquals(low.stabs, []);
    assertEquals(low.extras, []);
    assertEquals([middle.bass, high.bass], [low.bass, low.bass]);
    assert(middle.stabs.length > 0);
    assert(middle.hits.length > low.hits.length);
    assert(high.hits.length > middle.hits.length);
  }
});

Deno.test("race themes differ in tempo, and the menu is slower", () => {
  const paces = RACE_THEMES.map((name) => themeOf(name).bpm);
  assertEquals(new Set(paces).size, RACE_THEMES.length);
  assert(paces.every((bpm) => bpm > themeOf(MENU_THEME).bpm));
});

Deno.test("notes can last, slide and stand out", () => {
  assertEquals(readNotes("0! - . -2~"), [
    { step: 0, pitch: 0, from: 0, steps: 2, accent: true },
    { step: 3, pitch: -2, from: 0, steps: 1, accent: false },
  ]);
});

Deno.test("drums are loud enough, and end without a click", () => {
  for (const drum of DRUMS) {
    for (const rate of [44100, 48000]) {
      const samples = recordDrum(drum, rate);
      const peak = samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
      assert(samples.every(Number.isFinite));
      assert(peak > 0.2 && peak < 2, `${drum}: ${peak}`);
      assertEquals(Math.abs(samples.at(-1)!), 0);
    }
  }
});
