import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { dot, type Vec } from "./body.ts";
import { MATERIALS } from "./materials.ts";
import {
  type Car,
  CAR_RADIUS,
  IDLE,
  isFlipped,
  isOut,
  spawnCar,
  stepCar,
  TOP_SPEED,
} from "./sim.ts";
import { createGuide, rightOf } from "./guide.ts";
import { besideOval, HALF_WIDTH, OVAL, RADIUS } from "./speedway.ts";
import {
  besideTrack,
  distanceToBend,
  hasSea,
  headingAt,
  heightNear,
  isIcy,
  isOverRoad,
  LAP_LENGTH,
  PICKUP_SPOTS,
  placeAt,
  STARTS,
  surfaceAt,
  useTrack,
  wallAlong,
} from "./track.ts";
import { isAlive } from "./world.ts";

function onSpeedway(name: string, test: () => void) {
  Deno.test(name, () => {
    useTrack("speedway");
    try {
      test();
    } finally {
      useTrack("wharf");
    }
  });
}

const LANES = [-7, -3, 0, 4, 7.5];

function carAt(progress: number, aside: number, speed: number, turn = 0): Car {
  const heading = headingAt(progress) + turn;
  return {
    ...spawnCar(),
    ...placeAt({ progress, aside }),
    heading,
    vx: Math.sin(heading) * speed,
    vz: Math.cos(heading) * speed,
  };
}

/** As fast as cars go elsewhere, steering along a lane. */
function drive(car: Car, lane: number) {
  const speed = Math.hypot(car.vx, car.vz);
  const { progress } = besideTrack(car.x, car.z);
  const to = placeAt({ progress: progress + 6 + speed * 0.35, aside: lane });
  const error = Math.atan2(to.x - car.x, to.z - car.z) - car.heading;
  const turn = headingAt(progress + 1) - headingAt(progress);
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const steer = 3 * wrap(error) - 0.8 * (car.yawRate - wrap(turn) * speed);
  stepCar(car, {
    ...IDLE,
    throttle: speed < TOP_SPEED ? 1 : 0,
    steer: Math.max(-1, Math.min(1, steer)),
  });
}

onSpeedway("every lane of the speedway can be held at speed", () => {
  for (const lane of LANES) {
    const car = carAt(20, lane, TOP_SPEED * 0.9);
    for (let i = 0; i < 60 * 40; i++) {
      drive(car, lane);
      const { aside } = besideTrack(car.x, car.z);
      const speed = Math.hypot(car.vx, car.vz);
      assert(Math.abs(aside - lane) < 3, `${aside} m in lane ${lane}`);
      assert(speed > TOP_SPEED * 0.85, `${speed} m/s in lane ${lane}`);
      assert(!isFlipped(car));
    }
  }
});

onSpeedway("riding the wall round a bend is slower than driving it", () => {
  const speedAfter = (aside: number, steer: number | undefined) => {
    const car = carAt(LAP_LENGTH / 4, aside, TOP_SPEED);
    for (let i = 0; i < 60 * 3; i++) {
      if (steer === undefined) drive(car, aside);
      else stepCar(car, { ...IDLE, throttle: 1, steer });
    }
    return Math.hypot(car.vx, car.vz);
  };
  const ridden = speedAfter(HALF_WIDTH - CAR_RADIUS, 0);
  const driven = speedAfter(0, undefined);
  assert(ridden < 0.9 * driven, `${ridden} m/s, not ${driven}`);
});

onSpeedway("the banks are smooth, and steeper in the bends", () => {
  const off = 1e-3;
  const steepest: number[] = [];
  for (let progress = 1; progress < LAP_LENGTH; progress += 7) {
    for (const aside of [-20, ...LANES]) {
      const { x, z } = placeAt({ progress, aside });
      const { y, normal } = surfaceAt(x, z)!;
      assertEquals(y, heightNear(x, z));
      // Along the ground, either way, is level with it.
      for (const [dx, dz] of [[off, 0], [0, off]]) {
        const rise = (heightNear(x + dx, z + dz) - y) / off;
        const along: Vec = [dx / off, rise, dz / off];
        assertAlmostEquals(dot(along, normal), 0, 0.01);
      }
      if (aside < -HALF_WIDTH) assertEquals(y, 0);
      if (aside === 0) steepest.push(normal[1]);
    }
  }
  const middle = surfaceAt(...at(LAP_LENGTH / 2 + 40))!.normal[1];
  assert(Math.min(...steepest) < middle - 0.05);
});
const at = (progress: number): [number, number] => {
  const { x, z } = placeAt({ progress, aside: 0 });
  return [x, z];
};

