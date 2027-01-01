import { assert, assertEquals } from "@std/assert";
import { LEAST_HEIGHT, Sharpness, SLOW_FPS, STEPS } from "./sharpness.ts";

const SHARP = 4 * LEAST_HEIGHT;

/** Draws for a while, given how long frames take at some sharpness. */
function draw(
  frame: (part: number) => number,
  { height = SHARP, code = 2, seconds = 30 } = {},
) {
  const sharpness = new Sharpness();
  const parts = [1];
  for (let now = 0; now < seconds * 1000;) {
    const part = sharpness.next(now, code, height);
    parts.push(part);
    now += frame(part);
  }
  return { last: parts.at(-1)!, least: Math.min(...parts) };
}

const slow = 1000 / SLOW_FPS * 2;
const LEAST = STEPS[STEPS.length - 1];

Deno.test("the picture stays sharp if it's quick enough", () => {
  assertEquals(draw(() => 1000 / 60).least, 1);
});

Deno.test("it gets less sharp until it's quick enough", () => {
  const needed = Math.sqrt(0.5 * 0.9);
  const { last, least } = draw((part) => Math.max(16.7, slow * part ** 2));
  assertEquals(last, STEPS.find((part) => part <= needed));
  assertEquals(least, last);
  assertEquals(
    draw((part) => 4 * slow * part ** 2, { seconds: 90 }).last,
    LEAST,
  );
});

Deno.test("it goes back to sharp if that isn't what's slow", () => {
  const { last, least } = draw(() => slow);
  assertEquals(last, 1);
  assertEquals(least, STEPS[1]);
  assertEquals(draw(() => slow, { code: 0.9 * slow }).least, 1);
});

Deno.test("small pictures don't get any smaller", () => {
  const { last } = draw((part) => 4 * slow * part, { height: LEAST_HEIGHT });
  assertEquals(last, 1);
});

Deno.test("a hiccup, or a while in the background, makes no difference", () => {
  let frames = 0;
  const { least } = draw(() => {
    frames++;
    return frames < 20 ? 100 : frames % 200 === 0 ? 5000 : 16.7;
  });
  assertEquals(least, 1);
  assert(frames > 200);
});
