import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Prediction } from "../client/prediction.ts";
import { encode } from "../shared/protocol.ts";
import { IDLE, type Input } from "../shared/sim.ts";
import {
  castRay,
  giveWeapon,
  type Weapon,
  WEAPONS,
} from "../shared/weapons.ts";
import { isAlive, MAX_HEALTH } from "../shared/world.ts";
import {
  isOverRoad,
  START_LINE_Z,
  STRAIGHT_HALF,
  TURN_RADIUS,
} from "../shared/track.ts";
import { Game, type Player } from "./game.ts";

const fire: Input = { ...IDLE, fire: true };

function run(game: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) game.tick();
}

/** Tick until something is true. */
function until(game: Game, done: () => boolean, limit = 1000) {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    game.tick();
  }
  throw new Error("never happened");
}

function press(game: Game, p: Player, input: Input) {
  game.receive(p, { type: "input", seq: p.received + 1, input });
}

function arm(p: Player, weapon: Weapon) {
  giveWeapon(p, weapon);
  p.reload = 0;
}

/** Two cars in a row on the straight, 30 m apart, without rounds. */
function duel(weapon: Weapon = "rocket") {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const shooter = game.join()!;
  const target = game.join()!;
  shooter.car.x = target.car.x = -TURN_RADIUS;
  shooter.car.z = -30;
  target.car.z = 0;
  arm(shooter, weapon);
  return { game, shooter, target };
}

function startedRound(people = 2, bots = 0) {
  const game = new Game({ pickups: false });
  const players = Array.from({ length: people }, () => game.join()!);
  for (let i = 0; i < bots; i++) players.push(game.addBot()!);
  game.tick();
  assertEquals(game.round.phase, "playing");
  until(game, () => game.world.locked === 0);
  return { game, players };
}

Deno.test("a rocket launches and damages the car ahead, not the shooter", () => {
  const { game, shooter, target } = duel();
  press(game, shooter, fire);
  game.tick();
  assertEquals(game.world.rockets.length, 1);
  until(game, () => target.health < MAX_HEALTH);
  assertEquals(game.world.rockets.length, 0);
  assert(target.car.vy > 5 && target.car.vz > 5, "thrown up and away");
  assertEquals(shooter.health, MAX_HEALTH);
  const booms = () =>
    game.snapshots()[0][1].effects.filter((e) => e.kind === "boom");
  assertEquals(booms().length, 1);
  assertEquals(booms().length, 0);
});

Deno.test("three direct hits wreck a car, which then can't drive or shoot", () => {
  const { game, shooter, target } = duel();
  for (let hit = 1; hit <= 3; hit++) {
    assert(target.health > 0, `dead after ${hit - 1} hits`);
    Object.assign(target.car, { x: -TURN_RADIUS, z: 0, y: 0, vx: 0, vz: 0 });
    Object.assign(target.car, { vy: 0, heading: 0, yawRate: 0 });
    shooter.reload = 0;
    const before = target.health;
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    until(game, () => target.health < before);
  }
  assertEquals(target.health, 0);
  press(game, target, { ...fire, throttle: 1 });
  game.tick();
  assertEquals(game.world.rockets.length, 0);
});

Deno.test("holding fire shoots at the reload rate", () => {
  const { game, shooter } = duel();
  const { ammo, reload } = WEAPONS.rocket;
  for (let i = 0; i < reload * 3; i++) {
    press(game, shooter, fire);
    game.tick();
  }
  assertEquals(shooter.ammo, ammo - 3);
});

Deno.test("rockets explode on the hairpin wall", () => {
  const { game, shooter, target } = duel();
  game.leave(target);
  shooter.car.z = STRAIGHT_HALF - 10;
  press(game, shooter, fire);
  game.tick();
  assert(until(game, () => game.world.rockets.length === 0) < 60);
});

