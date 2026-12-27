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
import {
  behindLeader,
  isAlive,
  MAX_BEHIND,
  MAX_HEALTH,
} from "../shared/world.ts";
import {
  centreline,
  gridSlot,
  isOverRoad,
  LAP_LENGTH,
  MAX_PLAYERS,
  progressAt,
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
function duel(weapon: Weapon = "mortar") {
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

Deno.test("a mortar shell throws and damages the car ahead, not the shooter", () => {
  const { game, shooter, target } = duel();
  press(game, shooter, fire);
  game.tick();
  assertEquals(game.world.shells.length, 1);
  until(game, () => target.health < MAX_HEALTH);
  assertEquals(game.world.shells.length, 0);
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
    arm(shooter, "mortar");
    const before = target.health;
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    until(game, () => target.health < before);
  }
  assertEquals(target.health, 0);
  press(game, target, { ...fire, throttle: 1 });
  game.tick();
  assertEquals(game.world.shells.length, 0);
});

Deno.test("holding fire shoots at the reload rate", () => {
  const { game, shooter } = duel("machinegun");
  const { ammo, reload } = WEAPONS.machinegun;
  for (let i = 0; i < reload * 3; i++) {
    press(game, shooter, fire);
    game.tick();
  }
  assertEquals(shooter.ammo, ammo - 3);
});

Deno.test("shells fly over nearby cars and explode where they land", () => {
  const { game, shooter, target } = duel();
  target.car.z = shooter.car.z + 14;
  press(game, shooter, fire);
  game.tick();
  let apex = 0;
  let last = { ...game.world.shells[0] };
  until(game, () => {
    if (game.world.shells.length) last = { ...game.world.shells[0] };
    apex = Math.max(apex, last.y);
    return game.world.shells.length === 0;
  });
  assert(apex > 4);
  assertAlmostEquals(last.z - shooter.car.z, 33, 2);
  assertEquals(target.health, MAX_HEALTH);
});

Deno.test("shells hit walls when low, and clear them when high", () => {
  for (const [before, overWall] of [[8, false], [-10, true]] as const) {
    const { game, shooter, target } = duel();
    game.leave(target);
    shooter.car.z = STRAIGHT_HALF - before;
    press(game, shooter, fire);
    game.tick();
    until(game, () => game.world.shells.length === 0);
    const [boom] = game.snapshots()[0][1].effects;
    const beyond = boom.z - (STRAIGHT_HALF + 25);
    assert(overWall ? beyond > 1 && boom.y < -11 : Math.abs(beyond) < 0.1);
  }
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

Deno.test("rows of pickups past the start line and either side of turns", () => {
  const { pickups } = new Game();
  assertEquals(pickups.length, 16);
  assertEquals(new Set(pickups.map((p) => p.id)).size, 16);
  for (const p of pickups) assert(isOverRoad(p.x, p.z));
  const startRow = pickups.filter((p) =>
    p.x < 0 && p.z > START_LINE_Z && p.z < START_LINE_Z + 10
  );
  assertEquals(startRow.length, 4);
  // Nobody may start the round on top of one.
  for (let id = 0; id < MAX_PLAYERS; id++) {
    const { x, z } = gridSlot(id);
    for (const p of pickups) assert(Math.hypot(p.x - x, p.z - z) > 5);
  }
});

Deno.test("only an unarmed car takes a box, which later comes back", () => {
  const random = () => 0.99; // the last weapon on the list
  const game = new Game({ minPlayers: Infinity, random });
  const p = game.join()!;
  assertEquals(p.weapon, null);
  arm(p, "mortar");
  Object.assign(p.car, { x: game.pickups[0].x, z: game.pickups[0].z });
  game.tick();
  assertEquals([p.weapon, game.pickups.length], ["mortar", 16]);

  p.weapon = null;
  game.tick();
  assertEquals([p.weapon, game.pickups.length], ["mine", 15]);
  run(game, 200);
  assertEquals([p.weapon, game.pickups.length], ["mine", 16]);
});

Deno.test("a mine arms after a moment, then blows up any car", () => {
  const { game, shooter, target } = duel("mine");
  press(game, shooter, fire);
  game.tick();
  const [mine] = game.world.mines;
  assert(mine.z < shooter.car.z - 3);
  Object.assign(target.car, { x: mine.x, z: mine.z });
  run(game, 30);
  assertEquals(target.health, MAX_HEALTH);
  run(game, 20);
  assert(target.health < MAX_HEALTH - 20 && target.car.y > 0);
  assertEquals(game.world.mines.length, 0);
});

Deno.test("mines and oil are cleared for a new round", () => {
  const { game, players: [a, b] } = startedRound();
  game.world.mines.push({ id: 1, x: 0, z: 0, arming: 0 });
  game.world.slicks.push({ id: 2, x: 0, z: 0, ticks: 9999 });
  a.health = b.health = 0;
  until(game, () => game.round.phase === "over");
  until(game, () => game.round.phase === "playing");
  assertEquals([game.world.mines, game.world.slicks], [[], []]);
});

Deno.test("driving through the row gets exactly one weapon, on any line", () => {
  for (let offset = -5; offset <= 5; offset += 0.25) {
    const game = new Game({ minPlayers: Infinity });
    const p = game.join()!;
    Object.assign(p.car, { x: -TURN_RADIUS + offset, vz: 30 });
    run(game, 60);
    assert(p.car.z > START_LINE_Z + 10);
    assert(p.weapon, `missed at ${offset}`);
    assertEquals(game.pickups.length, 15);
  }
});

Deno.test("a car can take another box as soon as its weapon is spent", () => {
  const game = new Game({ minPlayers: Infinity });
  const p = game.join()!;
  const [first, second] = game.pickups;
  Object.assign(p.car, { x: first.x, z: first.z });
  game.tick();
  assert(p.weapon);
  p.weapon = null;
  Object.assign(p.car, { x: second.x, z: second.z });
  game.tick();
  assert(p.weapon);
  assertEquals(game.pickups.length, 14);
});

Deno.test("everyone starts a round unarmed", () => {
  const game = new Game();
  const a = game.join()!;
  arm(a, "mortar");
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
  arm(a, "mortar");
  while (game.world.locked > 1) {
    press(game, a, { ...fire, throttle: 1 });
    game.tick();
    assertEquals([a.car.z, game.world.shells.length], [z, 0]);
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

Deno.test("a car too far behind the leader blows up", () => {
  const { game, players: [a, b, c] } = startedRound(3);
  const start = a.distance;
  // In small steps, as if driven there.
  const drive = (p: Player, from: number, to: number) => {
    for (let d = from; d <= to; d += 5) {
      Object.assign(p.car, centreline(start + d), { vx: 0, vz: 0 });
      game.tick();
    }
  };
  drive(b, 5, 90);
  assert(isAlive(a) && isAlive(c));
  assertAlmostEquals(behindLeader(game.world, a), 90, 3);
  drive(c, 0, 60);
  drive(b, 95, 105);
  assert(!isAlive(a));
  assertEquals(a.health, 0);
  assert(isAlive(b) && isAlive(c));
  assertEquals(game.round.phase, "playing");
});

Deno.test("distance adds up over laps, and cutting across loses ground", () => {
  const { game, shooter: p } = duel();
  Object.assign(p.car, centreline(50));
  p.distance = 50;
  for (let d = 50; d <= 50 + LAP_LENGTH * 2; d += 4) {
    Object.assign(p.car, centreline(d), { vx: 0, vz: 0 });
    game.tick();
  }
  assertAlmostEquals(p.distance, 50 + LAP_LENGTH * 2, 5);
  const before = p.distance;
  // From the first straight over to the second.
  Object.assign(p.car, centreline(50));
  game.tick();
  Object.assign(p.car, { x: TURN_RADIUS });
  game.tick();
  assert(p.distance < before - MAX_BEHIND, `${p.distance - before}`);
});

Deno.test("cars behind get a little more power, the leader none", () => {
  const speedAfter = (behind: number) => {
    const { game, shooter: p, target } = duel();
    target.car.x = TURN_RADIUS;
    target.car.z = 0;
    p.distance = progressAt(p.car.x, p.car.z);
    target.distance = p.distance + behind;
    // Keep the leader's distance fixed, wherever it is.
    target.health = behind > 0 ? MAX_HEALTH : 0;
    for (let i = 0; i < 60; i++) {
      press(game, p, { ...IDLE, throttle: 1 });
      target.distance = p.distance + behind;
      game.tick();
    }
    return p.car.vz;
  };
  const alone = speedAfter(0);
  const far = speedAfter(MAX_BEHIND);
  assert(speedAfter(30) > alone);
  assert(far > alone * 1.05 && far < alone * 1.15, `${far / alone}`);
});

Deno.test("nobody is left behind while driving alone", () => {
  const { game, target } = duel();
  target.distance += 500;
  run(game, 60);
  assert(isAlive(target));
});

Deno.test("the round ends when only bots are left", () => {
  const { game, players: [person] } = startedRound(1, 2);
  run(game, 60);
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
  let shown = 0, firedAt = -1, sawShellAt = -1;
  for (let t = 0; t < 200; t++) {
    if (down.length > DELAY / 2) {
      client.receive(JSON.parse(down.shift()!), 1);
    }
    if (t === 60) firedAt = t;
    const sent = client.tick(t >= 60 && t < 65 ? fire : IDLE);
    if (sent) up.push(JSON.stringify(sent));
    if (sawShellAt < 0 && client.world.shells.length) sawShellAt = t;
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
  assertEquals(sawShellAt, firedAt);
  assertEquals(shown, 1);
  const seen = client.racers.find((r) => r.id === target.id)!;
  assertAlmostEquals(seen.health, target.health, 0.01);
});
