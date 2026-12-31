import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotEquals,
} from "@std/assert";
import { Game } from "../server/game.ts";
import {
  LANDING,
  LANE_HALF_LENGTH,
  nearestRoad,
  SEA_LEVEL,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "./track.ts";
import { followed, MAX_OFF_TRACK, viewOf } from "./view.ts";

const EDGE = TURN_RADIUS + TRACK_HALF_WIDTH;

/** Two cars on the first straight, the second in the lead. */
function pair() {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const [a, b] = [game.join()!, game.join()!];
  Object.assign(a.car, { x: -TURN_RADIUS, z: 0 });
  Object.assign(b.car, { x: -TURN_RADIUS, z: 10 });
  [a.distance, b.distance] = [200, 210];
  return { world: game.world, a, b };
}

Deno.test("the camera ignores a car far off the track, even in the air", () => {
  const { world, a, b } = pair();
  // Beside the road without a side lane there, however high.
  const place = { x: -EDGE - MAX_OFF_TRACK + 1, y: 8, z: -150 };
  Object.assign(b.car, place);
  assertEquals(followed(world), [a, b]);
  b.car.x -= 2;
  assertEquals(followed(world), [a]);
  const view = viewOf(world);
  b.car.x -= 30;
  assertEquals(viewOf(world), view, "it doesn't move along with them");
  b.car.x = -TURN_RADIUS;
  assertEquals(followed(world), [a, b], "back over the road");
  assertNotEquals(viewOf(world), view);
});

Deno.test("the camera still follows cars that jump from a side lane", () => {
  const { x1, x2, z1 } = LANDING;
  for (let z = LANE_HALF_LENGTH; z <= z1; z++) {
    for (const x of [x1, x2]) {
      assert(nearestRoad(x, z).distance < MAX_OFF_TRACK, `${x}, ${z}`);
    }
  }
});

Deno.test("the camera follows cars off the track if they all are", () => {
  const { world, a, b } = pair();
  b.car.x = -EDGE - MAX_OFF_TRACK - 20;
  assertEquals(followed(world), [a]);
  a.car.x = b.car.x + 5;
  assertEquals(followed(world), [a, b]);
  // It keeps up with them.
  const before = viewOf(world)!;
  for (const { car } of [a, b]) car.x -= 50;
  assertAlmostEquals(viewOf(world)!.x, before.x - 50, 1e-6);
  // Until they're in the sea.
  b.car.y = SEA_LEVEL - 1;
  assertEquals(followed(world), [a]);
  a.car.y = SEA_LEVEL - 1;
  assertEquals(viewOf(world), null);
});
