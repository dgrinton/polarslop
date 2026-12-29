import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  applyExplosion,
  type Car,
  CAR_RADIUS,
  IDLE,
  type Input,
  isAirborne,
  isOut,
  spawnCar,
  stepCar,
} from "./sim.ts";
import {
  isOverRoad,
  nearestOnWall,
  nearestRoad,
  ROAD,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_THICKNESS,
  WALLS,
} from "./track.ts";

const idle: Input = IDLE;
const gas: Input = { ...idle, throttle: 1 };

function run(car: Car, input: Input, ticks: number) {
  for (let i = 0; i < ticks; i++) stepCar(car, input);
}

function touchesWall(car: Car) {
  return WALLS.some((w) => {
    const { x, z } = nearestOnWall(w, car.x, car.z);
    return Math.hypot(x - car.x, z - car.z) < CAR_RADIUS + 1e-4;
  });
}

/**
 * Drive flat out up the straight, turn left with full lock `before` metres
 * from the hairpin for `hold` seconds, then steer down the other straight.
 */
function attemptHairpin(before: number, hold: number, handbrake: boolean) {
  const car = spawnCar();
  let turning = -1;
  for (let i = 0; i < 1200; i++) {
    if (turning < 0 && car.z > STRAIGHT_HALF - before) turning = i;
    if (turning < 0) stepCar(car, gas);
    else if (i - turning <= hold * 60) {
      stepCar(car, { ...gas, steer: 1, handbrake });
    } else {
      const aim = (TURN_RADIUS - car.x) * 0.06 - car.vx * 0.05;
      const want = Math.PI - Math.max(-0.6, Math.min(0.6, aim));
      const steer = Math.max(-1, Math.min(1, (want - car.heading) * 4));
      stepCar(car, { ...gas, steer });
    }
    if (isOut(car)) return "fell";
    if (touchesWall(car)) return "wall";
    if (car.x > 0 && car.z < STRAIGHT_HALF - 40) return "clean";
  }
  return "stuck";
}

function hairpinResults(handbrake: boolean) {
  const results = new Set<string>();
  for (let before = -15; before <= 40; before += 1) {
    for (let hold = 0.3; hold <= 2; hold += 0.05) {
      results.add(attemptHairpin(before, hold, handbrake));
    }
  }
  return results;
}

Deno.test("steering left turns towards the car's left", () => {
  const car = spawnCar();
  run(car, { ...gas, steer: 1 }, 30);
  assert(car.heading > 0);
  assert(car.x > spawnCar().x); // facing +z, left is +x
});

Deno.test("braking to a stop carries on into reverse", () => {
  for (const heading of [0, 0.3, 1.43, 2.5]) {
    const car = spawnCar();
    Object.assign(car, { heading, vx: 1, vz: 1 });
    run(car, { ...idle, throttle: -1 }, 60);
    const forward = car.vx * Math.sin(heading) + car.vz * Math.cos(heading);
    assert(forward < -2, `${forward} at ${heading}`);
  }
});

Deno.test("a car reaches full speed before the first turn", () => {
  const car = spawnCar();
  while (car.z < STRAIGHT_HALF) stepCar(car, gas);
  const atTurn = car.vz;
  assert(atTurn > 30, `${atTurn} m/s`);
});

Deno.test("the hairpin can be taken cleanly at speed on the handbrake", () => {
  assert(hairpinResults(true).has("clean"));
});

Deno.test("the hairpin can't be taken flat out without the handbrake", () => {
  assert(!hairpinResults(false).has("clean"));
});

Deno.test("the hairpin wall stops a car that misses the turn", () => {
  const car = spawnCar();
  run(car, gas, 900);
  assert(!isOut(car));
  assert(isOverRoad(car.x, car.z));
  assert(touchesWall(car));
});

for (const [side, vx] of [["outer", -10], ["inner", 10]] as const) {
  Deno.test(`sliding off the ${side} edge of a straight is fatal`, () => {
    const car = spawnCar();
    car.z = 0;
    car.vx = vx;
    car.heading = Math.sign(vx) * Math.PI / 2;
    run(car, gas, 120);
    assert(isOut(car));
    assert(car.y < -5);
    assert(car.pitch > 0, "topples nose-first");
    assertEquals(applyExplosion(car, car.x + 1, car.y, car.z), 0);
  });
}

