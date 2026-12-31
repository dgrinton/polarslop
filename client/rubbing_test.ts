import { assert, assertEquals } from "@std/assert";
import {
  BUMPER_RADIUS,
  type Car,
  CAR_RADIUS,
  collide,
  IDLE,
  type Input,
  spawnCar,
  stepCar,
} from "../shared/sim.ts";
import {
  ALL_WALLS,
  STRAIGHT_HALF,
  TURN_RADIUS,
  YARD_DEPTH,
} from "../shared/track.ts";
import { type Crash, Rubs, skidOf } from "./rubbing.ts";

const DT = 1 / 60;
const car = (change: Partial<Car>): Car => ({
  ...spawnCar(),
  x: -TURN_RADIUS,
  z: 0,
  ...change,
});

/** Let cars go for a while. Returns every crash, and the loudest grinding. */
function listen(cars: Car[], ticks: number, input: Partial<Input> = {}) {
  const rubs = new Rubs();
  const crashes: Crash[] = [];
  let loudest = 0;
  for (let i = 0; i < ticks; i++) {
    for (const c of cars) stepCar(c, { ...IDLE, ...input });
    if (cars.length === 2) collide(cars[0], cars[1]);
    const heard = rubs.update(
      cars.map((car, id) => ({ id, car })),
      ALL_WALLS,
      DT,
    );
    crashes.push(...heard.crashes);
    loudest = Math.max(loudest, ...heard.grinds.map((g) => g.strength));
  }
  return { crashes, loudest };
}

Deno.test("driving, steering and braking don't sound like crashing", () => {
  for (const throttle of [1, -1]) {
    const { crashes, loudest } = listen([car({ vz: 30 })], 60, {
      throttle,
      steer: 0.3,
      handbrake: throttle < 0,
    });
    assertEquals(crashes, []);
    assertEquals(loudest, 0);
  }
});

Deno.test("hitting a wall is one crash, and louder when faster", () => {
  // The wall across the end of the yard.
  const hit = (vz: number) => {
    const z = STRAIGHT_HALF + YARD_DEPTH - CAR_RADIUS - 3;
    const { crashes } = listen([car({ x: 0, z, vz })], 60);
    assertEquals(crashes.map((c) => c.kind), ["wall"]);
    return crashes[0].force;
  };
  const [slow, fast] = [hit(6), hit(20)];
  assert(slow > 0 && slow < fast && fast <= 1, `${slow}, ${fast}`);
});

Deno.test("two cars that collide are heard once", () => {
  const x = -TURN_RADIUS;
  const { crashes } = listen([
    car({ x, vx: 8 }),
    car({ x: x + 2 * BUMPER_RADIUS + 0.5, vx: -4 }),
  ], 20);
  assertEquals(crashes.map((c) => c.kind), ["car"]);
});

Deno.test("sliding along on the roof grinds, until the car stops", () => {
  const c = car({ y: 0.3, roll: Math.PI, vz: 20 });
  assert(listen([c], 40).loudest > 0.2);
  Object.assign(c, { vx: 0, vz: 0 });
  assertEquals(listen([c], 40).loudest, 0);
});

Deno.test("only wheels on the ice that slide sideways skid", () => {
  assertEquals(skidOf(car({ vz: 40 })), 0);
  const [some, more] = [6, 12].map((vx) => skidOf(car({ vx, vz: 20 })));
  assert(some > 0 && some < more);
  // Facing along the way it's going, whichever that is.
  assertEquals(skidOf(car({ vx: 20, heading: Math.PI / 2 })), 0);
  assertEquals(skidOf(car({ vx: 12, y: 5 })), 0);
  assertEquals(skidOf(car({ vx: 12, roll: Math.PI })), 0);
});
