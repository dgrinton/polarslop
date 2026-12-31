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
    box.update({ speed, sideways: 0, throttle: 1, isFree: false }, DT);
    assert(box.gear >= before);
    assert(box.revs >= 0 && box.revs <= 1);
    gears.add(box.gear);
  }
  assert(gears.size > 3);
  for (let speed = 1; speed > 0; speed -= 0.002) {
    box.update({ speed, sideways: 0, throttle: 0, isFree: false }, DT);
  }
  assertEquals(box.gear, 0);
  assert(box.revs < 0.2);
});

Deno.test("a steady speed never makes the gears hunt", () => {
  for (let speed = 0.02; speed < 1; speed += 0.01) {
    const box = new Gearbox();
    for (let i = 0; i < 60; i++) {
      box.update({ speed, sideways: 0, throttle: 1, isFree: false }, DT);
    }
    const { gear } = box;
    for (let i = 0; i < 120; i++) {
      box.update({ speed, sideways: 0, throttle: 1, isFree: false }, DT);
      assertEquals(box.gear, gear);
    }
  }
});

Deno.test("engines rev freely on the grid, up to the limiter", () => {
  const box = new Gearbox();
  const rev = (throttle: number, ticks: number) => {
    const seen = [];
    for (let i = 0; i < ticks; i++) {
      box.update({ speed: 0, sideways: 0, throttle, isFree: true }, DT);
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

Deno.test("sliding sideways doesn't turn the engine", () => {
  const revsAt = (sideways: number) => {
    const box = new Gearbox();
    for (let i = 0; i < 60; i++) {
      box.update({ speed: 0.15, sideways, throttle: 1, isFree: false }, DT);
    }
    return box.revs;
  };
  assertEquals(revsAt(0.5), revsAt(0));
});

Deno.test("cars change down sooner with the throttle down", () => {
  const slowTo = (speed: number, throttle: number) => {
    const box = new Gearbox();
    for (const going of [1, speed]) {
      for (let i = 0; i < 60; i++) {
        box.update({ speed: going, sideways: 0, throttle, isFree: false }, DT);
      }
    }
    return box;
  };
  let sooner = 0;
  for (let speed = 0.1; speed < 1; speed += 0.02) {
    const pulling = slowTo(speed, 1);
    const coasting = slowTo(speed, 0);
    assert(pulling.gear <= coasting.gear);
    if (pulling.gear === coasting.gear) continue;
    assert(pulling.revs > coasting.revs);
    sooner++;
  }
  assert(sooner > 0);
});

Deno.test("engines don't change up until a slide is over", () => {
  const box = new Gearbox();
  const drive = (speed: number, sideways: number, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      box.update({ speed, sideways, throttle: 1, isFree: false }, DT);
    }
  };
  drive(0.5, 0, 60);
  const { gear } = box;
  drive(0.5, 0.3, 60);
  drive(0.6, 0, 1);
  assertEquals(box.gear, gear);
  drive(0.6, 0, 60);
  assertEquals(box.gear, gear + 1);
});
