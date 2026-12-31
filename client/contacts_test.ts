import { assert, assertEquals } from "@std/assert";
import {
  BUMPER_RADIUS,
  CAR_RADIUS,
  IDLE,
  spawnCar,
  stepCar,
} from "../shared/sim.ts";
import {
  ALL_WALLS,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  YARD_DEPTH,
} from "../shared/track.ts";
import { contactsOf } from "./contacts.ts";

const car = (id: number, change = {}) => ({ id, ...spawnCar(), ...change });
const kinds = (cars: ReturnType<typeof car>[], walls = ALL_WALLS) => [
  ...new Set(contactsOf(cars, walls).map(({ key }) => key.split(" ")[1])),
];

Deno.test("cars driving normally don't touch anything", () => {
  const c = car(0);
  for (let i = 0; i < 300; i++) {
    stepCar(c, { ...IDLE, throttle: 1 });
    assertEquals(kinds([c]), [], `tick ${i}`);
  }
});

Deno.test("cars side by side only rub when they're close", () => {
  const x = -TURN_RADIUS;
  const b = (gap: number) => car(1, { x: x + 2 * BUMPER_RADIUS + gap, z: 0 });
  const a = car(0, { x, z: 0, vz: 30 });
  const [contact] = contactsOf([a, b(0)], ALL_WALLS);
  assertEquals(contact.key, "0 car 1");
  assertEquals(contact.speed, 30);
  assert(contact.x > x && contact.x < b(0).x);
  assertEquals(kinds([a, b(0.5)]), []);
});

Deno.test("cars rub against walls that are standing", () => {
  // The wall across the end of the yard.
  const c = car(0, {
    x: 0,
    z: STRAIGHT_HALF + YARD_DEPTH - CAR_RADIUS,
    vx: 10,
  });
  assertEquals(kinds([c]), ["wall"]);
  assertEquals(kinds([c], 0), []);
});

Deno.test("cars scrape the ground on their roof, but not in the air", () => {
  const c = car(0, { x: -TURN_RADIUS, z: 0, y: 0.3, roll: Math.PI, vz: 20 });
  let scraping = 0;
  for (let i = 0; i < 60; i++) {
    stepCar(c, IDLE);
    if (kinds([c]).includes("ground")) scraping++;
  }
  assert(scraping > 40, `${scraping} ticks`);
  assertEquals(kinds([car(0, { ...c, y: 5 })]), []);
  assert(Math.abs(c.x) < TURN_RADIUS + TRACK_HALF_WIDTH);
});