onSpeedway("nobody gets through the fence", () => {
  for (const progress of [60, 200, 317, 500]) {
    for (const turn of [-0.3, -0.8, -Math.PI / 2]) {
      const car = carAt(progress, 0, TOP_SPEED, turn);
      for (let i = 0; i < 60 * 5; i++) {
        stepCar(car, { ...IDLE, throttle: 1 });
        const { aside } = besideTrack(car.x, car.z);
        assert(aside < HALF_WIDTH + CAR_RADIUS, `${aside} m`);
      }
    }
  }
});

onSpeedway("shots hit the fence from inside, but not from outside", () => {
  for (const progress of [60, 317, 700]) {
    const inside = placeAt({ progress, aside: 0 });
    const outside = placeAt({ progress, aside: 9 });
    const [dx, dz] = [outside.x - inside.x, outside.z - inside.z];
    const out = wallAlong(0, inside.x, inside.z, 2 * dx, 2 * dz, inside.y);
    assertAlmostEquals(out, (HALF_WIDTH + 0.3) / 18, 0.02);
    const [x, z] = [inside.x + 2 * dx, inside.z + 2 * dz];
    assertEquals(wallAlong(0, x, z, -2 * dx, -2 * dz, inside.y), Infinity);
  }
});

onSpeedway("there's grass in the middle, all level", () => {
  assertEquals(surfaceAt(0, 0)!.material, "grass");
  assertEquals(surfaceAt(0, 0)!.y, 0);
  assertEquals(surfaceAt(...at(317))!.material, "asphalt");
});

onSpeedway("the speedway can freeze over, and no other track", () => {
  const middle = at(317);
  const grip = MATERIALS[surfaceAt(...middle)!.material].grip;
  useTrack("speedway", true);
  assertEquals(surfaceAt(...middle)!.material, "ice");
  assertEquals(surfaceAt(0, 0), null);
  assertEquals(hasSea(), true);
  assert(MATERIALS.ice.grip < grip);
  useTrack("mountain", true);
  assert(!isIcy());
  useTrack("speedway");
  assertEquals(surfaceAt(...middle)!.material, "asphalt");
});

onSpeedway("cars aren't flung off the edges of the ice", () => {
  useTrack("speedway", true);
  for (const aside of [8.2, 7, -7, -8.2]) {
    for (const speed of [0, 9, 12]) {
      for (const turned of [0.1, 1, 1.57, 3.1]) {
        const way = Math.sign(aside);
        const car = carAt(300, aside, speed, way * turned);
        for (let i = 0; i < 60 * 6 && !isOut(car); i++) {
          const before = car.vy;
          stepCar(car, IDLE);
          // Landing stops it, but nothing throws it up.
          assert(car.vy < Math.max(0, before) + 5, `${aside} ${speed}`);
        }
      }
    }
  }
});

onSpeedway("cars that hang over the edge can get off it again", () => {
  useTrack("speedway", true);
  for (const aside of [6, 7.5, 8.5, -6, -7.5, -8.5]) {
    for (const speed of [3, 6, 9, 12]) {
      const car = carAt(300, aside, speed, -Math.sign(aside) * Math.PI / 2);
      for (let i = 0; i < 60 * 5; i++) stepCar(car, IDLE);
      const { x, z } = car;
      for (let i = 0; i < 60 * 3; i++) stepCar(car, { ...IDLE, throttle: 1 });
      const moved = Math.hypot(car.x - x, car.z - z);
      assert(isOut(car) || moved > 3, `${aside} ${speed}: ${moved}`);
    }
  }
});

onSpeedway("cars that run a bit wide on the ice can steer back in", () => {
  useTrack("speedway", true);
  const STARTS = [[7.5, 34, 0.16], [8.2, 28, 0.16], [8.2, 34, 0.1]];
  for (const progress of [240, 300, 700]) {
    for (const [aside, speed, turned] of STARTS) {
      const car = carAt(progress, aside, speed, -turned);
      let widest = 0;
      for (let i = 0; i < 60 * 2; i++) {
        const here = besideTrack(car.x, car.z);
        widest = Math.max(widest, here.aside);
        const to = placeAt({ progress: here.progress + 22, aside: 2 });
        const error = Math.atan2(to.x - car.x, to.z - car.z) - car.heading;
        const turn = Math.atan2(Math.sin(error), Math.cos(error));
        const steer = Math.max(-1, Math.min(1, turn * 2.5));
        stepCar(car, { ...IDLE, throttle: 0.7, steer });
      }
      const end = besideTrack(car.x, car.z).aside;
      assert(widest > 8 && Math.abs(end) < 7, `${speed}: ${widest}, ${end}`);
    }
  }
});

