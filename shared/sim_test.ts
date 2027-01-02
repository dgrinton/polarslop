import {
  axesOf,
  CENTRE_HEIGHT,
  dot,
  type Ground,
  INERTIA,
  MAX_SPIN,
  orientationOf,
  type Surface,
} from "./body.ts";
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { type MaterialName, MATERIALS } from "./materials.ts";
import {
  applyExplosion,
  brakingDistance,
  BUMPER_RADIUS,
  type Car,
  CAR_RADIUS,
  collide,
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
  BEND_RADIUS,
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
  ROAD_THICKNESS,
  STRAIGHT_HALF,
  surfaceAt,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_THINGS,
  wallAlong,
  WALLS,
} from "./track.ts";
import { RULE_LIMITS } from "./world.ts";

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
 * Drive up the straight, brake to some speed, turn left with full lock `before`
 * metres from the hairpin for `hold` seconds, then use the gas to get out of it
 * and onto the other straight. All without the handbrake.
 */
function attemptHairpin(speed: number, before: number, hold: number) {
  const car = spawnCar();
  const brakeAt = STRAIGHT_HALF - before - 5 -
    brakingDistance(TOP_SPEED, speed);
  let turning = 0;
  for (let i = 0; i < 1200; i++) {
    const brake = car.z > brakeAt && car.vz > speed;
    if (turning > 0 || car.z > STRAIGHT_HALF - before) turning++;
    if (turning === 0) stepCar(car, brake ? { ...idle, throttle: -1 } : gas);
    else if (turning <= hold * 60) stepCar(car, { ...idle, steer: 1 });
    else {
      const aim = (TURN_RADIUS - car.x) * 0.06 - car.vx * 0.05;
      const want = Math.PI - Math.max(-0.6, Math.min(0.6, aim));
      const error = want - car.heading;
      const steer = error * 4 - car.yawRate * 0.8;
      stepCar(car, {
        ...idle,
        throttle: Math.abs(error) > 1.2 ? 0.4 : 1,
        steer: Math.max(-1, Math.min(1, steer)),
      });
    }
    if (isOut(car) || touchesWall(car) || !isDrivable(car.x, car.z)) {
      return false;
    }
    if (car.x > 0 && car.z < STRAIGHT_HALF - 40) return true;
  }
  return false;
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
  const flat: Ground = () => plain(0, 0, 0);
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

Deno.test("there's no need for the handbrake to get round the hairpin", () => {
  let clean = 0;
  for (const speed of [12, 16, 20]) {
    for (let before = -4; before <= 12; before += 4) {
      for (let hold = 0.4; hold <= 1.6; hold += 0.3) {
        if (attemptHairpin(speed, before, hold)) clean++;
      }
    }
  }
  assert(clean > 3, `${clean} ways round it`);
});

Deno.test("on ice, the gas swings the tail round, but a tap settles", () => {
  for (const part of [0.6, 0.9]) {
    const slide = (steered: number, ticks: number) => {
      const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED * part };
      roll(car, steered, levelOn("ice"), { ...gas, steer: 1 });
      roll(car, ticks - steered, levelOn("ice"), gas);
      return car.heading - Math.atan2(car.vx, car.vz);
    };
    const held = slide(60, 60), tapped = slide(15, 180);
    assert(held > 0.35, `${held} at ${part}`);
    assertAlmostEquals(tapped, 0, 0.1);
  }
});

Deno.test("full throttle and full lock from a standstill spins out on ice", () => {
  const mostSlide = (material: MaterialName) => {
    const car = { ...spawnCar(), x: 1e4, z: 0 };
    let most = 0;
    for (let i = 0; i < 180; i++) {
      roll(car, 1, levelOn(material), { ...gas, steer: 1 });
      if (i < 20) continue; // too slow to tell
      const slide = car.heading - Math.atan2(car.vx, car.vz);
      most = Math.max(
        most,
        Math.abs(Math.atan2(Math.sin(slide), Math.cos(slide))),
      );
    }
    return most;
  };
  assert(mostSlide("ice") > Math.PI / 2, `${mostSlide("ice")}`);
  assert(mostSlide("concrete") < 0.5, `${mostSlide("concrete")}`);
});

