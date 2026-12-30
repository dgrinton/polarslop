import {
  axesOf,
  CENTRE_HEIGHT,
  dot,
  type Ground,
  orientationOf,
  type Surface,
} from "./body.ts";
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  applyExplosion,
  brakingDistance,
  type Car,
  CAR_RADIUS,
  IDLE,
  type Input,
  isAirborne,
  isFlipped,
  isOut,
  spawnCar,
  stepCar,
  TOP_SPEED,
} from "./sim.ts";
import {
  ARCHES,
  CONTAINER_HEIGHT,
  isDrivable,
  isOverRoad,
  LANDING,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  nearestOn,
  POST_OFFSET,
  RAMP_HEIGHT,
  RAMP_LENGTH,
  ROAD,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_THINGS,
  wallAlong,
  WALLS,
} from "./track.ts";

const idle: Input = IDLE;
const gas: Input = { ...idle, throttle: 1 };

function run(car: Car, input: Input, ticks: number) {
  for (let i = 0; i < ticks; i++) stepCar(car, input);
}

function touchesWall(car: Car) {
  return WALLS.some((w) => {
    const { x, z } = nearestOn(w, car.x, car.z);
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
    // Fast cars can fly over the gap between the straights.
    if (!isDrivable(car.x, car.z)) return "cut across";
    if (car.x > 0 && car.z < STRAIGHT_HALF - 40) return "clean";
  }
  return "stuck";
}

/** How many ways of timing the turn get round it cleanly. */
function cleanHairpins(handbrake: boolean) {
  let clean = 0;
  // The faster the cars, the earlier they have to turn in.
  const earliest = Math.max(40, TOP_SPEED);
  for (let before = -15; before <= earliest; before += 2) {
    for (let hold = 0.3; hold <= 2.4; hold += 0.1) {
      if (attemptHairpin(before, hold, handbrake) === "clean") clean++;
    }
  }
  return clean;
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

Deno.test("a car reverses as fast as it drives forwards", () => {
  const ahead = spawnCar();
  const back = spawnCar();
  back.z = ahead.z = 0;
  run(ahead, gas, 60);
  run(back, { ...idle, throttle: -1 }, 60);
  assert(ahead.vz > 0);
  assert(Math.abs(ahead.vz + back.vz) < 0.01, `${ahead.vz}, ${back.vz}`);
});

Deno.test("the engine stops at a top speed, but boosts raise it", () => {
  const flat: Ground = () => plain(0, 0);
  const fastest = (throttle: number, boost: number) => {
    // Far away from everything.
    const car = { ...spawnCar(), x: 1e4, z: 0 };
    for (let i = 0; i < 60 * 60; i++) {
      stepCar(car, { ...idle, throttle }, false, boost, 0, 0, flat);
    }
    return car.vz;
  };
  // The straight is long enough to nearly get there.
  assert(fastest(1, 1) >= TOP_SPEED && fastest(1, 1) < TOP_SPEED * 1.1);
  assertAlmostEquals(fastest(-1, 1), -fastest(1, 1), 0.01);
  assert(fastest(1, 1.2) > fastest(1, 1) * 1.1);
});

Deno.test("a car reaches full speed before the first turn", () => {
  const car = spawnCar();
  while (car.z < STRAIGHT_HALF) stepCar(car, gas);
  const atTurn = car.vz;
  assert(atTurn > 30, `${atTurn} m/s`);
});

Deno.test("braking takes as far as expected", () => {
  for (const [from, to] of [[TOP_SPEED, 15], [30, 5]]) {
    const car = { ...spawnCar(), z: -100, vz: from };
    while (car.vz > to) {
      stepCar(car, { ...idle, throttle: -1, handbrake: true });
    }
    const expected = brakingDistance(from, to);
    assertAlmostEquals(car.z + 100, expected, 1 + expected * 0.05);
  }
  assertEquals(brakingDistance(10, 20), 0);
});

Deno.test("the handbrake is the best way round the hairpin at speed", () => {
  const drifting = cleanHairpins(true);
  assert(drifting > 0);
  assert(drifting > cleanHairpins(false));
});

Deno.test("the brakes stop a car sooner than the handbrake", () => {
  const distance = (input: Input) => {
    const car = { ...spawnCar(), z: -190, vz: TOP_SPEED };
    while (car.vz > TOP_SPEED / 3) stepCar(car, input);
    return car.z + 190;
  };
  const brakes = distance({ ...idle, throttle: -1 });
  const handbrake = distance({ ...idle, handbrake: true });
  assert(brakes < handbrake, `${brakes} m, ${handbrake} m`);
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
    assertEquals(applyExplosion(car, car.x + 1, car.y, car.z), 0);
  });
}

Deno.test("a blast can throw a car over a wall one container high", () => {
  const { x1, z1, z2 } = WALLS[5];
  assertEquals(WALL_THINGS[5].height, CONTAINER_HEIGHT);
  const car = spawnCar();
  // Far enough away to get off the ground first.
  car.x = x1 - 5;
  car.z = (z1 + z2) / 2;
  applyExplosion(car, car.x - 1, 0, car.z);
  run(car, idle, 180);
  assert(isOut(car) && car.x > x1, `ended at ${car.x}, ${car.y}`);
});

/** Level ground in all directions. */
const plain: Ground = () => ({ y: 0, normal: [0, 1, 0] });

const roll = (car: Car, ticks: number, ground = plain, input = idle) => {
  for (let i = 0; i < ticks; i++) {
    stepCar(car, input, false, 1, 0, 0, ground);
  }
};

Deno.test("a car stands still on its wheels", () => {
  const car = spawnCar();
  const { x, z } = car;
  run(car, idle, 300);
  for (const v of [car.x - x, car.z - z, car.y, car.pitch, car.roll, car.vy]) {
    assertAlmostEquals(v, 0, 1e-3);
  }
  assert(!isAirborne(car) && !isFlipped(car));
});

Deno.test("a blast from behind throws a car up, nose-first", () => {
  const car = spawnCar();
  applyExplosion(car, car.x, 0, car.z - 2);
  assert(car.pitchRate > 0);
  let apex = 0;
  for (let i = 0; i < 60; i++) {
    roll(car, 1);
    apex = Math.max(apex, car.y);
  }
  assert(apex > 1.5, `apex ${apex}`);
});

Deno.test("blasts leave some cars upside down, and all of them at rest", () => {
  let flipped = 0, upright = 0;
  for (let i = 0; i < 48; i++) {
    const car = spawnCar();
    const angle = i * 2.4, distance = i / 10;
    applyExplosion(
      car,
      car.x + Math.sin(angle) * distance,
      0,
      car.z + Math.cos(angle) * distance,
    );
    roll(car, 900);
    if (isFlipped(car)) flipped++;
    else upright++;
    assert(!isAirborne(car));
    assert(Math.hypot(car.vy, car.pitchRate, car.rollRate) < 0.3, `after ${i}`);
  }
  assert(flipped > 5 && upright > 5, `${flipped} flipped, ${upright} not`);
});

Deno.test("a car on its side lies on its wheels, not sunk into the road", () => {
  for (const side of [-1, 1]) {
    const car = { ...spawnCar(), y: 0.43, roll: side * Math.PI / 2 };
    roll(car, 300);
    // The wheels stick out this far from its middle.
    assertAlmostEquals(car.y + CENTRE_HEIGHT, 1.025, 0.05);
  }
});

Deno.test("however hard a car is spun, it isn't thrown far", () => {
  for (const spin of [{ rollRate: 60 }, { pitchRate: 60 }, { yawRate: 60 }]) {
    const car = { ...spawnCar(), ...spin };
    let apex = 0;
    for (let i = 0; i < 300; i++) {
      roll(car, 1);
      apex = Math.max(apex, car.y);
    }
    assert(apex < 6, `${JSON.stringify(spin)}: ${apex} m`);
  }
});

Deno.test("a car on its roof slides to a stop, and can't be driven", () => {
  const car = spawnCar();
  Object.assign(car, { roll: Math.PI, vz: 20 });
  roll(car, 600, plain, { ...gas, steer: 1 });
  assert(isFlipped(car) && !isAirborne(car) && !isOut(car));
  assert(Math.hypot(car.vx, car.vz) < 0.2);
});

Deno.test("orientations survive the trip to axes and back", () => {
  for (let i = 0; i < 200; i++) {
    const at = {
      heading: Math.sin(i) * 3,
      pitch: i % 20 === 0 ? Math.PI / 2 : Math.sin(i * 1.7) * 1.57,
      roll: Math.sin(i * 2.3) * 3.1,
    };
    const axes = axesOf(at);
    axesOf(orientationOf(axes, at.heading)).forEach((axis, n) =>
      assertAlmostEquals(dot(axis, axes[n]), 1, 1e-4)
    );
  }
});

/** Speed and turning gained in a tick, with ground only under one axle. */
function onOneAxle(isFront: boolean, input: Input) {
  const car = { ...spawnCar(), x: 0, z: 0, vz: 10 };
  const ground: Ground = (x, z) => (z > 0) === isFront ? plain(x, z) : null;
  const coasting = { ...car };
  stepCar(car, input, false, 1, undefined, 0, ground);
  stepCar(coasting, idle, false, 1, undefined, 0, ground);
  return {
    speed: car.vz - coasting.vz,
    turning: car.yawRate - coasting.yawRate,
  };
}

Deno.test("front wheels steer, and rear wheels have the engine", () => {
  const input = { ...gas, steer: 1 };
  const front = onOneAxle(true, input);
  assertAlmostEquals(front.speed, 0, 1e-6);
  assert(front.turning > 0.001);
  const rear = onOneAxle(false, input);
  assert(rear.speed > 0.1);
  assertAlmostEquals(rear.turning, 0, 1e-6);
  assert(onOneAxle(true, { ...idle, throttle: -1 }).speed < -0.01, "brakes");
});

Deno.test("a car can stand on a slope, and take off from a ramp", () => {
  const angle = 0.25;
  const hill: Surface = {
    y: 0,
    normal: [0, Math.cos(angle), -Math.sin(angle)],
  };
  const ramp: Ground = (x, z) =>
    z > 0 && z < 10 ? { ...hill, y: z * Math.tan(angle) } : plain(x, z);
  const parked = { ...spawnCar(), x: 0, z: 5, y: 5 * Math.tan(angle) };
  roll(parked, 20, ramp);
  assertAlmostEquals(parked.pitch, -angle, 0.05);
  assert(parked.vz < 0, "slides down it");

  const car = { ...spawnCar(), x: 0, z: -20, vz: 40 };
  let clear = false;
  for (let i = 0; i < 300; i++) {
    roll(car, 1, ramp);
    clear ||= car.z > 12 && car.y > 1.5;
  }
  assert(clear);
  assertAlmostEquals(car.y, 0, 0.05);
});

/** In the middle of a side lane, before the ramp, on either side. */
const inLane = (way: number, speed: number): Car => ({
  ...spawnCar(),
  x: -way * (TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2),
  z: 0,
  heading: way > 0 ? 0 : Math.PI,
  vz: way * speed,
});

Deno.test("side lanes end in a jump, for cars that are fast enough", () => {
  for (const way of [1, -1]) {
    for (const [speed, makesIt] of [[35, true], [10, false]] as const) {
      const car = inLane(way, speed);
      let apex = 0;
      for (let i = 0; i < 400 && !isOut(car); i++) {
        if (car.z * way > LANDING.z2 - 5) break;
        // Roll along at the same speed.
        const slow = car.vz * way < speed;
        stepCar(car, slow ? gas : idle);
        apex = Math.max(apex, car.y);
      }
      assert(apex > RAMP_HEIGHT * 0.9, `apex ${apex}`);
      assertEquals(isOut(car), !makesIt, `${speed} m/s`);
      if (makesIt) assert(!isFlipped(car));
    }
  }
});

Deno.test("arches have room to drive through, between solid posts", () => {
  for (const arch of ARCHES) {
    const heading = arch.x < 0 ? 0 : Math.PI;
    const way = Math.cos(heading);
    for (const [aside, passes] of [[0, true], [4, true], [6.9, false]]) {
      const car = spawnCar();
      Object.assign(car, {
        x: arch.x + Number(aside),
        z: arch.z - way * 10,
        heading,
        vz: way * 15,
      });
      let through = false;
      for (let i = 0; i < 90; i++) {
        stepCar(car, idle);
        through ||= (car.z - arch.z) * way > 3;
      }
      assertEquals(through, passes, `${aside} m from the middle`);
    }
    // They stop shots too.
    const across = [0, POST_OFFSET].map((aside) =>
      wallAlong(0, arch.x + aside, arch.z - 5, 0, 10)
    );
    assert(across[0] === Infinity && across[1] < 0.5);
  }
});

Deno.test("a car half on a ramp tips over, without any sudden jolts", () => {
  const edge = TURN_RADIUS + TRACK_HALF_WIDTH;
  for (const way of [1, -1]) {
    for (const speed of [15, 30, 42]) {
      for (const over of [-0.6, -0.2, 0.2, 0.6]) {
        const car = inLane(way, speed);
        car.x = -way * (edge + over);
        car.z = way * (LANE_HALF_LENGTH - RAMP_LENGTH - 3);
        let roll = 0;
        for (let i = 0; i < 200 && car.z * way < LANE_HALF_LENGTH; i++) {
          const { vx, vz } = car;
          stepCar(car, idle);
          const jolt = Math.hypot(car.vx - vx, car.vz - vz);
          assert(jolt < 6, `${jolt} when ${over} m over, at ${speed} m/s`);
          roll = Math.max(roll, Math.abs(car.roll));
        }
        assert(roll > 0.2, `roll ${roll}`);
      }
    }
  }
});

Deno.test("cars on the road bounce off the side of a ramp", () => {
  for (const way of [1, -1]) {
    const car = spawnCar();
    Object.assign(car, {
      x: -way * TURN_RADIUS,
      z: way * (LANE_HALF_LENGTH - 3),
      vx: -way * 12,
    });
    let furthest = 0;
    for (let i = 0; i < 90; i++) {
      stepCar(car, idle);
      furthest = Math.max(furthest, Math.abs(car.x));
    }
    assert(furthest < TURN_RADIUS + TRACK_HALF_WIDTH, `got to ${furthest}`);
    assert(furthest > TURN_RADIUS + TRACK_HALF_WIDTH - 2);
  }
});

Deno.test("a car hangs over the edge until its middle is past it", () => {
  const edge = -TURN_RADIUS - TRACK_HALF_WIDTH;
  for (const [over, falls] of [[-0.2, false], [0.5, true]] as const) {
    const car = spawnCar();
    // Clear of the side lane and landing strip.
    Object.assign(car, { x: edge - over, z: STRAIGHT_HALF * 0.75 });
    run(car, idle, 300);
    assertEquals(isOut(car), falls, `${over} m over`);
    if (falls) assert(Math.abs(car.roll) > 0.5, "topples");
  }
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
          const p = nearestOn(w, x, z);
          return Math.hypot(p.x - x, p.z - z) < 1e-6;
        });
        assertEquals(walled, Math.abs(z) >= STRAIGHT_HALF, `at ${x}, ${z}`);
      }
    }
  }
});

Deno.test("a damaged car turns later, but just as much", () => {
  /** How far it has turned after 20 ticks of steering, and once straight. */
  const turned = (damage: number) => {
    // Left compared to right, which cancels out the wobble.
    const [left, right] = [1, -1].map((steer) => {
      const car = { ...spawnCar(), vz: 30 };
      const headings = [];
      for (let i = 0; i < 400; i++) {
        const input = { ...gas, steer: i < 20 ? steer : 0 };
        stepCar(car, input, false, 1, 0, damage, plain);
        headings.push(car.heading);
      }
      return headings;
    });
    return [19, 399].map((tick) => left[tick] - right[tick]);
  };
  const [early, late] = turned(0);
  const [damagedEarly, damagedLate] = turned(1);
  assert(damagedEarly < early / 2, `${damagedEarly} of ${early}`);
  assertAlmostEquals(damagedLate / late, 1, 0.05);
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
