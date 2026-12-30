import { assert, assertEquals } from "@std/assert";
import { type Car, IDLE, isOut, spawnCar, stepCar } from "./sim.ts";
import {
  ALL_WALLS,
  isOverRoad,
  STRAIGHT_HALF,
  wallAlong,
  WALLS,
} from "./track.ts";
import {
  BARRIERS,
  BOATS,
  CARGO,
  CRANES,
  groundAt,
  ICEBERGS,
  JETTIES,
  JETTY_FLOORS,
  QUAY,
  SHIP,
  WALL_SOLIDS,
} from "./wharf.ts";

const at = (car: Partial<Car>) => ({
  ...spawnCar(),
  vx: 0,
  vz: 0,
  ...car,
});
const run = (car: Car, ticks: number, walls = ALL_WALLS) => {
  for (let i = 0; i < ticks && !isOut(car); i++) {
    stepCar(car, IDLE, false, 1, walls);
  }
  return car;
};

Deno.test("the harbour keeps clear of the road", () => {
  const solids = [
    ...BARRIERS,
    ...CARGO,
    ...CRANES,
    ...JETTY_FLOORS,
    ...WALL_SOLIDS,
    QUAY,
    SHIP,
  ];
  for (const { x1, z1, x2, z2 } of solids) {
    for (let i = 1; i < 10; i++) {
      for (let j = 1; j < 10; j++) {
        const x = x1 + (x2 - x1) * i / 10;
        const z = z1 + (z2 - z1) * j / 10;
        assert(!isOverRoad(x, z), `road at ${x}, ${z}`);
      }
    }
  }
});

Deno.test("cars slide off boats and icebergs, into the sea", () => {
  const places = [
    ...ICEBERGS.map(({ x, z, radius, top }) => ({ x, z, size: radius, top })),
    ...BOATS.map(({ x, z, width, deck }) => ({ x, z, size: width, top: deck })),
  ];
  for (const { x, z, size, top } of places) {
    for (const aside of [0, 0.3, -0.5]) {
      const y = Math.max(-1.2, top + 1);
      const car = at({ x: x + aside * size, z, y, heading: 1 });
      assert(isOut(run(car, 300)), `still at ${car.x}, ${car.y}, ${car.z}`);
    }
  }
});

Deno.test("barriers stop cars, but one thrown over them lands on the jetty", () => {
  const [{ side, z }] = JETTIES;
  const [barrier] = BARRIERS;
  const beside = (barrier.x1 + barrier.x2) / 2 - side * 4;
  const slow = run(at({ x: beside, z, vx: side * 15 }), 60);
  assert(slow.x * side < barrier.x2 * side && !isOut(slow));
  // Not for long, or it may bounce off a container, and fall off the jetty.
  const thrown = run(at({ x: beside, z, vx: side * 14, vy: 8 }), 45);
  assert(thrown.x * side > barrier.x1 * side + 1, `at ${thrown.x}`);
  assert(thrown.y > -0.5, `at ${thrown.y}`);
});

Deno.test("there's only something to land on where a wall is standing", () => {
  const { x1, x2, z1, z2, top } = WALL_SOLIDS[4];
  const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
  assert(z > STRAIGHT_HALF && WALLS.length === WALL_SOLIDS.length);
  assertEquals(groundAt(x, z, ALL_WALLS)?.y, top);
  assertEquals(groundAt(x, z, 0), null);
  assert(!isOut(run(at({ x, z, y: top + 1 }), 120)));
  assert(isOut(run(at({ x, z, y: top + 1 }), 120, 0)));
});

Deno.test("every side of a wall stops cars and shots, not just the front", () => {
  const start = 4;
  WALL_SOLIDS.forEach(({ x1, z1, x2, z2 }, i) => {
    const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const away = (dx !== 0 ? x2 - x1 : z2 - z1) / 2 + start;
      const from = { x: x - dx * away, z: z - dz * away };
      // On its own, as only the front can be reached with others beside it.
      const only = 1 << i;
      const shot = wallAlong(only, from.x, from.z, dx * away, dz * away);
      assert(Math.abs(shot * away - start) < 0.01, `wall ${i} let a shot in`);
      const car = at({ ...from, vx: dx * 25, vz: dz * 25 });
      for (let t = 0; t < 40; t++) {
        stepCar(car, IDLE, false, 1, only);
        const isInside = car.x > x1 && car.x < x2 && car.z > z1 && car.z < z2;
        assert(!isInside, `wall ${i} let a car in`);
      }
    }
  });
});
