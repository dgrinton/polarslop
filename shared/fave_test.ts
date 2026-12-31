import { assert, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import {
  CROUCH_TICKS,
  FAVE_HEIGHT,
  JUMP_RANGE,
  LEG_REACH,
  REST_TICKS,
  RUN_SPEED,
  spawnFave,
} from "./fave.ts";
import {
  CAR_HEIGHT,
  CAR_RADIUS,
  DT,
  IDLE,
  type Input,
  TOP_SPEED,
} from "./sim.ts";
import { centreline, STARTS, TURN_RADIUS } from "./track.ts";
import { MAX_HEALTH, stepWorld, type World } from "./world.ts";

/** A game without rounds, with Fave put about on the first straight. */
function withFave(x: number, z: number) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  Object.assign(p.car, { x: -TURN_RADIUS, z: 100 });
  const fave = spawnFave(STARTS[0]);
  Object.assign(fave, { x, z });
  game.world.fave = fave;
  return { game, p, fave };
}

function run(game: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) game.tick();
}

Deno.test("Fave is about three cars tall", () => {
  assertEquals(FAVE_HEIGHT, 3 * CAR_HEIGHT);
});

Deno.test("Fave runs after the leader", () => {
  const { game, p, fave } = withFave(-TURN_RADIUS, 0);
  const before = Math.hypot(p.car.x - fave.x, p.car.z - fave.z);
  run(game, 60);
  const after = Math.hypot(p.car.x - fave.x, p.car.z - fave.z);
  assert(after < before - RUN_SPEED * 0.5, `${before} to ${after}`);
  assert(Math.hypot(fave.vx, fave.vz) <= RUN_SPEED * 2);
  assert(fave.walked > 0);
  // It faces the way it's going.
  assert(Math.abs(fave.heading) < 0.1, `${fave.heading}`);
});

Deno.test("Fave jumps on the leader, which hurts and throws them", () => {
  const { game, p, fave } = withFave(-TURN_RADIUS, 100 - JUMP_RANGE + 1);
  game.tick();
  assertEquals(fave.crouch, CROUCH_TICKS);
  run(game, CROUCH_TICKS);
  assert(fave.isJumping && fave.vy > 0);
  let top = 0;
  for (let i = 0; i < 600 && fave.isJumping; i++) {
    game.tick();
    top = Math.max(top, fave.y);
  }
  assert(!fave.isJumping, "came down");
  assert(top > FAVE_HEIGHT, `${top}`);
  assertEquals(fave.y, 0);
  assert(Math.hypot(fave.x - p.car.x, fave.z - p.car.z) < 2, "on the car");
  assert(p.health < MAX_HEALTH);
  assert(p.car.vy > 5 || Math.hypot(p.car.vx, p.car.vz) > 5, "thrown");
  assertEquals(fave.rest, REST_TICKS);
  // It bellows as it jumps, and thuds as it lands.
  const { effects } = game.snapshots()[0][1];
  assertEquals(effects.map((e) => e.kind), ["roar", "stomp"]);
  assert(effects.every((e) => e.id < 0));
  assert(effects[0].id !== effects[1].id);
});

const gas: Input = { ...IDLE, throttle: 1 };

Deno.test("Fave lands on a leader who's driving flat out, or braking", () => {
  for (const throttle of [1, -1]) {
    const { game, p, fave } = withFave(-TURN_RADIUS, -JUMP_RANGE + 1);
    Object.assign(p.car, { z: 0, vz: TOP_SPEED });
    for (let i = 0; i < 300 && fave.stomps === 0; i++) {
      game.receive(p, {
        type: "input",
        seq: p.received + 1,
        input: { ...gas, throttle },
      });
      game.tick();
    }
    assert(!fave.isJumping && fave.rest > 0, "landed");
    const missed = Math.hypot(fave.x - p.car.x, fave.z - p.car.z);
    assert(missed < 3, `missed by ${missed} m with throttle ${throttle}`);
    assert(p.health < MAX_HEALTH, `unhurt with throttle ${throttle}`);
    assertEquals(fave.target, null);
  }
});

Deno.test("cars bounce off Fave's legs", () => {
  const { game, p, fave } = withFave(-TURN_RADIUS, 100 - JUMP_RANGE + 1);
  // Standing still, about to jump.
  fave.rest = 1000;
  Object.assign(p.car, { z: fave.z - 6, vz: 20 });
  run(game, 30);
  assert(p.car.vz < 0, `${p.car.vz}`);
  assert(fave.z - p.car.z >= CAR_RADIUS + LEG_REACH - 1e-6);
});

Deno.test("Fave waits for the countdown, and survives being sent as JSON", () => {
  const { game, fave } = withFave(-TURN_RADIUS, 0);
  game.world.locked = 10;
  const was = { ...fave };
  run(game, 5);
  assertEquals({ x: fave.x, z: fave.z }, { x: was.x, z: was.z });
  game.world.locked = 0;
  const copy: World = JSON.parse(JSON.stringify(game.world));
  // Without the server, which would change where it runs to.
  for (let i = 0; i < 30; i++) {
    stepWorld(game.world);
    stepWorld(copy);
  }
  assertEquals(copy.fave, game.world.fave);
  assert(Math.hypot(fave.vx, fave.vz) > 1);
});

Deno.test("Fave starts each round behind the grid, if it's wanted", () => {
  const without = new Game({ pickups: false });
  without.join();
  without.join();
  without.tick();
  assertEquals([without.round.phase, without.world.fave], ["playing", null]);

  const game = new Game({ pickups: false, fave: true });
  game.join();
  game.join();
  assertEquals(game.world.fave, null);
  game.tick();
  assertEquals(game.round.phase, "playing");
  const { fave } = game.world;
  assert(fave);
  const start = centreline(game.start);
  const behind = Math.hypot(fave.x - start.x, fave.z - start.z);
  assert(behind > 30 && behind < 50, `${behind}`);
  for (const p of game.players) {
    assert(Math.hypot(fave.x - p.car.x, fave.z - p.car.z) > 5);
  }
  // Nobody can drive during the countdown, and Fave doesn't run either.
  run(game, Math.round(0.5 / DT));
  assertEquals([fave.x, fave.z], [game.world.fave!.x, game.world.fave!.z]);
});