Deno.test("the rear wheels break loose on the gas in a bend, until it lifts", () => {
  for (const material of ["ice", "snow", "asphalt"] as const) {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED * 0.4 };
    roll(car, 60, levelOn(material), { ...gas, steer: 0.5 });
    const spinning = car.wheelspin;
    assert(spinning > 0.2, `${spinning} on ${material}`);
    roll(car, 60, levelOn(material), idle);
    assert(car.wheelspin < 0.1 * spinning, `${car.wheelspin} on ${material}`);
  }
});

Deno.test("cars pull away just as fast on anything, with no wheelspin", () => {
  const ways = (["ice", "snow", "asphalt", "concrete"] as const).map((m) => {
    const car = { ...spawnCar(), x: 1e4, z: 0 };
    roll(car, 180, levelOn(m), gas);
    assertEquals(car.wheelspin, 0);
    return car.z;
  });
  for (const way of ways) assertAlmostEquals(way, ways[0], 1e-6);
});

Deno.test("on ice the tail slides, on the gas, off it, or on the brakes", () => {
  for (const throttle of [1, 0, -1]) {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED * 0.7 };
    roll(car, 60, levelOn("ice"), { ...idle, throttle, steer: 1 });
    const slide = car.heading - Math.atan2(car.vx, car.vz);
    assert(slide > 0.4, `${slide} with throttle ${throttle}`);
  }
});

Deno.test("holding a turn on an icy straight spins a car only at top speed", () => {
  const furthest = (speed: number) => {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: speed };
    let most = 0;
    for (let i = 0; i < 300; i++) {
      roll(car, 1, levelOn("ice"), { ...gas, steer: Number(i < 30) });
      const angle = car.heading - Math.atan2(car.vx, car.vz);
      most = Math.max(
        most,
        Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))),
      );
    }
    return most;
  };
  assert(furthest(TOP_SPEED) > Math.PI / 2);
  assert(furthest(TOP_SPEED / 2) < Math.PI / 4);
  // Nobody touching the wheel is still safe.
  const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED };
  roll(car, 300, levelOn("ice"), gas);
  assertAlmostEquals(car.heading, 0, 1e-6);
});

Deno.test("at low speed on ice, countersteering catches a slide", () => {
  for (const speed of [0, 5, 10, 15]) {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: speed };
    const slide = () => {
      const angle = car.heading - Math.atan2(car.vx, car.vz);
      return Math.atan2(Math.sin(angle), Math.cos(angle));
    };
    const drive = (steer: number) =>
      roll(car, 1, levelOn("ice"), { ...gas, steer });
    for (let i = 0; i < 40 || (slide() < 0.7 && i < 300); i++) drive(1);
    assert(slide() >= 0.7, `never slid from ${speed}`);
    // It takes a moment to react, and then keys are either up or down.
    for (let i = 0; i < 12; i++) drive(1);
    let ticks = 0;
    for (; ticks < 180 && Math.abs(slide()) > 0.1; ticks++) {
      const ahead = slide() + car.yawRate * 0.2;
      drive(Math.abs(ahead) < 0.1 ? 0 : -Math.sign(ahead));
    }
    assert(ticks < 120, `${ticks} ticks from ${speed}`);
  }
});