Deno.test("a weapon is gone when its ammo runs out", () => {
  const { game, shooter } = duel("shotgun");
  for (let i = 0; i < WEAPONS.shotgun.reload * 5; i++) {
    press(game, shooter, fire);
    game.tick();
  }
  assertEquals([shooter.weapon, shooter.ammo], [null, 0]);
  assertEquals(shooter.shots, WEAPONS.shotgun.ammo);
});

Deno.test("the machinegun hits what the laser points at, not beyond walls", () => {
  const { game, shooter, target } = duel("machinegun");
  press(game, shooter, fire);
  run(game, 60);
  assert(target.health < MAX_HEALTH - 10);
  // Round the inner corner of the yard, with a wall in between.
  Object.assign(target.car, { x: 0, z: STRAIGHT_HALF + 5, vx: 0, vz: 0 });
  Object.assign(shooter.car, { x: 0, z: STRAIGHT_HALF - 5, y: 0 });
  assertEquals(castRay(game.world, shooter).target, null);
});

Deno.test("the flamethrower burns behind the car only", () => {
  const { game, shooter, target } = duel("flamethrower");
  target.car.z = shooter.car.z + 5;
  press(game, shooter, fire);
  run(game, 20);
  assertEquals(target.health, MAX_HEALTH);
  target.car.z = shooter.car.z - 5;
  run(game, 9);
  assert(target.health < MAX_HEALTH - 5);
});

Deno.test("driving over oil spins a car, but only if it's moving", () => {
  const { game, shooter, target } = duel("oil");
  shooter.car.z = 30;
  press(game, shooter, fire);
  game.tick();
  press(game, shooter, IDLE);
  assertEquals(game.world.slicks.length, 1);
  target.car.vz = 35;
  until(game, () => target.oiled > 0);
  run(game, 50);
  assert(Math.abs(target.car.heading) > 2, `${target.car.heading}`);
  assertEquals(shooter.car.heading, 0);
});

Deno.test("a flashbang blinds everyone, including whoever fired it", () => {
  const { game, shooter, target } = duel("flashbang");
  press(game, shooter, fire);
  game.tick();
  assert(shooter.blind > 100 && target.blind > 100);
  press(game, shooter, IDLE);
  run(game, 200);
  assertEquals([shooter.blind, target.blind], [0, 0]);
});

Deno.test("the shotgun hits on all four sides, but not far away", () => {
  for (
    const [dx, dz, hits] of [
      [0, 4, true],
      [0, -4, true],
      [4, 0, true],
      [-4, 0, true],
      [0, 10, false],
    ] as const
  ) {
    const { game, shooter, target } = duel("shotgun");
    target.car.x = shooter.car.x + dx;
    target.car.z = shooter.car.z + dz;
    press(game, shooter, fire);
    game.tick();
    assertEquals(target.health < MAX_HEALTH, hits, `at ${dx}, ${dz}`);
    if (hits) assert(target.car.vx * dx + target.car.vz * dz > 0);
  }
});

Deno.test("four spread-out pickups, one just past the start line", () => {
  for (let i = 0; i < 100; i++) {
    const { pickups } = new Game();
    assertEquals(pickups.length, 4);
    assertAlmostEquals(pickups[0].x, -TURN_RADIUS);
    assert(pickups[0].z > START_LINE_Z && pickups[0].z < START_LINE_Z + 10);
    for (const p of pickups) assert(isOverRoad(p.x, p.z));
  }
});

Deno.test("pickups replace the weapon, disappear, and come back", () => {
  let next: number | null = null;
  const random = () => next ?? Math.random();
  const game = new Game({ minPlayers: Infinity, random });
  const p = game.join()!;
  assertEquals(p.weapon, null);
  arm(p, "rocket");
  Object.assign(p.car, { x: game.pickups[0].x, z: game.pickups[0].z });
  next = 0.99; // the last weapon on the list
  game.tick();
  next = null;
  assertEquals(p.weapon, "shotgun");
  assertEquals(game.pickups.length, 3);
  p.car.z += 20;
  run(game, 200);
  assertEquals(game.pickups.length, 4);
  assertEquals(p.weapon, "shotgun");
});