onSpeedway("cars slide off the ice on both sides, into the sea", () => {
  useTrack("speedway", true);
  for (const progress of [60, 317, 700]) {
    for (const way of [1, -1]) {
      const car = carAt(progress, -5 * way, 20, way * Math.PI / 2);
      for (let i = 0; i < 60 * 6 && !isOut(car); i++) stepCar(car, IDLE);
      assert(isOut(car), `${car.y}`);
    }
    // And there's nothing there for shots to hit.
    const [a, b] = [0, 20].map((aside) => placeAt({ progress, aside }));
    assertEquals(wallAlong(0, a.x, a.z, b.x - a.x, b.z - a.z, a.y), Infinity);
  }
  for (const { x, z } of PICKUP_SPOTS) assert(isOverRoad(x, z));
});

onSpeedway("rounds start on the straights, and boxes are on the ground", () => {
  for (const start of STARTS) assert(distanceToBend(start) > 20, `${start}`);
  for (const { x, y, z } of PICKUP_SPOTS) {
    assertAlmostEquals(y, heightNear(x, z), 1e-9);
  }
});

Deno.test("bots go round the speedway nearly flat out", () => {
  const game = new Game({ minPlayers: 1, pickups: false });
  game.world.track = "speedway";
  const bot = game.addBot()!;
  try {
    let total = 0;
    const from = 60 * 15, ticks = 60 * 60;
    for (let i = 0; i < ticks; i++) {
      game.tick();
      assert(isAlive(bot));
      if (i >= from) total += Math.hypot(bot.car.vx, bot.car.vz);
    }
    const speed = total / (ticks - from);
    assert(speed > TOP_SPEED * 0.9, `${speed} m/s`);
  } finally {
    useTrack("wharf");
  }
});

/** The same luck every time. */
function dice(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

Deno.test("bots stay on the icy speedway by themselves", () => {
  const game = new Game({ minPlayers: 1, pickups: false });
  Object.assign(game.world, { track: "speedway", icy: true });
  const bot = game.addBot()!;
  try {
    for (let i = 0; i < 60 * 60; i++) {
      game.tick();
      assert(isAlive(bot));
    }
  } finally {
    useTrack("wharf");
  }
});

Deno.test("bots use the whole width of the speedway, and get restless", () => {
  let touches = 0, early = 0, spread = 0, count = 0;
  try {
    for (const seed of [1, 2, 3]) {
      const random = dice(seed);
      const game = new Game({ minPlayers: 1, pickups: false, random });
      game.world.track = "speedway";
      const bots = Array.from({ length: 6 }, () => game.addBot()!);
      for (let i = 0; i < 60 * 60; i++) {
        game.tick();
        const places = bots.filter(isAlive).map(({ car }) => ({
          car,
          ...besideTrack(car.x, car.z),
        }));
        if (i > 60 * 8 && places.length > 1) {
          const asides = places.map(({ aside }) => aside);
          spread += Math.max(...asides) - Math.min(...asides);
          count++;
        }
        const close = places.some((a) =>
          places.some((b) =>
            a !== b &&
            Math.hypot(a.car.x - b.car.x, a.car.z - b.car.z) <
              2.1 * CAR_RADIUS
          )
        );
        if (!close) continue;
        // Not at the start, which is a squeeze.
        if (i > 60 * 8 && i < 60 * 20) early++;
        if (i >= 60 * 30 && i < 60 * 42) touches++;
      }
    }
  } finally {
    useTrack("wharf");
  }
  assert(spread / count > HALF_WIDTH / 2, `${spread / count} m`);
  assert(touches > early, `${early} early, ${touches} later`);
});

Deno.test("the quick way to tell where something is on the speedway is right", () => {
  const corner = (x: number, z: number) => ({ x, z, radius: RADIUS });
  const farEnd = (OVAL.length - 2 * Math.PI * RADIUS) / 4 + RADIUS;
  const guide = createGuide([
    ...[corner(-RADIUS, farEnd), corner(RADIUS, farEnd)],
    ...[corner(RADIUS, -farEnd), corner(-RADIUS, -farEnd)],
  ]);
  for (let progress = 1; progress < OVAL.length; progress += 7) {
    for (const aside of [-20, -9, 0, 4, 9, 15]) {
      const { x, z, heading } = guide.at(progress);
      const right = rightOf(heading);
      const at = [x + right.x * aside, z + right.z * aside] as const;
      const [slow, quick] = [guide.beside(...at), besideOval(...at)];
      assertAlmostEquals(quick.progress, slow.progress, 1e-6);
      assertAlmostEquals(quick.aside, slow.aside, 1e-6);
      assertAlmostEquals(quick.sin, Math.sin(heading), 1e-6);
      assertAlmostEquals(quick.cos, Math.cos(heading), 1e-6);
    }
  }
});
