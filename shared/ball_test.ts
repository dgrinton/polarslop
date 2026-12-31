import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { BALL_RADIUS, MAX_BALLS } from "./ball.ts";
import { CAR_HEIGHT, IDLE, spawnCar } from "./sim.ts";
import {
  ALL_WALLS,
  RAMP_HEIGHT,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "./track.ts";
import { giveWeapon } from "./weapons.ts";
import { MAX_HEALTH, stepWorld } from "./world.ts";

function put(p: Player, z: number, vz = 0) {
  Object.assign(p.car, spawnCar(), { x: -TURN_RADIUS, y: 0, z, vz });
  p.car.heading = 0;
}

/** Drop one from a car that goes this fast. */
function dropped(speed: number, z = 0) {
  const game = new Game({ minPlayers: Infinity, pickups: false, debug: true });
  const p = game.join()!;
  put(p, z, speed);
  giveWeapon(p, "ball");
  p.reload = 0;
  p.input = { ...IDLE, fire: true };
  stepWorld(game.world);
  p.input = { ...IDLE };
  const [ball] = game.world.balls;
  return { game, p, ball };
}

Deno.test("an iron ball rolls along behind, as fast as the car", () => {
  const { game, p, ball } = dropped(20);
  assertEquals(p.weapon, null);
  assertAlmostEquals(ball.vz, p.car.vz, 0.1);
  assert(ball.z < p.car.z - BALL_RADIUS);
  const from = ball.z;
  p.car.z = -STRAIGHT_HALF + 10;
  p.car.vz = 0;
  for (let i = 0; i < 120; i++) stepWorld(game.world);
  assertAlmostEquals(ball.z - from, 40, 1);
  assertAlmostEquals(ball.y, 0, 0.01);
  assertEquals(p.health, MAX_HEALTH);
});

Deno.test("it takes on the speed of a car, but not how that spins", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  put(p, 0, 20);
  Object.assign(p.car, { heading: 1.2, yawRate: 6, vx: 2 });
  giveWeapon(p, "ball");
  p.reload = 0;
  p.input = { ...IDLE, fire: true };
  stepWorld(game.world);
  const [ball] = game.world.balls;
  const { vx, vz } = ball;
  assertAlmostEquals(vx, p.car.vx, 0.1);
  assertAlmostEquals(vz, p.car.vz, 0.1);
  p.car.z = -STRAIGHT_HALF + 10;
  for (let i = 0; i < 20; i++) stepWorld(game.world);
  // Straight on, and just as fast.
  assertAlmostEquals(ball.vx, vx, 1e-9);
  assertAlmostEquals(ball.vz, vz, 1e-9);
});

Deno.test("it knocks a car away without damage, and hardly slows down", () => {
  const { game, p, ball } = dropped(25);
  const other = game.join()!;
  put(p, -STRAIGHT_HALF + 10);
  put(other, ball.z + 15);
  for (let i = 0; i < 60; i++) stepWorld(game.world);
  assert(other.car.vz > 20, `${other.car.vz}`);
  assert(ball.vz > 15 && ball.vz < 25);
  assert(other.car.z > ball.z);
  assertEquals(other.health, MAX_HEALTH);
});

Deno.test("it blocks a car that drives into it, but not one flying over", () => {
  const { game, p, ball } = dropped(0);
  put(p, ball.z - 12, 20);
  for (let i = 0; i < 60; i++) stepWorld(game.world);
  assert(p.car.z < ball.z && p.car.vz < 20 && ball.vz > 0);
  put(p, ball.z);
  p.car.y = 2 * BALL_RADIUS + CAR_HEIGHT;
  const { vz } = ball;
  stepWorld(game.world);
  assertAlmostEquals(ball.vz, vz, 1e-9);
});

Deno.test("it falls off the edge into the sea, and is gone", () => {
  const { game, ball } = dropped(0);
  ball.vx = 10;
  for (let i = 0; i < 60 * 5; i++) stepWorld(game.world);
  assertEquals(game.world.balls, []);
  assert(ball.x > -TURN_RADIUS + TRACK_HALF_WIDTH + BALL_RADIUS);
});

Deno.test("it rolls up a ramp and flies off, and bounces off walls", () => {
  const { game, p, ball } = dropped(0);
  put(p, -STRAIGHT_HALF + 10);
  Object.assign(ball, { x: -TURN_RADIUS - TRACK_HALF_WIDTH - 3, z: 0, vz: 30 });
  let highest = 0;
  for (let i = 0; i < 120; i++) {
    stepWorld(game.world);
    highest = Math.max(highest, ball.y);
  }
  assert(highest > RAMP_HEIGHT);

  const wall = dropped(0);
  put(wall.p, 0);
  wall.game.world.walls = ALL_WALLS;
  Object.assign(wall.ball, { x: -TURN_RADIUS, z: STRAIGHT_HALF, vz: 30 });
  for (let i = 0; i < 300; i++) stepWorld(wall.game.world);
  assertEquals(wall.game.world.balls, [wall.ball]);
  assert(wall.ball.vz <= 0);
});

Deno.test("balls bounce off each other, and the oldest one makes room", () => {
  const { game, p, ball } = dropped(0);
  game.world.balls.push({ ...ball, id: -1, z: ball.z - 6, vz: 10 });
  put(p, -STRAIGHT_HALF + 10);
  for (let i = 0; i < 60; i++) stepWorld(game.world);
  const [first, second] = game.world.balls;
  assert(first.vz > second.vz && first.vz > 5);
  assert(first.z - second.z >= 2 * BALL_RADIUS - 1e-6);
  for (let i = 0; i < MAX_BALLS; i++) {
    put(p, i * 5 - 60);
    giveWeapon(p, "ball");
    p.reload = 0;
    p.input = { ...IDLE, fire: true };
    stepWorld(game.world);
  }
  assertEquals(game.world.balls.length, MAX_BALLS);
  assert(!game.world.balls.includes(first));
});

Deno.test("balls stay the same on server and clients", () => {
  const { game, ball } = dropped(20);
  ball.vx = 3;
  const copy = JSON.parse(JSON.stringify(game.world));
  for (let i = 0; i < 200; i++) {
    stepWorld(game.world);
    stepWorld(copy);
  }
  assertEquals(copy.balls, game.world.balls);
});