Deno.test("everyone starts a round unarmed", () => {
  const game = new Game();
  const a = game.join()!;
  arm(a, "rocket");
  game.join();
  game.tick();
  assertEquals([a.weapon, a.ammo], [null, 0]);
});

Deno.test("one person alone can drive freely", () => {
  const game = new Game({ pickups: false });
  const p = game.join()!;
  run(game, 10);
  assertEquals([game.round.phase, game.world.locked], ["waiting", 0]);
  p.health = 0;
  run(game, 120);
  assertEquals(p.health, MAX_HEALTH);
});

Deno.test("nobody moves or shoots during the countdown", () => {
  const game = new Game({ pickups: false });
  const a = game.join()!;
  game.join();
  const z = a.car.z;
  game.tick();
  arm(a, "rocket");
  while (game.world.locked > 1) {
    press(game, a, { ...fire, throttle: 1 });
    game.tick();
    assertEquals([a.car.z, game.world.rockets.length], [z, 0]);
  }
  press(game, a, { ...fire, throttle: 1 });
  game.tick();
  assert(a.car.z > z);
});

Deno.test("falling off loses the round, then a new one starts", () => {
  const { game, players: [a, b] } = startedRound();
  a.car.x = -30;
  until(game, () => game.round.phase === "over");
  assertEquals(game.round.winner, b.id);
  assertEquals([a.wins, b.wins], [0, 1]);
  until(game, () => game.round.phase === "playing");
  game.tick();
  assert(game.world.locked > 0);
  assert(isAlive(a) && isAlive(b));
  assertEquals(b.wins, 1);
});

Deno.test("two cars going out together is a draw", () => {
  const { game, players: [a, b] } = startedRound();
  a.health = b.health = 0;
  game.tick();
  assertEquals(game.round, { phase: "over", winner: null });
});

Deno.test("the round ends when only bots are left", () => {
  const { game, players: [person] } = startedRound(1, 2);
  run(game, 300);
  assertEquals(game.round.phase, "playing");
  person.health = 0;
  game.tick();
  assertEquals(game.round, { phase: "over", winner: null });
});

Deno.test("leaving hands over the win, and latecomers wait their turn", () => {
  const { game, players: [a, b] } = startedRound();
  const late = game.join()!;
  assert(!isAlive(late));
  run(game, 60);
  assertEquals(game.round.phase, "playing");
  game.leave(a);
  game.tick();
  assertEquals(game.round.winner, b.id);
  until(game, () => game.round.phase === "playing");
  assert(isAlive(late));
});

Deno.test("clients show their own shots at once and each explosion once", () => {
  const { game, shooter, target } = duel();
  const client = new Prediction(shooter.id);
  const up: string[] = [], down: string[] = [];
  const DELAY = 8;
  let shown = 0, firedAt = -1, sawRocketAt = -1;
  for (let t = 0; t < 200; t++) {
    if (down.length > DELAY / 2) {
      client.receive(JSON.parse(down.shift()!), 1);
    }
    if (t === 60) firedAt = t;
    const sent = client.tick(t >= 60 && t < 65 ? fire : IDLE);
    if (sent) up.push(JSON.stringify(sent));
    if (sawRocketAt < 0 && client.world.rockets.length) sawRocketAt = t;
    shown += client.takeEffects().length;
    if (up.length > DELAY) {
      game.receive(shooter, { type: "input", ...JSON.parse(up.shift()!) });
    }
    game.tick();
    if (t % 2 === 0) {
      const [, snapshot] = game.snapshots().find(([p]) => p === shooter)!;
      down.push(encode(snapshot));
    }
  }
  assertEquals(sawRocketAt, firedAt);
  assertEquals(shown, 1);
  const seen = client.racers.find((r) => r.id === target.id)!;
  assertAlmostEquals(seen.health, target.health, 0.01);
});
