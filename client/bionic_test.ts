import { assert } from "@std/assert";
import { RATE, recordBionic } from "./bionic.ts";

const samples = recordBionic();
/** How loud it is on average between two times, in seconds. */
const loudness = (from: number, to: number) => {
  const part = samples.slice(from * RATE, to * RATE);
  return Math.sqrt(part.reduce((sum, s) => sum + s * s, 0) / part.length);
};
const end = samples.length / RATE;

Deno.test("the sound of a blink starts and ends without a click", () => {
  assert(samples.every((s) => Math.abs(s) <= 1));
  for (const s of [samples[0], samples[samples.length - 1]]) {
    assert(Math.abs(s) < 0.01, `${s}`);
  }
});

Deno.test("the sound of a blink fades away", () => {
  assert(loudness(0, end / 2) > 2 * loudness(end / 2, end));
});