Deno.test("a blast can throw a car over the hairpin wall", () => {
  const car = spawnCar();
  car.x = 0;
  car.z = STRAIGHT_HALF + 25 - 3;
  applyExplosion(car, 0, 0, car.z - 1);
  run(car, idle, 120);
  assert(isOut(car));
});

Deno.test("a blast from behind flips the car nose-first and it lands level", () => {
  const car = spawnCar();
  applyExplosion(car, car.x, 0, car.z - 2);
  assert(car.pitchRate > 0);
  let apex = 0, lastPitch = 0, ticks = 0;
  while (car.pitchRate !== 0) {
    lastPitch = car.pitch;
    stepCar(car, idle);
    apex = Math.max(apex, car.y);
    assert(++ticks < 300);
  }
  assert(apex > 1.5, `apex ${apex}`);
  // Nearly a full turn just before touchdown, so levelling out is invisible.
  assertAlmostEquals(lastPitch, 2 * Math.PI, 0.25);
  run(car, idle, 120);
  assert(!isAirborne(car));
  assertEquals([car.y, car.pitch, car.roll], [0, 0, 0]);
});

Deno.test("a second blast in mid-air still lands level", () => {
  const car = spawnCar();
  applyExplosion(car, car.x, 0, car.z - 2);
  run(car, idle, 20);
  assert(applyExplosion(car, car.x, car.y - 1, car.z - 1) > 0);
  let before = { pitch: 0, roll: 0 };
  while (car.pitchRate !== 0 || car.rollRate !== 0) {
    before = { pitch: car.pitch, roll: car.roll };
    stepCar(car, idle);
    assert(!isOut(car));
  }
  assert(Math.cos(before.pitch) > 0.95 && Math.cos(before.roll) > 0.95);
});

Deno.test("every edge of the road is either a wall or a straight", () => {
  for (const { x1, z1, x2, z2 } of ROAD) {
    for (let t = 0.01; t < 1; t += 0.01) {
      for (
        const [x, z, nx, nz] of [
          [x1 + (x2 - x1) * t, z1, 0, Math.sign(z1 - z2)],
          [x1 + (x2 - x1) * t, z2, 0, Math.sign(z2 - z1)],
          [x1, z1 + (z2 - z1) * t, Math.sign(x1 - x2), 0],
          [x2, z1 + (z2 - z1) * t, Math.sign(x2 - x1), 0],
        ]
      ) {
        if (isOverRoad(x + nx * 0.01, z + nz * 0.01)) continue;
        const walled = WALLS.some((w) => {
          const p = nearestOnWall(w, x, z);
          return Math.hypot(p.x - x, p.z - z) < 1e-6;
        });
        assertEquals(walled, Math.abs(z) >= STRAIGHT_HALF, `at ${x}, ${z}`);
      }
    }
  }
});

Deno.test("a damaged car wobbles both ways, but still goes straight on", () => {
  for (const damage of [0, 1]) {
    const car = spawnCar();
    const { x } = car;
    car.vz = 20;
    const headings = [];
    for (let i = 0; i < 180; i++) {
      stepCar(car, gas, false, 1, 0, damage);
      headings.push(car.heading);
    }
    assertEquals(Math.max(...headings) > 0.02, damage > 0);
    assertEquals(Math.min(...headings) < -0.02, damage > 0);
    assert(Math.abs(car.x - x) < TRACK_HALF_WIDTH / 2, `${car.x - x} m off`);
  }
});

Deno.test("distant blasts do nothing", () => {
  const car = spawnCar();
  assertEquals(applyExplosion(car, car.x + 50, 0, car.z), 0);
  assert(!isAirborne(car));
});

Deno.test("cars can go past the edge by the thickness of a wall", () => {
  // Beside a straight, and where a wall is missing at the end of the yard.
  const straight = (off: number) => ({
    x: -TURN_RADIUS - TRACK_HALF_WIDTH - off,
    z: STRAIGHT_HALF / 2,
  });
  const yard = (off: number) => ({ x: -5, z: STRAIGHT_HALF + 25 + off });
  for (const at of [straight, yard]) {
    for (const [off, falls] of [[-0.05, false], [0.05, true]] as const) {
      const car = spawnCar();
      Object.assign(car, at(WALL_THICKNESS + off));
      assertAlmostEquals(
        nearestRoad(car.x, car.z).distance,
        WALL_THICKNESS + off,
        1e-6,
      );
      for (let i = 0; i < 30; i++) stepCar(car, idle, false, 1, 0);
      assertEquals(isOut(car), falls);
    }
  }
});