Deno.test("lifting off turns a car tighter than staying on the gas", () => {
  /** How far its course has turned, for every metre it went. */
  const tightness = (throttle: number) => {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED * 0.8 };
    let metres = 0;
    for (let i = 0; i < 90; i++) {
      roll(car, 1, levelOn("asphalt"), { ...idle, steer: 1, throttle });
      metres += Math.hypot(car.vx, car.vz) / 60;
    }
    return Math.atan2(car.vx, car.vz) / metres;
  };
  assert(tightness(0) > tightness(1), `${tightness(0)}, ${tightness(1)}`);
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

/** Turning left from some speed, on level ground without any edges. */
function corner(speed: number, input: Partial<Input>, ticks: number) {
  const car = { ...spawnCar(), x: 1e4, z: 0, vz: speed };
  for (let i = 0; i < ticks; i++) {
    stepCar(car, { ...idle, steer: 1, ...input }, false, 1, 0, 0, plain);
  }
  const course = Math.atan2(car.vx, car.vz);
  return { course, slide: car.heading - course };
}

Deno.test("faster cars run wider, and so do those that are braking", () => {
  const slow = corner(TOP_SPEED / 3, {}, 30);
  const fast = corner(TOP_SPEED, {}, 30);
  assert(slow.course > fast.course * 1.3, `${slow.course}, ${fast.course}`);
  const braking = corner(TOP_SPEED, { throttle: -1 }, 30);
  assert(braking.course < fast.course, `${braking.course}, ${fast.course}`);
});

Deno.test("the handbrake lets the back of the car go", () => {
  const gripping = corner(TOP_SPEED * 0.7, {}, 40);
  const sliding = corner(TOP_SPEED * 0.7, { handbrake: true }, 40);
  assert(gripping.slide < 0.3, `${gripping.slide}`);
  assert(sliding.slide > 2 * gripping.slide, `${sliding.slide}`);
});

Deno.test("cars turn less on ice than on concrete", () => {
  const [ice, concrete] = (["ice", "concrete"] as const).map((material) => {
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED / 2 };
    roll(car, 60, levelOn(material), { ...idle, steer: 1 });
    return Math.atan2(car.vx, car.vz);
  });
  assert(ice > 0 && ice < concrete * 0.8, `${ice}, ${concrete}`);
});

Deno.test("each axle grips what's under it", () => {
  const spun = (front: MaterialName, rear: MaterialName) => {
    const car = { ...spawnCar(), x: 1e4, z: 0, vx: 8, vz: 20 };
    stepCar(
      car,
      idle,
      false,
      1,
      0,
      0,
      (x, z, y) => levelOn(z > 0 ? front : rear)(x, z, y),
    );
    return car.yawRate;
  };
  // Sliding left, whichever end holds on better is the one that lags behind.
  assert(spun("ice", "concrete") > spun("concrete", "ice") + 0.01);
});

