import { assert, assertEquals } from "@std/assert";
import {
  ENGINE_TYPES,
  Gearbox,
  LOOP_RPMS,
  RATE,
  recordLoop,
} from "./engine.ts";

const DT = 1 / 60;

Deno.test("engine loops repeat without a click", () => {
  for (const type of ENGINE_TYPES) {
    for (const pulls of [true, false]) {
      const loop = recordLoop(type, LOOP_RPMS[1], pulls);
      assert(loop.length > RATE / 4);
      assert(loop.every(Number.isFinite));
      let biggest = 0;
      for (let i = 1; i < loop.length; i++) {
        biggest = Math.max(biggest, Math.abs(loop[i] - loop[i - 1]));
      }
      assert(Math.abs(loop[0] - loop[loop.length - 1]) <= biggest);
    }
  }
});

Deno.test("a car goes up through every gear, and back down", () => {
  const box = new Gearbox();
  const gears = new Set<number>();
  for (let speed = 0; speed < 1; speed += 0.002) {
    const before = box.gear;
    box.update({ speed, throttle: 1, isFree: false }, DT);
    assert(box.gear >= before);
    assert(box.revs >= 0 && box.revs <= 1);
    gears.add(box.gear);
  }
  assert(gears.size > 3);
  for (let speed = 1; speed > 0; speed -= 0.002) {
    box.update({ speed, throttle: 0, isFree: false }, DT);
  }
  assertEquals(box.gear, 0);
  assert(box.revs < 0.2);
});

Deno.test("a steady speed never makes the gears hunt", () => {
  for (let speed = 0.02; speed < 1; speed += 0.01) {
    const box = new Gearbox();
    for (let i = 0; i < 60; i++) {
      box.update({ speed, throttle: 1, isFree: false }, DT);
    }
    const { gear } = box;
    for (let i = 0; i < 120; i++) {
      box.update({ speed, throttle: 1, isFree: false }, DT);
      assertEquals(box.gear, gear);
    }
  }
});

Deno.test("engines rev freely on the grid, up to the limiter", () => {
  const box = new Gearbox();
  const rev = (throttle: number, ticks: number) => {
    const seen = [];
    for (let i = 0; i < ticks; i++) {
      box.update({ speed: 0, throttle, isFree: true }, DT);
      seen.push(box.revs);
    }
    return seen;
  };
  rev(1, 60);
  const limited = rev(1, 60);
  assert(Math.max(...limited) === 1);
  assert(Math.min(...limited) > 0.7 && Math.min(...limited) < 1);
  assertEquals(rev(0, 120).at(-1), 0);
});