Deno.test("a car that starts to slide straightens up when let go", () => {
  const car = { ...spawnCar(), x: 1e4, z: 0, vz: TOP_SPEED * 0.7 };
  for (let i = 0; i < 150; i++) {
    const input = i < 20 ? { ...idle, steer: 1, handbrake: true } : idle;
    stepCar(car, input, false, 1, 0, 0, plain);
  }
  const slide = car.heading - Math.atan2(car.vx, car.vz);
  assertAlmostEquals(slide, 0, 0.05);
  assertAlmostEquals(car.yawRate, 0, 0.05);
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
const levelOn = (material: MaterialName): Ground => () => ({
  y: 0,
  normal: [0, 1, 0],
  material,
});
const plain = levelOn("concrete");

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

Deno.test("cars of any size stand on their wheels, and drive alike", () => {
  const drives = [1, ...RULE_LIMITS.size.map((percent) => percent / 100)].map(
    (size) => {
      const car = { ...spawnCar(), size, x: 1e4, z: 0 };
      roll(car, 120);
      assertAlmostEquals(car.y, 0, 0.01);
      roll(car, 200, levelOn("ice"), gas);
      roll(car, 40, levelOn("ice"), { ...gas, steer: 0.3 });
      return car;
    },
  );
  const [usual, ...others] = drives;
  for (const { z, heading } of others) {
    assertAlmostEquals(z / usual.z, 1, 0.03);
    assertAlmostEquals(heading, usual.heading, 0.1);
  }
});

Deno.test("big cars touch walls and each other from further away", () => {
  for (const size of RULE_LIMITS.size.map((percent) => percent / 100)) {
    const a = { ...spawnCar(), size, x: 1e4, z: 0 };
    const near = 2 * BUMPER_RADIUS * size;
    for (const [gap, moved] of [[near - 0.1, true], [near + 0.1, false]]) {
      const b = { ...a, x: a.x + Number(gap) };
      collide({ ...a }, b);
      assertEquals(b.x !== a.x + Number(gap), moved);
    }
    const car = { ...spawnCar(), size, x: 0, z: STRAIGHT_HALF + 15, vz: 10 };
    run(car, idle, 120);
    const wall = Math.min(...WALLS.map((w) => {
      const { x, z } = nearestOn(w, car.x, car.z);
      return Math.hypot(x - car.x, z - car.z);
    }));
    assert(wall > CAR_RADIUS * size - 1e-4, `${wall} m away`);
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
  const ground: Ground = (x, z, y) =>
    (z > 0) === isFront ? plain(x, z, y) : null;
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
  assert(front.speed <= 0, "turned wheels only slow it down");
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
    material: "concrete",
  };
  const ramp: Ground = (x, z, y) =>
    z > 0 && z < 10 ? { ...hill, y: z * Math.tan(angle) } : plain(x, z, y);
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
      vx: -way * 20,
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
    let rolled = 0;
    for (let i = 0; i < 300; i++) {
      stepCar(car, idle);
      rolled = Math.max(rolled, Math.abs(car.roll));
    }
    assertEquals(isOut(car), falls, `${over} m over`);
    if (falls) assert(rolled > 0.5, "topples");
  }
});

/** Thrown at the far side of the gap between the straights, from this low. */
function acrossTheGap(y: number, way: number) {
  const car = spawnCar();
  const edge = TURN_RADIUS - TRACK_HALF_WIDTH;
  Object.assign(car, { x: way * (edge - 3), y, z: STRAIGHT_HALF / 2 });
  Object.assign(car, { heading: way * Math.PI / 2, vx: way * 20 });
  let furthest = -Infinity;
  while (!isOut(car)) {
    stepCar(car, idle);
    furthest = Math.max(furthest, car.x * way - edge);
    if (furthest > 3) break;
  }
  return { car, furthest };
}

Deno.test("the edges of the road stop cars that are too low to get up", () => {
  for (const way of [-1, 1]) {
    for (const part of [0.75, 0.85, 0.95]) {
      const { car, furthest } = acrossTheGap(-ROAD_THICKNESS * part, way);
      assert(furthest < 0, `got ${furthest} m in, from ${part}`);
      assert(isOut(car) && car.vx * way < 5, `still at ${car.vx}`);
    }
  }
});

Deno.test("a car that just misses the edge of the road still gets up", () => {
  for (const way of [-1, 1]) {
    const { car, furthest } = acrossTheGap(0, way);
    assert(furthest > 3 && car.y > -0.5, `at ${furthest}, ${car.y}`);
  }
});

Deno.test("cars can pass under the road", () => {
  const { furthest } = acrossTheGap(-2 * ROAD_THICKNESS, 1);
  assert(furthest > 3, `got ${furthest} m in`);
});

Deno.test("tipping over the edge doesn't fling a car away", () => {
  const edge = TURN_RADIUS + TRACK_HALF_WIDTH;
  for (let heading = 0; heading < 6; heading += 0.5) {
    const car = spawnCar();
    Object.assign(car, { x: edge + 0.7, z: STRAIGHT_HALF * 0.75, heading });
    while (!isOut(car)) {
      stepCar(car, idle);
      assert(Math.hypot(car.vx, car.vz) < 6, `${car.vx}, ${car.vz}`);
    }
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

Deno.test("a damaged car turns later, but nearly as much", () => {
  /** How far it has turned after 20 ticks of steering, and once straight. */
  const turned = (damage: number) => {
    // Left compared to right, which cancels out the wobble.
    const [left, right] = [1, -1].map((steer) => {
      // Far away from everything.
      const car = { ...spawnCar(), x: 1e4, z: 0, vz: 30 };
      const headings = [];
      for (let i = 0; i < 400; i++) {
        // Gently, so that the tyres don't let go.
        // At a steady speed, as faster cars turn less.
        const throttle = Math.hypot(car.vx, car.vz) < 30 ? 1 : 0;
        const input = { ...idle, throttle, steer: i < 20 ? steer * 0.3 : 0 };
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
  assertAlmostEquals(damagedLate / late, 1, 0.1);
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

Deno.test("bends are like the straights, with more grip outside them", () => {
  const gripAt = (x: number, z: number) =>
    MATERIALS[surfaceAt(x, z)!.material].grip;
  for (const end of [1, -1]) {
    const straight = gripAt(-TURN_RADIUS * end, 0);
    const at = (angle: number, away: number): [number, number] => [
      -Math.cos(angle) * away * end,
      (STRAIGHT_HALF + Math.sin(angle) * away) * end,
    ];
    let outside = 0;
    for (let angle = 0.05; angle < Math.PI; angle += 0.05) {
      assertEquals(gripAt(...at(angle, TURN_RADIUS)), straight);
      const wide = at(angle, BEND_RADIUS + 0.5);
      if (!isOverRoad(...wide)) continue;
      assert(gripAt(...wide) > straight);
      outside++;
    }
    assert(outside > 0);
  }
});

Deno.test("cars that hit each other never gain energy", () => {
  const energy = ({ vx, vz, yawRate, pitchRate, rollRate }: Car) => {
    // Spins get cut to the limit as soon as the car moves.
    const spin = Math.hypot(yawRate, pitchRate, rollRate);
    const part = Math.min(1, MAX_SPIN / Math.max(spin, 1e-9)) ** 2;
    const [pitching, yawing, rolling] = INERTIA;
    return (vx ** 2 + vz ** 2 +
      part * (pitching * pitchRate ** 2 + yawing * yawRate ** 2 +
          rolling * rollRate ** 2)) / 2;
  };
  let hits = 0;
  for (let speed = 5; speed <= 60; speed += 5) {
    for (const other of [0, 0.5, -1]) {
      for (let heading = 0; heading < 2 * Math.PI; heading += Math.PI / 8) {
        for (const x of [-1.5, -0.7, 0, 0.7, 1.5]) {
          const a = { ...spawnCar(), x: 0, z: 0, heading: 0, vz: speed };
          const b = { ...spawnCar(), x, z: 2.2, heading };
          b.vx = Math.sin(heading) * speed * other;
          b.vz = Math.cos(heading) * speed * other;
          const before = energy(a) + energy(b);
          const { vz } = a;
          collide(a, b);
          if (a.vz !== vz) hits++;
          const gained = energy(a) + energy(b) - before;
          assert(gained < 1e-6, `${gained} at ${[speed, other, heading, x]}`);
        }
      }
    }
  }
  assert(hits > 100);
});

Deno.test("a car that's going sideways turns the way it's pushed", () => {
  const ground = () =>
    (
      { y: 0, normal: [0, 1, 0] as [number, number, number], material: "ice" }
    ) as const;
  /** How far it turns when it's pushed at this end: 1 is its nose. */
  const turned = (end: number) => {
    const heading = Math.PI / 2;
    const still = { ...spawnCar(), y: 0, pitch: 0, roll: 0, vx: 0 };
    const pushed = { ...still, x: -end, z: 2.6, heading, vz: 30 };
    const pusher = { ...still, x: 0, z: 0, heading: 0, vz: 34 };
    for (let i = 0; i < 20; i++) {
      stepCar(pushed, idle, false, 1, 0, 0, ground);
      stepCar(pusher, { ...idle, throttle: 1 }, false, 1, 0, 0, ground);
      collide(pushed, pusher);
    }
    return pushed.heading - heading;
  };
  // Its nose points to the left of where the other is going.
  assert(turned(1) < -0.1, `${turned(1)}`);
  assert(turned(-1) > 0.1, `${turned(-1)}`);
});

Deno.test("steering into a fast slide on ice catches it", () => {
  const ground = () =>
    (
      { y: 0, normal: [0, 1, 0] as [number, number, number], material: "ice" }
    ) as const;
  const slid = (isCatching: boolean) => {
    const car = {
      ...{ ...spawnCar(), y: 0, pitch: 0, roll: 0 },
      ...{ heading: 1, vx: 0, vz: 45, yawRate: 2 },
    };
    let most = 0;
    for (let i = 0; i < 90; i++) {
      const angle = car.heading - Math.atan2(car.vx, car.vz);
      most = Math.max(most, angle);
      const steer = isCatching ? Math.max(-1, Math.min(1, -4 * angle)) : 0;
      stepCar(car, { ...idle, steer }, false, 1, 0, 0, ground);
    }
    return most;
  };
  assert(slid(true) < Math.PI / 2, `${slid(true)}`);
  assert(slid(true) < slid(false), `${slid(true)}, or ${slid(false)}`);
});
