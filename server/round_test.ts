import { lineAt } from "./line.ts";
import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotEquals,
} from "@std/assert";
import { AIM_FROM, GOOD_START_CHANCE } from "./bot.ts";
import { Prediction } from "../client/prediction.ts";
import { encode } from "../shared/protocol.ts";
import { pointsFor } from "../shared/scoring.ts";
import {
  COOLDOWN,
  FIRST_COOLDOWN,
  LAUNCH_DELAY,
  LOCK_LEEWAY,
  LOCK_RADIUS,
  LOCK_TICKS,
  missileSpeed,
} from "../shared/missiles.ts";
import {
  BUMPER_RADIUS,
  collide,
  DT,
  IDLE,
  type Input,
  isFlipped,
  isOut,
  spawnCar,
  TOP_SPEED,
} from "../shared/sim.ts";
import {
  aimGun,
  BLIND_TICKS,
  castRay,
  CHARGE_TICKS,
  FLAME_THRUST,
  giveWeapon,
  GUN_RANGE,
  LASER_RADIUS,
  LASER_RANGE,
  LASER_WAVE,
  laserEnd,
  laserHits,
  MORTAR_MAX_RANGE,
  MORTAR_MIN_RANGE,
  mortarDistance,
  SLICK_FRESH_TICKS,
  SLICK_RADIUS,
  type Weapon,
  WEAPON_NAMES,
  WEAPONS,
} from "../shared/weapons.ts";
import {
  BOOST_THRUST,
  BOOST_TICKS,
  BOOST_WINDOW_TICKS,
  CATCH_UP_BOOST,
  COUNTDOWN_TICKS,
  fromLeader,
  isAlive,
  MAX_BEHIND,
  MAX_HEALTH,
  MAX_IN_VIEW,
  MIN_HEALTH,
  RULE_LIMITS,
  USUAL_RULES,
} from "../shared/world.ts";
import { CLEARANCE, viewOf } from "../shared/view.ts";
import {
  ALL_WALLS,
  centreline,
  END_WALLS,
  gridSlot,
  headingAt,
  isOverRoad,
  isStanding,
  LANDING,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  LAP_LENGTH,
  MAX_PLAYERS,
  nearestStart,
  placeAt,
  progressAt,
  SEA_LEVEL,
  STARTS,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TRACK_NAMES,
  type TrackName,
  TURN_RADIUS,
  useTrack,
  WALLS,
  YARD_DEPTH,
} from "../shared/track.ts";
import { DRAW_TICKS, Game, type Player, STALEMATE_TICKS } from "./game.ts";

/** The first start line. */
const START_Z = centreline(STARTS[0]).z;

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

/** For boxes that always have the same thing in them, which is a weapon. */
const noBombs = () => 0;

function press(game: Game, p: Player, input: Input) {
  game.receive(p, { type: "input", seq: p.received + 1, input });
}

function arm(p: Player, weapon: Weapon) {
  giveWeapon(p, weapon);
  p.reload = 0;
}

/** Keep saying so, as clients do. */
function holdFire(game: Game, p: Player, ticks: number) {
  for (let i = 0; i < ticks; i++) {
    press(game, p, fire);
    game.tick();
  }
}

/** Two cars in a row on the straight, 30 m apart, without rounds. */
function duel(weapon: Weapon = "mortar") {
  const game = new Game({ minPlayers: Infinity, pickups: false, debug: true });
  const shooter = game.join()!;
  const target = game.join()!;
  shooter.car.x = target.car.x = -TURN_RADIUS;
  shooter.car.z = -30;
  target.car.z = 0;
  arm(shooter, weapon);
  return { game, shooter, target };
}

function startedRound(people = 2, bots = 0) {
  const game = new Game({ pickups: false, debug: true });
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

Deno.test("no number of hits knocks a car out, and it can still shoot", () => {
  const { game, shooter, target } = duel();
  for (let hit = 1; hit <= 10; hit++) {
    Object.assign(target.car, { x: -TURN_RADIUS, z: 0, y: 0, vx: 0, vz: 0 });
    Object.assign(target.car, { vy: 0, heading: 0, yawRate: 0 });
    arm(shooter, "mortar");
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    until(game, () => game.world.shells.length === 0);
    assert(target.health < MAX_HEALTH && isAlive(target));
  }
  assertEquals(target.health, MIN_HEALTH);
  arm(target, "mortar");
  press(game, target, fire);
  game.tick();
  assertEquals(game.world.shells.length, 1);
});

Deno.test("a mortar fired upside down goes off under the car", () => {
  let righted = 0;
  const shots = 22;
  for (let i = 0; i < shots; i++) {
    const { game, shooter, target } = duel();
    // Close by, so that it's thrown too.
    Object.assign(target.car, { x: -TURN_RADIUS + 3, z: -30 });
    flip(shooter);
    run(game, 30);
    // As if it had fired before, as it depends on that.
    shooter.shots = i;
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    assertEquals(game.world.shells.length, 0);
    const { effects } = game.snapshots()[0][1];
    assertEquals(effects.map((e) => e.kind), ["boom"]);
    assertEquals(shooter.weapon, null);
    assert(shooter.car.vy > 5, "launched");
    assert(target.health < MAX_HEALTH);
    for (let t = 0; t < 240; t++) {
      // Or else it would be put back on the grid.
      shooter.deadTicks = 0;
      game.tick();
    }
    assert(!isOut(shooter.car));
    if (!isFlipped(shooter.car)) righted++;
  }
  assert(righted > shots / 3 && righted < shots, `${righted} of ${shots}`);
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
  target.car.z = shooter.car.z + MORTAR_MIN_RANGE - 0.5;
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
  assertAlmostEquals(last.z - shooter.car.z, mortarDistance(shooter.car), 2);
  assertEquals(target.health, MAX_HEALTH);
});

Deno.test("a mortar hits moving cars at any distance it can aim", () => {
  for (const distance of [MORTAR_MIN_RANGE + 1, 30, MORTAR_MAX_RANGE - 1]) {
    for (const speed of [0, TOP_SPEED / 2]) {
      const { game, shooter, target } = duel();
      shooter.car.z = -120;
      shooter.car.vz = TOP_SPEED / 2;
      // Off to one side, though the shooter is pointing straight ahead.
      target.car.x += 2;
      target.car.z = shooter.car.z + distance;
      target.car.vz = speed;
      press(game, shooter, fire);
      game.tick();
      until(game, () => game.world.shells.length === 0);
      assert(target.health < MAX_HEALTH, `${distance} m at ${speed} m/s`);
    }
  }
});

Deno.test("shells hit walls when low, and clear them when high", () => {
  // At the end with the boat, which is a low wall.
  const wall = -STRAIGHT_HALF - YARD_DEPTH;
  for (const [away, overWall] of [[33, false], [14, true]] as const) {
    const { game, shooter, target } = duel();
    game.leave(target);
    Object.assign(shooter.car, { x: 0, z: wall + away, heading: Math.PI });
    press(game, shooter, fire);
    game.tick();
    until(game, () => game.world.shells.length === 0);
    const [boom] = game.snapshots()[0][1].effects;
    const beyond = wall - boom.z;
    assert(
      overWall ? beyond > 1 && boom.y < SEA_LEVEL + 1 : Math.abs(beyond) < 0.1,
      `${beyond} beyond, at ${boom.y}`,
    );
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

Deno.test("the host decides how strong weapons are, in the lobby", () => {
  const game = new Game({ lobby: true });
  const [host, other] = [game.join()!, game.join()!];
  const set = (p: Player, percent: number) =>
    game.receive(p, { type: "rule", rule: "damage", percent });
  set(other, 10);
  assertEquals(game.world.rules, USUAL_RULES);
  set(host, 50);
  assertEquals(game.world.rules, { ...USUAL_RULES, damage: 50 });
  game.play();
  set(host, 70);
  assertEquals(game.world.rules.damage, 50);
});

Deno.test("the host decides how big cars are, and they line up again", () => {
  for (const size of RULE_LIMITS.size) {
    const game = new Game({ lobby: true });
    const host = game.join()!;
    while (game.players.length < MAX_PLAYERS) game.addBot();
    game.receive(host, { type: "rule", rule: "size", percent: size });
    game.play();
    game.tick();
    const cars = game.players.map((p) => p.car);
    for (const [i, a] of cars.entries()) {
      assertEquals(a.size, size / 100);
      assert(isOverRoad(a.x, a.z));
      for (const b of cars.slice(i + 1)) {
        const [before, other] = [{ ...a }, { ...b }];
        collide(before, other);
        assertEquals([before, other], [a, b], `overlapping at ${size}%`);
      }
    }
  }
});

Deno.test("weapons hit big and small cars, and can miss small ones", () => {
  for (const size of RULE_LIMITS.size.map((percent) => percent / 100)) {
    for (
      const weapon of ["mortar", "machinegun", "shotgun", "laser"] as const
    ) {
      const { game, shooter, target } = duel(weapon);
      shooter.car.size = target.car.size = size;
      target.car.z = shooter.car.z + (weapon === "shotgun" ? 5 : 15);
      until(game, () => {
        press(game, shooter, fire);
        return target.health < MAX_HEALTH;
      });
    }
    const { game, shooter, target } = duel("laser");
    target.car.size = size;
    target.car.z = shooter.car.z + 15;
    target.car.x = shooter.car.x + LASER_RADIUS + BUMPER_RADIUS;
    assertEquals(laserHits(game.world, shooter).length, size > 1 ? 1 : 0);
  }
});

Deno.test("a mine doesn't go off under the car that lays it", () => {
  for (const size of RULE_LIMITS.size.map((percent) => percent / 100)) {
    const { game, shooter } = duel("mine");
    shooter.car.size = size;
    press(game, shooter, fire);
    run(game, 300);
    assertEquals(game.world.mines.length, 1);
    assertEquals(shooter.health, MAX_HEALTH);
  }
});

Deno.test("damage and knockback scale with the rules, for every weapon", () => {
  /** How a car fares right after being hit. */
  const hit = (weapon: Weapon, damage: number, knockback: number) => {
    const { game, shooter, target } = duel(weapon);
    game.world.rules = { ...USUAL_RULES, damage, knockback };
    const gap = weapon === "flamethrower" ? -5 : weapon === "shotgun" ? 4 : 15;
    target.car.z = shooter.car.z + gap;
    until(game, () => {
      press(game, shooter, fire);
      return target.health < MAX_HEALTH || Math.abs(target.car.vz) > 0.1 ||
        !shooter.weapon && game.world.shells.length === 0;
    });
    return {
      lost: MAX_HEALTH - target.health,
      speed: Math.hypot(target.car.vx, target.car.vy, target.car.vz),
    };
  };
  for (
    const weapon of [
      "mortar",
      "machinegun",
      "flamethrower",
      "shotgun",
      "laser",
    ] as const
  ) {
    const usual = hit(weapon, 100, 100);
    assert(usual.lost > 0, weapon);
    const gentle = hit(weapon, 50, 0);
    assertAlmostEquals(gentle.lost, usual.lost / 2, 1e-6, weapon);
    assert(gentle.speed < 0.2, `${weapon}: ${gentle.speed} m/s`);
    const harmless = hit(weapon, 0, 200);
    assertEquals(harmless.lost, 0, weapon);
    if (weapon === "flamethrower") continue;
    assert(harmless.speed > usual.speed * 1.5, weapon);
  }
});

Deno.test("firing a flamethrower backwards pushes the car forwards", () => {
  const { game, shooter } = duel("flamethrower");
  const { ammo } = WEAPONS.flamethrower;
  holdFire(game, shooter, ammo);
  assertEquals(shooter.weapon, null);
  const gained = FLAME_THRUST * ammo * DT;
  assert(shooter.car.vz > gained / 2 && shooter.car.vz <= gained);
});

Deno.test("a laser needs to charge, then goes through every car ahead", () => {
  const { game, shooter, target } = duel("laser");
  const [second, behind, beside] = [game.join()!, game.join()!, game.join()!];
  const others = [target, second, behind, beside];
  const hold = () => {
    for (
      const [p, x, z] of [
        [shooter, 0, -30],
        [target, 0, 0],
        [second, 0, 40],
        [behind, 0, -50],
        [beside, 5, 20],
      ] as const
    ) Object.assign(p.car, { x: x - TURN_RADIUS, z, vx: 0, vz: 0, heading: 0 });
  };
  hold();
  holdFire(game, shooter, CHARGE_TICKS - 1);
  assertEquals(shooter.charge, CHARGE_TICKS - 1);
  assert(others.every((p) => p.health === MAX_HEALTH));
  // Letting go calls it off.
  press(game, shooter, IDLE);
  game.tick();
  assertEquals([shooter.charge, shooter.weapon], [0, "laser"]);
  holdFire(game, shooter, CHARGE_TICKS);
  assertEquals([shooter.charge, shooter.weapon], [0, null]);
  assertEquals(shooter.health, MAX_HEALTH);
  assertEquals(
    others.map((p) => p.health < MAX_HEALTH),
    [true, true, false, false],
  );
  assert(target.car.vz > 5 && target.car.vy > 0, "thrown up and away");
});

Deno.test("a laser throws cars beside its beam up and away, unharmed", () => {
  /** How a car fares at some distance to the left of being hit. */
  const miss = (by: number, z = 20, heading = 0) => {
    const { game, shooter, target } = duel("laser");
    Object.assign(shooter.car, { x: -TURN_RADIUS, z: 0, heading });
    const aside = Math.sign(by) * (LASER_RADIUS + BUMPER_RADIUS) + by;
    Object.assign(target.car, {
      x: shooter.car.x + Math.cos(heading) * aside + Math.sin(heading) * z,
      z: -Math.sin(heading) * aside + Math.cos(heading) * z,
      y: 0,
    });
    shooter.charge = CHARGE_TICKS - 1;
    holdFire(game, shooter, 1);
    assertEquals(shooter.weapon, null);
    assertEquals(target.health, MAX_HEALTH);
    return target.car;
  };
  const near = LASER_WAVE * 0.1;
  const left = miss(near);
  assert(left.vx > 1 && left.vy > 1);
  // Rolling over that way, rather than under the beam.
  assert(left.rollRate < -0.1);
  assert(miss(-near).vx < -1);
  const far = miss(LASER_WAVE * 0.5);
  assert(far.vx > 0 && far.vx < left.vx);
  // Facing back down the road, left is the other way.
  assert(miss(near, 20, Math.PI).vx < -1);
  for (const car of [miss(LASER_WAVE + 0.1), miss(near, -20)]) {
    assert(Math.abs(car.vx) < 0.1 && car.vy < 1);
  }
});

Deno.test("lasers stop at walls, and set off mines on the way", () => {
  const { game, shooter, target } = duel("laser");
  game.world.mines.push({ id: 1, x: -TURN_RADIUS, z: 60, arming: 0 });
  game.world.mines.push({ id: 2, x: -TURN_RADIUS + 5, z: 60, arming: 0 });
  assertEquals(laserEnd(game.world, shooter.car).distance, LASER_RANGE);
  holdFire(game, shooter, CHARGE_TICKS);
  assertEquals(game.world.mines.map((m) => m.id), [2]);

  // Round the inner corner of the yard, with a wall in between.
  Object.assign(shooter.car, { x: 0, z: STRAIGHT_HALF - 5, heading: 0 });
  Object.assign(target.car, { x: 0, z: STRAIGHT_HALF + 5, y: 0 });
  assert(laserEnd(game.world, shooter.car).distance < 10);
  assertEquals(laserHits(game.world, shooter), []);
});

Deno.test("oil makes cars slide on, instead of going where they steer", () => {
  /** Drive over a patch of road, steering once past its middle. */
  const drive = (steer: number, oily: boolean) => {
    const { game, shooter, target } = duel();
    shooter.car.z = STRAIGHT_HALF - 5;
    const z = -STRAIGHT_HALF + 20;
    Object.assign(target.car, { z, vz: 30 });
    if (oily) {
      const { x } = target.car;
      game.world.slicks = [{
        id: 1,
        x,
        z: z + 5,
        ticks: 600,
        fresh: 0,
        burning: false,
      }];
    }
    run(game, 10);
    assertEquals(target.oiled > 0, oily);
    press(game, target, { ...IDLE, steer });
    run(game, 45);
    const { heading, vx, vz } = target.car;
    return { heading, way: Math.atan2(vx, vz) };
  };
  // It doesn't turn the car by itself.
  assertAlmostEquals(drive(0, true).heading, 0, 0.01);
  const dry = drive(1, false);
  const oily = drive(1, true);
  assert(oily.heading > 0.2, `turned ${oily.heading}`);
  assert(
    oily.way >= 0 && oily.way < dry.way / 2,
    `went ${oily.way}, not ${dry.way}`,
  );
});

Deno.test("a flashbang blinds everyone, including whoever fired it", () => {
  const { game, shooter, target } = duel("flashbang");
  press(game, shooter, fire);
  game.tick();
  for (const { blind } of [shooter, target]) assert(blind > BLIND_TICKS - 5);
  press(game, shooter, IDLE);
  run(game, BLIND_TICKS);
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

Deno.test("pickups are past the start line, by the turns and in side lanes", () => {
  const { pickups } = new Game();
  assertEquals(new Set(pickups.map((p) => p.id)).size, pickups.length);
  for (const p of pickups) assert(p.y > 0 || isOverRoad(p.x, p.z));
  const startRow = pickups.filter((p) =>
    p.x < 0 && p.z > START_Z && p.z < START_Z + 10
  );
  assertEquals(startRow.length, 4);
  for (const side of [-1, 1]) {
    const inLane = pickups.filter((p) =>
      p.x * side > TURN_RADIUS + TRACK_HALF_WIDTH &&
      Math.abs(p.z) < STRAIGHT_HALF
    );
    assertEquals(inLane.length, 3);
  }
  // Nobody may start the round on top of one.
  for (let id = 0; id < MAX_PLAYERS; id++) {
    const { x, z } = gridSlot(id);
    for (const p of pickups) assert(Math.hypot(p.x - x, p.z - z) > 5);
  }
});

Deno.test("each yard has two boxes, apart and well off the line", () => {
  const { pickups } = new Game({ minPlayers: Infinity });
  for (const end of [-1, 1]) {
    const boxes = pickups.filter((p) => p.z * end > STRAIGHT_HALF);
    assertEquals(boxes.length, 2);
    const [a, b] = boxes;
    assert(Math.hypot(a.x - b.x, a.z - b.z) > TRACK_HALF_WIDTH * 2);
    for (const { x, z } of boxes) {
      const { x: lineX, z: lineZ } = centreline(progressAt(x, z));
      assert(Math.hypot(x - lineX, z - lineZ) > TRACK_HALF_WIDTH);
      // A car can get there, without the walls in the way.
      const game = new Game({ minPlayers: Infinity, random: noBombs });
      const p = game.join()!;
      Object.assign(p.car, { x: x * 0.95, z: z - end * 1.5, vx: 0, vz: 0 });
      game.tick();
      assert(p.weapon);
    }
  }
});

Deno.test("only an unarmed car takes a box, which later comes back", () => {
  const [first] = WEAPON_NAMES;
  const game = new Game({ minPlayers: Infinity, random: noBombs });
  const p = game.join()!;
  const all = game.pickups.length;
  assertEquals(p.weapon, null);
  arm(p, "laser");
  Object.assign(p.car, { x: game.pickups[0].x, z: game.pickups[0].z });
  game.tick();
  assertEquals([p.weapon, game.pickups.length], ["laser", all]);

  p.weapon = null;
  game.tick();
  assertEquals([p.weapon, game.pickups.length], [first, all - 1]);
  run(game, 200);
  assertEquals([p.weapon, game.pickups.length], [first, all]);
});

Deno.test("a mine arms after a moment, then blows up any car", () => {
  const { game, shooter, target } = duel("mine");
  press(game, shooter, fire);
  game.tick();
  const [mine] = game.world.mines;
  assert(mine.z < shooter.car.z - 2);
  Object.assign(target.car, { x: mine.x, z: mine.z });
  run(game, mine.arming - 1);
  assertEquals(target.health, MAX_HEALTH);
  run(game, 20);
  assert(target.health < MAX_HEALTH - 20 && target.car.y > 0);
  assertEquals(game.world.mines.length, 0);
});

/** End the round, and wait for the next one. */
function nextRound(game: Game) {
  until(game, () => game.round.phase === "over");
  until(game, () => game.round.phase === "playing");
}

Deno.test("mines and oil stay for the next round, except under the cars", () => {
  const { game, players: [a, b] } = startedRound();
  // The front row is 4 m behind the line.
  const start = STARTS[1];
  const under = start - 8;
  place(a, start);
  const at = (id: number, progress: number) => ({
    id,
    ...centreline(progress),
  });
  game.world.mines = [start + 30, under, 250].map((p) => ({
    ...at(p, p),
    arming: 0,
  }));
  game.world.slicks = [start + 50, under].map((p) => ({
    ...at(p, p),
    ticks: 1000,
    fresh: 0,
    burning: false,
  }));
  b.health = 0;
  nextRound(game);
  assertEquals(game.world.mines.map((m) => m.id), [start + 30, 250]);
  assertEquals(game.world.slicks.map((s) => s.id), [start + 50]);
  // Oil doesn't dry up during the countdown.
  const { ticks } = game.world.slicks[0];
  run(game, COUNTDOWN_TICKS - 2);
  assertEquals(game.world.slicks[0].ticks, ticks);
  assert(isAlive(a) && isAlive(b));
});

Deno.test("a round starts near where the last one ended", () => {
  for (let end = 0.3; end < LAP_LENGTH; end += 9) {
    const { game, players: [a, b] } = startedRound();
    b.health = 0;
    until(game, () => game.round.phase === "over");
    place(a, end);
    nextRound(game);
    const front = Math.max(a.distance, b.distance);
    const apart = Math.abs(front - end);
    assert(Math.min(apart, LAP_LENGTH - apart) < 60, `${front} after ${end}`);
    assertEquals(game.start, nearestStart(end));
    assertEquals(game.snapshots()[0][1].start, game.start);
  }
});

Deno.test("if everyone goes out, the next round starts where the last did", () => {
  const { game, players: [a, b] } = startedRound();
  place(a, 300);
  place(b, 290);
  game.tick();
  a.health = b.health = 0;
  nextRound(game);
  assertEquals(game.start, nearestStart(300));
});

Deno.test("every grid has room for all, away from pickups, and works", () => {
  for (const start of STARTS) {
    for (let id = 0; id < 8; id++) {
      const { x, z } = gridSlot(id, start);
      assert([-3, 3].every((d) => isOverRoad(x, z + d)));
      for (const box of new Game().pickups) {
        assert(Math.hypot(box.x - x, box.z - z) > 3, `${start}, ${id}`);
      }
    }
    // Bots set off the right way.
    const { game, players } = startedRound(1, 7);
    players[0].health = 0;
    players.slice(1).forEach((p) => p.health = 0);
    until(game, () => game.round.phase === "over");
    place(players[0], start);
    players[0].health = MAX_HEALTH;
    nextRound(game);
    assertEquals(game.start, start);
    until(game, () => game.world.locked === 0);
    const bots = players.slice(1);
    const before = bots.map((p) => p.distance);
    run(game, 90);
    // Some of them get in each other's way.
    const driven = bots.map((p, i) => p.distance - before[i])
      .sort((a, b) => a - b);
    assert(driven[Math.floor(bots.length / 2)] > 10, `from ${start}`);
  }
});

Deno.test("driving through the row gets exactly one weapon, on any line", () => {
  for (let offset = -5; offset <= 5; offset += 0.25) {
    const game = new Game({ minPlayers: Infinity, random: noBombs });
    const p = game.join()!;
    const all = game.pickups.length;
    Object.assign(p.car, { x: -TURN_RADIUS + offset, vz: 30 });
    run(game, 60);
    assert(p.car.z > START_Z + 10);
    assert(p.weapon, `missed at ${offset}`);
    assertEquals(game.pickups.length, all - 1);
  }
});

Deno.test("pickups in a side lane are only for cars that turn off", () => {
  const edge = TURN_RADIUS + TRACK_HALF_WIDTH;
  for (const [x, taken] of [[edge - 0.5, 0], [edge + 3, 1]]) {
    const game = new Game({ minPlayers: Infinity });
    const p = game.join()!;
    const all = game.pickups.length;
    Object.assign(p.car, { x: -x, z: -20, vz: 30 });
    until(game, () => p.car.z > 20);
    assert(isAlive(p));
    assertEquals(all - game.pickups.length, taken);
  }
});

Deno.test("side lanes have a box before, during and after the jump", () => {
  for (const way of [1, -1]) {
    for (const speed of [27, 35, 45]) {
      const game = new Game({ minPlayers: Infinity, random: noBombs });
      const p = game.join()!;
      const x = -way * (TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2);
      const heading = way > 0 ? 0 : Math.PI;
      Object.assign(p.car, { x, z: -way * 10, heading, vz: way * speed });
      const taken: string[] = [];
      for (let i = 0; i < 300 && p.car.z * way < LANDING.z2 - 5; i++) {
        const throttle = p.car.vz * way < speed ? 1 : 0;
        press(game, p, { ...IDLE, throttle });
        game.tick();
        if (!p.weapon) continue;
        p.weapon = null;
        const along = p.car.z * way;
        taken.push(
          along < LANE_HALF_LENGTH
            ? "before"
            : along < LANDING.z1
            ? "during"
            : "after",
        );
      }
      assertEquals(taken, ["before", "during", "after"], `at ${speed} m/s`);
    }
  }
});

Deno.test("a car can take another box as soon as its weapon is spent", () => {
  const game = new Game({ minPlayers: Infinity, random: noBombs });
  const p = game.join()!;
  const all = game.pickups.length;
  const [first, second] = game.pickups;
  Object.assign(p.car, { x: first.x, z: first.z });
  game.tick();
  assert(p.weapon);
  p.weapon = null;
  Object.assign(p.car, { x: second.x, z: second.z });
  game.tick();
  assert(p.weapon);
  assertEquals(game.pickups.length, all - 2);
});

Deno.test("everyone starts a round unarmed, even the winner of the last", () => {
  const game = new Game({ pickups: false });
  const winner = game.join()!;
  const loser = game.join()!;
  game.tick();
  assertEquals(game.round.phase, "playing");
  arm(winner, "machinegun");
  arm(loser, "shotgun");
  loser.health = 0;
  run(game, DRAW_TICKS);
  assertEquals(game.round.phase, "over");
  for (let t = 0; t < 1000 && game.round.phase === "over"; t++) game.tick();
  assertEquals(game.round.phase, "playing");
  assert(isAlive(loser));
  assertEquals([winner.weapon, loser.weapon], [null, null]);
  assertEquals([winner.ammo, loser.ammo], [0, 0]);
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

Deno.test("someone practicing comes back near where they fell off", () => {
  for (const track of TRACK_NAMES) {
    // There, nothing falls off.
    if (track === "speedway") continue;
    const game = new Game({ pickups: false });
    game.world.track = track;
    useTrack(track);
    const p = game.join()!;
    run(game, COUNTDOWN_TICKS + 5);
    for (let at = 30; at < LAP_LENGTH; at += 90) {
      Object.assign(p.car, spawnCar(), placeAt({ progress: at, aside: 0 }), {
        heading: headingAt(at),
      });
      p.distance = at;
      // Off the road, and a long way down.
      const spot = placeAt({ progress: at, aside: 0 });
      p.car.y = spot.y - 30;
      const { spawned } = p;
      until(game, () => p.spawned !== spawned);
      const back = (at - progressAt(p.car.x, p.car.z) + LAP_LENGTH) %
        LAP_LENGTH;
      assert(back > 5 && back < 130, `${track}: ${back} m back from ${at}`);
      const { spawned: since } = p;
      run(game, 120);
      assertEquals(p.spawned, since, `${track}: fell off again from ${at}`);
    }
  }
});

Deno.test("people who practice together don't come back inside each other", () => {
  const game = new Game({ pickups: false, minPlayers: Infinity });
  const [a, b] = [game.join()!, game.join()!];
  run(game, COUNTDOWN_TICKS + 5);
  a.health = b.health = 0;
  a.distance = b.distance = 100;
  const spawned = game.players.map((p) => p.spawned);
  until(game, () => game.players.every((p, i) => p.spawned !== spawned[i]));
  assert(Math.hypot(a.car.x - b.car.x, a.car.z - b.car.z) > 5);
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
  assertEquals([a.points, b.points], pointsFor(2).reverse());
  until(game, () => game.round.phase === "playing");
  game.tick();
  assert(game.world.locked > 0);
  assert(isAlive(a) && isAlive(b));
  assertEquals(b.points, pointsFor(2)[0]);
});

Deno.test("two cars going out together is a draw", () => {
  const { game, players: [a, b] } = startedRound();
  a.health = b.health = 0;
  game.tick();
  assertEquals(game.round, { phase: "over", winner: null });
});

Deno.test("nobody wins unless they last a little longer than the others", () => {
  for (const [ticks, wins] of [[DRAW_TICKS / 2, false], [DRAW_TICKS, true]]) {
    const { game, players: [a, b, c] } = startedRound(3);
    a.health = 0;
    // However long ago others went out, it's the last two that matter.
    run(game, 2 * DRAW_TICKS);
    b.health = 0;
    run(game, Number(ticks));
    c.health = 0;
    game.tick();
    const winner = wins ? c.id : null;
    assertEquals(game.round, { phase: "over", winner });
  }
});

Deno.test("falling off right after the others isn't winning", () => {
  const { game, players: [a, b] } = startedRound();
  b.health = 0;
  run(game, DRAW_TICKS / 2);
  // Over the edge in time, but only in the sea when it's too late.
  Object.assign(a.car, { x: -30, y: -1, vy: 5 });
  run(game, DRAW_TICKS / 2 + 1);
  assert(isAlive(a));
  assertEquals(game.round.phase, "playing");
  until(game, () => game.round.phase === "over");
  assertEquals(game.round.winner, null);
});

Deno.test("a car too far behind the leader blows up", () => {
  const { game, players: [a, b, c] } = startedRound(3);
  const start = 24;
  for (const p of [a, b, c]) place(p, start);
  // In small steps, as if driven there.
  const drive = (p: Player, from: number, to: number) => {
    for (let d = from; d <= to; d += 5) {
      Object.assign(p.car, centreline(start + d), { vx: 0, vz: 0 });
      game.tick();
    }
  };
  const nearly = MAX_BEHIND - 10;
  drive(b, 5, nearly);
  assert(isAlive(a) && isAlive(c));
  assertAlmostEquals(fromLeader(game.world, a), nearly, 5);
  drive(c, 0, MAX_BEHIND / 2);
  drive(b, nearly + 5, MAX_BEHIND + 5);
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
    p.distance = progressAt(p.car.x, p.car.z);
    if (behind === 0) target.health = 0;
    // Keep the leader that far away, on the other straight.
    const ahead = Math.sqrt(Math.max(0, behind ** 2 - (2 * TURN_RADIUS) ** 2));
    for (let i = 0; i < 60; i++) {
      press(game, p, { ...IDLE, throttle: 1 });
      const x = p.car.x + 2 * TURN_RADIUS;
      Object.assign(target.car, { x, z: p.car.z + ahead, vx: 0, vz: 0 });
      target.distance = p.distance + LAP_LENGTH / 2;
      game.tick();
    }
    assert(isAlive(p));
    return p.car.vz;
  };
  const alone = speedAfter(0);
  const far = speedAfter(MAX_BEHIND - 2);
  assert(speedAfter(30) > alone);
  const gained = (far / alone - 1) / CATCH_UP_BOOST;
  assert(gained > 0.5 && gained < 1.5, `${gained}`);
});

Deno.test("nobody is left behind while driving alone", () => {
  const { game, target } = duel();
  target.distance += 500;
  run(game, 60);
  assert(isAlive(target));
});

Deno.test("a round goes on between bots while someone is watching", () => {
  const { game, players: [person] } = startedRound(1, 2);
  person.health = 0;
  run(game, 60);
  assertEquals(game.round.phase, "playing");
  game.leave(person);
  game.tick();
  assertEquals(game.round, { phase: "over", winner: null });
});

Deno.test("the kill button knocks you out, and one car can carry on", () => {
  const { game, players: [person, bot] } = startedRound(1, 1);
  game.receive(person, { type: "kill" });
  run(game, 120);
  assert(!isAlive(person) && isAlive(bot));
  assertEquals(game.round.phase, "playing");
  bot.health = 0;
  game.tick();
  assertEquals(game.round.phase, "over");
});

Deno.test("the reset button restarts the round and clears the scores", () => {
  const { game, players: [a, b] } = startedRound();
  a.points = 3;
  b.health = 0;
  game.world.mines.push({ id: 1, x: 0, z: 0, arming: 0 });
  game.receive(a, { type: "reset" });
  game.tick();
  assertEquals([a.points, game.world.mines.length], [0, 0]);
  assert(isAlive(b) && game.world.locked > 0);
  assertEquals(game.round.phase, "playing");
});

/** Put a car somewhere on the lap, as if it had driven there. */
/** Put a car down there, on its wheels. */
function place(p: Player, progress: number) {
  const still = { y: 0, vx: 0, vz: 0, pitch: 0, roll: 0 };
  Object.assign(p.car, centreline(progress), still);
  p.distance = progress;
}

/** The first player is out; the second is at some point of the lap. */
function haunted(progress = 90, people = 2) {
  const { game, players } = startedRound(people);
  const [ghost, target, other] = players;
  game.receive(ghost, { type: "kill" });
  game.tick();
  ghost.car.y = -20;
  ghost.cooldown = 0;
  place(target, progress);
  const aim = (right: number, input = IDLE) =>
    press(game, ghost, { ...input, aim: { car: target.id, right, up: 0 } });
  return { game, ghost, target, other, aim };
}

/** Lock on and launch. */
function launch({ game, aim }: ReturnType<typeof haunted>) {
  for (let i = 0; i < LOCK_TICKS; i++) {
    aim(0, fire);
    game.tick();
  }
  assertEquals(game.world.missiles.length, 0);
  run(game, LAUNCH_DELAY);
  assertEquals(game.world.missiles.length, 1);
}

/** Put a car on its roof. */
const flip = (p: Player) => Object.assign(p.car, { y: 0.1, roll: Math.PI });

Deno.test("cars and missiles move evenly while snapshots keep arriving", () => {
  const h = haunted(110);
  launch(h);
  const { game, ghost, target } = h;
  target.car.vz = 30;
  const snapshot = () => {
    const [, latest] = game.snapshots().find(([p]) => p === ghost)!;
    return structuredClone(latest);
  };
  const client = new Prediction(ghost.id);
  client.receive(snapshot(), 0);
  const [{ id }] = game.world.missiles;
  const FRAMES = 4; // for each tick
  const shown: { car: number; missile: number }[] = [];
  for (let i = 0; i < 40 * FRAMES; i++) {
    const alpha = i % FRAMES / FRAMES;
    if (alpha === 0) {
      const sent = client.tick(IDLE)!;
      game.receive(ghost, { type: "input", ...sent });
    }
    // Halfway through each tick, one that leaves nothing to replay.
    if (alpha === 0.5) {
      game.tick();
      client.receive(snapshot(), alpha);
    }
    client.smooth(DT / FRAMES);
    const missile = client.world.missiles.find((m) => m.id === id)!;
    shown.push({
      car: client.pose(target.id, alpha).z,
      missile: client.inFlight([missile], alpha)[0].z,
    });
  }
  for (const what of ["car", "missile"] as const) {
    // From when they're both on their way.
    const steps = shown.slice(FRAMES).map((s, i) =>
      s[what] - shown[i + FRAMES - 1][what]
    );
    const usual = steps.reduce((a, b) => a + b) / steps.length;
    assert(usual > 0.05, `${what}: ${usual} m a frame`);
    for (const step of steps) {
      assertAlmostEquals(step, usual, usual * 0.6, what);
    }
  }
});

Deno.test("upside down, a car is out once off screen, but it can win", () => {
  for (
    const [gap, out] of [[MAX_IN_VIEW - 5, false], [MAX_IN_VIEW + 5, true]]
  ) {
    const { game, players: [a, b] } = startedRound();
    place(a, 100);
    place(b, 100 + Number(gap));
    b.car.vz = 0;
    flip(a);
    game.tick();
    assertEquals(isAlive(a), !out);
  }
  const { game, players: [a, b] } = startedRound();
  flip(a);
  b.car.y = SEA_LEVEL - 1;
  until(game, () => game.round.phase === "over");
  assertEquals(game.round, { phase: "over", winner: a.id });
});

Deno.test("a falling car is still in until it reaches the sea", () => {
  const { game, players: [a, b] } = startedRound();
  // Both go over together, but one has further to fall.
  Object.assign(a.car, { x: -40, y: SEA_LEVEL / 4 });
  Object.assign(b.car, { x: -50, y: SEA_LEVEL / 2 });
  game.tick();
  assert(isAlive(a) && isAlive(b));
  assertEquals(game.round.phase, "playing");
  until(game, () => !isAlive(b));
  assert(b.car.y < SEA_LEVEL && a.car.y > SEA_LEVEL);
  assertEquals(game.round.phase, "playing");
  // There's no winning on the way down.
  until(game, () => game.round.phase === "over");
  assertEquals(game.round, { phase: "over", winner: null });
});

Deno.test("falling is the same off the inside and the outside", () => {
  // Fast enough to pass the middle of the track on the way down, but not to
  // reach the other side.
  const ticks = [-1, 1].map((way) => {
    const { game, players: [a, b] } = startedRound();
    // Well away from the side lanes.
    place(a, STRAIGHT_HALF / 2);
    place(b, STRAIGHT_HALF / 2);
    const edge = -TURN_RADIUS + way * (TRACK_HALF_WIDTH + 2);
    Object.assign(b.car, { x: edge, vx: way * 14 });
    const fell = until(game, () => !isAlive(b));
    assert(b.car.y < SEA_LEVEL, `out at ${b.car.y}`);
    return fell;
  });
  assertEquals(ticks[0], ticks[1]);
});

Deno.test("a car can turn back, if it keeps up on the other straight", () => {
  for (const gap of [MAX_BEHIND - 15, 15 - MAX_BEHIND]) {
    const { game, players: [a, b] } = startedRound();
    const half = LAP_LENGTH / 2;
    const put = (p: Player, progress: number) =>
      Object.assign(p.car, centreline(progress), { vx: 0, vz: 0 });
    place(a, half - 60);
    place(b, half - 60);
    // The leader goes on round the turn, and down the other straight...
    for (let d = -60; d <= 60; d += 4) {
      put(a, half + d);
      game.tick();
    }
    // ...while the other goes back the way it came, a little off level.
    for (let d = 60; d < half - 130; d += 4) {
      put(a, half + d);
      const { z } = centreline(half + d);
      const back = Math.min(STRAIGHT_HALF, z + gap);
      Object.assign(b.car, { x: -TURN_RADIUS, z: back, vx: 0, vz: 0 });
      // Get there first without it counting as driving off.
      if (d === 60) b.distance = back + STRAIGHT_HALF;
      game.tick();
      assert(isAlive(a) && isAlive(b), `${d} m on, ${gap} m off level`);
    }
    // Falling back is still fatal.
    b.car.z += Math.sign(gap) * 30;
    game.tick();
    assert(isAlive(a) && !isAlive(b));
  }
});

Deno.test("meeting the leader again after turning back forgives the lap", () => {
  const { game, players: [a, b] } = startedRound();
  place(a, 100);
  place(b, 110);
  a.distance += LAP_LENGTH;
  game.tick();
  // Still in front of the leader, so it hasn't been passed yet.
  assertAlmostEquals(b.distance, 110, 1);
  Object.assign(a.car, centreline(109));
  game.tick();
  Object.assign(a.car, centreline(114));
  game.tick();
  assertAlmostEquals(b.distance, 110 + LAP_LENGTH, 1);
  assert(a.distance > b.distance);
});

Deno.test("a lap behind is fine while beside the leader, but not away", () => {
  const { game, players: [a, b] } = startedRound();
  place(a, STRAIGHT_HALF);
  place(b, STRAIGHT_HALF);
  // Straight across, on the other side.
  b.car.x = TURN_RADIUS;
  b.distance -= LAP_LENGTH / 2;
  run(game, 60);
  assert(a.distance - b.distance > MAX_BEHIND);
  assert(isAlive(b));
  b.car.z -= MAX_BEHIND;
  game.tick();
  assert(!isAlive(b));
});

Deno.test("with everyone upside down for a while, nobody wins", () => {
  // Even if one of them is off the screen.
  for (const gap of [MAX_IN_VIEW - 15, MAX_IN_VIEW + 5]) {
    const { game, players: [a, b] } = startedRound();
    place(a, 100);
    place(b, 100 + gap);
    flip(a);
    flip(b);
    run(game, STALEMATE_TICKS - 10);
    assertEquals(game.round.phase, "playing");
    until(game, () => game.round.phase === "over", 20);
    assertEquals(game.round, { phase: "over", winner: null });
    assert(isAlive(a) && isAlive(b));
    assertEquals([a.points, b.points], [0, 0]);
  }
});

Deno.test("a car that's flipped back over in time can still win", () => {
  const { game, players: [a, b] } = startedRound();
  place(a, 100);
  place(b, 100 + MAX_IN_VIEW + 5);
  flip(a);
  flip(b);
  run(game, STALEMATE_TICKS - 10);
  Object.assign(b.car, { y: 0, roll: 0, pitch: 0 });
  until(game, () => game.round.phase === "over");
  assert(!isAlive(a));
  assertEquals(game.round.winner, b.id);
});

Deno.test("a missile needs the reticle held on a car for a while", () => {
  const { game, ghost, aim } = haunted();
  for (let i = 0; i < LOCK_TICKS - 1; i++) {
    aim(0.1, fire);
    game.tick();
  }
  assertEquals([ghost.lock, game.world.missiles.length], [LOCK_TICKS - 1, 0]);
  aim(LOCK_RADIUS + 0.05, fire);
  game.tick();
  assertEquals([ghost.target, ghost.lock], [null, 0]);
  for (let i = 0; i < LOCK_TICKS; i++) {
    aim(0.1, fire);
    game.tick();
  }
  assertEquals(ghost.launching, LAUNCH_DELAY);
});

Deno.test("players still in the round can't launch missiles", () => {
  const { game, shooter, target } = duel();
  for (let i = 0; i < 200; i++) {
    press(game, shooter, { ...fire, aim: { car: target.id, right: 0, up: 0 } });
    game.tick();
    assertEquals(game.world.missiles.length, 0);
  }
});

Deno.test("a missile chases its target along the straight and hits it", () => {
  const h = haunted();
  launch(h);
  const { game, target } = h;
  const [{ y, z }] = game.world.missiles;
  assert(y > 2 && z < target.car.z - 10, `${y} m up, at ${z}`);
  target.car.x += 4;
  until(game, () => game.world.missiles.length === 0);
  assert(target.health < MAX_HEALTH);
});

Deno.test("missiles chase low, and hit cars between them and their target", () => {
  for (const gap of [5, 10, 16]) {
    const h = haunted(110, 3);
    const { game, target, other } = h;
    place(other, 110 - gap);
    launch(h);
    // Which one it goes off beside. The blast can reach both.
    let z = 0;
    until(game, () => {
      z = game.world.missiles[0]?.z ?? z;
      return game.world.missiles.length === 0;
    });
    assert(other.health < MAX_HEALTH, `${gap} m behind`);
    assert(Math.abs(z - other.car.z) < Math.abs(z - target.car.z));
  }
});

/** Everyone but two launches at the first, who drives off the middle. */
function salvo(off: number, speed: number) {
  const { game, players } = startedRound(MAX_PLAYERS);
  const [target, other, ...ghosts] = players;
  let at = 60;
  /** Whatever hits them, both drive on. */
  const drive = () => {
    at += speed * DT;
    for (const [p, progress] of [[target, at], [other, at + 20]] as const) {
      Object.assign(p.car, spawnCar());
      place(p, progress);
      p.car.vz = speed;
    }
    target.car.x += off;
  };
  drive();
  for (const p of ghosts) {
    p.health = 0;
    p.car.y = -20;
    p.target = target.id;
    p.launching = 1;
  }
  game.tick();
  assertEquals(game.world.missiles.length, ghosts.length);
  return { game, target, drive };
}
const NEAR_EDGE = TRACK_HALF_WIDTH - 0.5;

Deno.test("missiles launched together don't overlap", () => {
  for (const off of [-NEAR_EDGE, 0, NEAR_EDGE]) {
    const { game, target, drive } = salvo(off, 25);
    const { missiles } = game.world;
    // Until half a second before they hit. By then they may touch.
    const near = 0.5 * (missileSpeed() - 25);
    while (target.car.z - missiles[0].z > near) {
      for (const [i, a] of missiles.entries()) {
        for (const b of missiles.slice(i + 1)) {
          const apart = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          assert(apart > 0.7, `${apart} m apart, ${off} m off the middle`);
        }
      }
      drive();
      game.tick();
    }
  }
});

Deno.test("a missile hits from anywhere in the formation", () => {
  for (const speed of [0, 25]) {
    for (const off of [-NEAR_EDGE, 0, NEAR_EDGE]) {
      for (let i = 0; i < MAX_PLAYERS - 2; i++) {
        const { game, target, drive } = salvo(off, speed);
        game.world.missiles = [game.world.missiles[i]];
        until(game, () => {
          if (game.world.missiles.length > 0) drive();
          return game.world.missiles.length === 0;
        });
        const from = `${i}, ${off} m off the middle, at ${speed} m/s`;
        assert(target.health < MAX_HEALTH, from);
      }
    }
  }
});

Deno.test("a missile that loses its target comes down and crashes", () => {
  const h = haunted(110, 3);
  launch(h);
  const { game, target } = h;
  const { y } = game.world.missiles[0];
  assert(y > 2);
  target.health = 0;
  // Out of the way, or it could hit the wreck before it's all the way down.
  target.car.x = TURN_RADIUS;
  let last = y;
  until(game, () => {
    last = game.world.missiles[0]?.y ?? last;
    return game.world.missiles.length === 0;
  });
  assert(last < 1);
});

Deno.test("missiles come from behind the camera, wherever their target is", () => {
  for (let from = 0; from < LAP_LENGTH; from += 7) {
    const { game, players: [a] } = startedRound();
    game.leave(game.players[1]);
    place(a, from);
    // Or it could blow up on one straight away.
    game.world.walls = 0;
    const view = viewOf(game.world)!;
    game.receive(a, { type: "missile" });
    game.tick();
    const [m] = game.world.missiles;
    const ahead = (m.x - view.x) * Math.sin(view.heading) +
      (m.z - view.z) * Math.cos(view.heading);
    assert(ahead < 0 && m.y < view.y, `${ahead} m ahead, from ${from}`);
  }
});

Deno.test("missiles hit cars in the bends, if no walls are in the way", () => {
  let hits = 0, tries = 0;
  for (let from = STRAIGHT_HALF * 2 - 40; from < LAP_LENGTH / 2; from += 4) {
    const h = haunted(from);
    const { game, ghost, target } = h;
    game.world.walls = 0;
    ghost.target = target.id;
    ghost.launching = 1;
    let at = from;
    until(game, () => {
      // It gets thrown about, but only once it's hit.
      const { health } = target;
      if (health < MAX_HEALTH) return true;
      const before = centreline(at);
      at += 14 * DT;
      const now = centreline(at);
      place(target, at);
      target.car.vx = (now.x - before.x) / DT;
      target.car.vz = (now.z - before.z) / DT;
      return game.world.missiles.length === 0 && at > from + 1;
    });
    tries++;
    if (target.health < MAX_HEALTH) hits++;
  }
  assertEquals(hits, tries);
});

Deno.test("leaving hands over the win, and latecomers wait their turn", () => {
  const { game, players: [a, b] } = startedRound();
  const late = game.join()!;
  assert(!isAlive(late));
  run(game, 60);
  assertEquals(game.round.phase, "playing");
  game.leave(a);
  run(game, DRAW_TICKS + 1);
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

Deno.test("the missile button launches one at you, if you're still in", () => {
  const { game, players: [a] } = startedRound();
  place(a, 90);
  game.receive(a, { type: "missile" });
  game.tick();
  assertEquals(game.world.missiles.map((m) => m.target), [a.id]);
  until(game, () => game.world.missiles.length === 0);
  assert(a.health < MAX_HEALTH);
  a.health = 0;
  game.receive(a, { type: "missile" });
  game.tick();
  assertEquals(game.world.missiles.length, 0);
});

Deno.test("a missile isn't launched if its target is knocked out first", () => {
  const { game, ghost, target, aim } = haunted(90, 3);
  for (let i = 0; i < LOCK_TICKS; i++) {
    aim(0, fire);
    game.tick();
  }
  assertEquals(ghost.launching, LAUNCH_DELAY);
  target.health = 0;
  run(game, LAUNCH_DELAY + 1);
  assertEquals([ghost.launching, game.world.missiles.length], [0, 0]);
});

Deno.test("missiles start well away from every car, and still arrive", () => {
  for (let from = 0; from < LAP_LENGTH; from += 7) {
    for (const gap of [20, 45, 60]) {
      const { game, players: [a, b] } = startedRound();
      place(a, from);
      place(b, (from - gap + LAP_LENGTH) % LAP_LENGTH);
      // Behind, even across the start of the lap: the target's in the lead.
      b.distance = from - gap;
      // They'd blow up on those.
      game.world.walls = 0;
      game.receive(a, { type: "missile" });
      game.tick();
      const [m] = game.world.missiles;
      for (const { car } of [a, b]) {
        const distance = Math.hypot(car.x - m.x, car.y - m.y, car.z - m.z);
        // The camera can be right above those who are off the screen.
        const least = car === b.car && gap > MAX_IN_VIEW ? 5 : CLEARANCE;
        assert(
          distance >= least,
          `${distance} m, from ${from}, gap ${gap}`,
        );
      }
      until(game, () => game.world.missiles.length === 0);
    }
  }
  // Even at the very start of a straight, the target gets hit.
  const { game, players: [a] } = startedRound();
  place(a, 5);
  game.world.walls = 0;
  game.receive(a, { type: "missile" });
  game.tick();
  until(game, () => game.world.missiles.length === 0);
  assert(a.health < MAX_HEALTH);
});

Deno.test("missiles catch any car on a straight that isn't flat out", () => {
  const chase = (speed: number) => {
    const { game, players: [a] } = startedRound();
    let at = 60;
    const drive = () => {
      Object.assign(a.car, spawnCar());
      place(a, at += speed * DT);
      a.car.vz = speed;
    };
    drive();
    game.receive(a, { type: "missile" });
    game.tick();
    const [m] = game.world.missiles;
    let ticks = 0;
    while (at < 2 * STRAIGHT_HALF && game.world.missiles.length > 0) {
      drive();
      const { x, z } = m;
      game.tick();
      ticks++;
      if (game.world.missiles.length === 0) break;
      const flown = Math.hypot(m.x - x, m.z - z) / DT;
      assertAlmostEquals(flown, missileSpeed(), 1e-6);
    }
    return a.health < MAX_HEALTH ? ticks : Infinity;
  };
  const parked = chase(0);
  const slow = chase(TOP_SPEED / 2);
  assert(parked < slow && slow < Infinity, `${parked}, ${slow}`);
  assertEquals(chase(TOP_SPEED), Infinity);
});

Deno.test("each round shuffles the grid, filling it from the front", () => {
  const { game, players } = startedRound(5);
  const places = () =>
    players.map(({ car }) =>
      players.findIndex((_, slot) => {
        const { x, z } = gridSlot(slot, game.start);
        return Math.hypot(car.x - x, car.z - z) < 0.01;
      })
    );
  const orders = new Set<string>();
  for (let round = 0; round < 12; round++) {
    game.receive(players[0], { type: "reset" });
    game.tick();
    assertEquals(places().toSorted(), [0, 1, 2, 3, 4]);
    orders.add(places().join());
  }
  assert(orders.size > 3, `only ${orders.size} different orders`);
});

Deno.test("missiles launch at cars in the bends, but blow up on walls", () => {
  let blocked = 0;
  for (let along = 0; along < Math.PI * TURN_RADIUS; along += 2) {
    const isHit = (walls: number) => {
      const { game, ghost, target } = haunted(STRAIGHT_HALF * 2 + along);
      game.world.walls = walls;
      ghost.target = target.id;
      ghost.launching = 1;
      game.tick();
      assertEquals(ghost.launching, 0);
      until(game, () => game.world.missiles.length === 0);
      return target.health < MAX_HEALTH;
    };
    assert(isHit(0), `${along} m into the bend`);
    if (!isHit(ALL_WALLS)) blocked++;
  }
  assert(blocked > 0);
});

Deno.test("nobody can lock on until a while after they're knocked out", () => {
  const { game, players: [ghost, target] } = startedRound(3);
  run(game, 60);
  game.receive(ghost, { type: "kill" });
  game.tick();
  const wait = until(game, () => {
    place(target, 90);
    press(game, ghost, { ...IDLE, aim: { car: target.id, right: 0, up: 0 } });
    return ghost.lock > 0;
  });
  assert(Math.abs(wait - FIRST_COOLDOWN) <= 2, `${wait} ticks`);
});

Deno.test("nobody can lock on again until a while after their missile hits", () => {
  const h = haunted();
  launch(h);
  const { game, ghost, target, aim } = h;
  until(game, () => {
    aim(0, fire);
    // Survive the hit, to be aimed at again.
    target.health = MAX_HEALTH;
    if (game.world.missiles.length === 0) return true;
    assertEquals([ghost.target, ghost.lock, ghost.launching], [null, 0, 0]);
    return false;
  });
  // Holding fire all along.
  const wait = until(game, () => {
    aim(0, fire);
    return ghost.lock > 0;
  });
  assert(Math.abs(wait - COOLDOWN) <= 1, `${wait} ticks`);
});

Deno.test("the game stands still while the host has the menu open", () => {
  const { game, players: [host, other] } = startedRound(2, 1);
  const paused = () => game.snapshots()[0][1].paused;
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) game.tick();
    return JSON.stringify(game.world);
  };
  // Nobody else can do that.
  game.receive(other, { type: "pause", on: true });
  const before = run(1);
  assertEquals(paused(), false);
  assertNotEquals(run(5), before);

  game.receive(host, { type: "pause", on: true });
  assertEquals(paused(), true);
  // Inputs are still acknowledged, so that clients don't predict any further.
  const seq = host.received + 1;
  game.receive(host, { type: "input", seq, input: IDLE });
  const still = run(1);
  assertEquals(host.ack, seq);
  run(60);
  const { racers: _, ...world } = game.world;
  const { racers: __, ...then } = JSON.parse(still);
  assertEquals(JSON.parse(JSON.stringify(world)), then);
  assertEquals(
    game.players.map((p) => p.car),
    JSON.parse(still).racers
      .map((r: { car: unknown }) => r.car),
  );

  game.receive(host, { type: "pause", on: false });
  assertNotEquals(run(5), still);
  // It goes on if they leave, too.
  game.receive(host, { type: "pause", on: true });
  game.receive(other, { type: "pause", on: false });
  game.leave(host);
  assertEquals(paused(), false);
});

Deno.test("practice starts with a countdown too", () => {
  const game = new Game({ lobby: true, pickups: false });
  const player = game.join()!;
  game.play();
  assertEquals(game.round.phase, "waiting");
  assertEquals(game.world.locked, COUNTDOWN_TICKS);
  const { z } = player.car;
  let seq = 0;
  const drive = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const input = { ...IDLE, throttle: 1 };
      game.receive(player, { type: "input", seq: ++seq, input });
      game.tick();
    }
  };
  drive(COUNTDOWN_TICKS - 1);
  assert(Math.abs(player.car.z - z) < 0.1);
  drive(60);
  assert(Math.abs(player.car.z - z) > 2);
  // But not again for coming back after a fall.
  player.health = 0;
  const { spawned } = player;
  for (let i = 0; i < 300 && player.spawned === spawned; i++) game.tick();
  assert(player.spawned > spawned);
  assertEquals(game.world.locked, 0);
});

Deno.test("without death missiles, nobody who's out can lock on", () => {
  const { game, ghost, aim } = haunted();
  game.world.deathMissiles = false;
  for (let i = 0; i < FIRST_COOLDOWN + 3 * LOCK_TICKS; i++) {
    aim(0, fire);
    game.tick();
    assertEquals([ghost.lock, ghost.launching], [0, 0]);
  }
  assertEquals(game.world.missiles, []);
});

Deno.test("knocked-out bots fire missiles at whoever is left", () => {
  const { game, players: [person, ...bots] } = startedRound(1, 2);
  const seen = new Set<number>();
  bots[0].health = 0;
  for (let i = 0; i < 60 * 90; i++) {
    for (const p of [person, bots[1]]) {
      p.health = MAX_HEALTH;
      place(p, 60);
    }
    game.tick();
    for (const m of game.world.missiles) {
      seen.add(m.id);
      assertEquals(m.owner, bots[0].id);
    }
  }
  // Several, but never sooner than they're allowed to.
  const most = 60 * 90 / COOLDOWN;
  assert(seen.size >= 2 && seen.size <= most, `${seen.size} missiles`);
});

Deno.test("debug controls do nothing unless they're turned on", () => {
  const game = new Game({ pickups: false });
  const [a, b] = [game.join()!, game.join()!];
  game.tick();
  until(game, () => game.world.locked === 0);
  a.points = 2;
  for (const type of ["kill", "missile", "boom", "reset"] as const) {
    game.receive(a, { type });
    run(game, 5);
  }
  game.receive(a, { type: "weapon", weapon: "laser" });
  assertEquals(a.weapon, null);
  assertEquals([a.points, a.health, b.health], [2, MAX_HEALTH, MAX_HEALTH]);
  assertEquals([a.launching, game.world.missiles.length], [0, 0]);
  assertEquals(game.world.locked, 0);
  // Driving still works.
  press(game, a, { ...IDLE, throttle: 1 });
  game.tick();
  assertEquals(a.input.throttle, 1);
});

Deno.test("for testing, you can have any weapon, instead of your own", () => {
  const { game, shooter } = duel("shotgun");
  shooter.ammo = 1;
  shooter.reload = 9;
  for (const weapon of WEAPON_NAMES) {
    // Nobody holds that one.
    if (weapon === "bomb") continue;
    game.receive(shooter, { type: "weapon", weapon });
    const { ammo } = WEAPONS[weapon];
    assertEquals(
      [shooter.weapon, shooter.ammo, shooter.reload],
      [weapon, ammo, 0],
    );
  }
  shooter.weapon = null;
  shooter.health = 0;
  game.receive(shooter, { type: "weapon", weapon: "laser" });
  assertEquals(shooter.weapon, null);
});

/**
 * Accelerate from some point of the countdown, or after it, and maybe let go.
 * The other car is much too early.
 */
function start(pressAt: number, releaseAt = -Infinity) {
  const game = new Game({ pickups: false });
  const [a, b] = [game.join()!, game.join()!];
  game.tick();
  let boost = 0;
  // What the next tick will bring the countdown to. It's negative afterwards.
  let locked = game.world.locked;
  while (--locked > -90) {
    const on = locked <= pressAt && locked > releaseAt;
    press(game, a, { ...IDLE, throttle: Number(on) });
    press(game, b, {
      ...IDLE,
      throttle: 1,
    });
    game.tick();
    boost = Math.max(boost, a.boost);
  }
  assertEquals(a.boost, 0, "it wears off");
  return { boosted: boost > 0, ahead: a.car.vz - b.car.vz };
}

Deno.test("accelerating close to GO gives a boost, for a while", () => {
  for (const off of [-BOOST_WINDOW_TICKS, 0, BOOST_WINDOW_TICKS]) {
    const { boosted, ahead } = start(off);
    assert(boosted && ahead > 1, `${off} ticks off`);
  }
  for (const off of [-BOOST_WINDOW_TICKS - 1, BOOST_WINDOW_TICKS + 1, 60, 99]) {
    const { boosted, ahead } = start(off);
    assert(!boosted && ahead < 0.1, `${off} ticks off`);
  }
  assert(!start(8, 3).boosted, "let go before the start");
});

Deno.test("the boost pushes a car just as hard on oil, and sideways", () => {
  // Not many, as cars that are sideways turn meanwhile.
  const ticks = 3;
  /** Speed gained by it. */
  const gained = (change: { oiled?: number }, vx = 0) => {
    const [boosted, plain] = [BOOST_TICKS, 0].map((boost) => {
      const game = new Game({ minPlayers: Infinity, pickups: false });
      const p = game.join()!;
      Object.assign(p, change, { boost });
      p.car.vx = vx;
      for (let i = 0; i < ticks; i++) game.tick();
      return p.car.vz;
    });
    return boosted - plain;
  };
  const expected = BOOST_THRUST * ticks / 60;
  assertAlmostEquals(gained({}), expected, expected * 0.1);
  assertAlmostEquals(gained({ oiled: 99 }), expected, expected * 0.1);
  assertAlmostEquals(gained({}, 5), expected, expected * 0.1);
});

Deno.test("knocked-out bots bring their reticle in slowly, from off screen", () => {
  const { game, players: [person, ...bots] } = startedRound(1, 2);
  const [ghost, other] = bots;
  ghost.health = 0;
  const step = () => {
    for (const p of [person, other]) place(p, 90);
    game.tick();
  };
  const off = () => {
    const { right, up } = ghost.input.aim!;
    return Math.hypot(right, up);
  };
  until(game, () => {
    step();
    return !!ghost.input.aim;
  });
  assertEquals(ghost.cooldown, 0);
  assert(off() > AIM_FROM - 0.1, `${off()}`);
  let last = off();
  const ticks = until(game, () => {
    step();
    assert(Math.abs(off() - last) < 0.05, "no jumps");
    last = off();
    return ghost.lock > 0;
  });
  // It ticks twice each time.
  assert(ticks * 2 > 60 * 2, `${ticks * 2} ticks`);
});

Deno.test("knocked-out bots don't aim at their own team", () => {
  const { game, players: [person, ...bots] } = startedRound(1, 3);
  const [ghost, friend, enemy] = bots;
  game.teams = [0, 0];
  person.health = ghost.health = 0;
  person.team = enemy.team = 1;
  ghost.team = friend.team = 0;
  const targets = new Set<number>();
  for (let i = 0; i < 60 * 90; i++) {
    for (const p of [friend, enemy]) {
      place(p, 90);
      p.health = MAX_HEALTH;
    }
    game.tick();
    if (ghost.input.aim) targets.add(ghost.input.aim.car);
    for (const m of game.world.missiles) targets.add(m.target);
  }
  assertEquals([...targets], [enemy.id]);
});

Deno.test("knocked-out bots only aim at cars on the screen", () => {
  const { game, players: [person, ...bots] } = startedRound(1, 2);
  const [ghost, leader] = bots;
  ghost.health = 0;
  /** Until it has aimed at this many, or for long enough to be sure. */
  const aimedAt = (gap: number, enough = Infinity, seconds = 60) => {
    const targets = new Set<number>();
    for (let i = 0; i < 60 * seconds && targets.size < enough; i++) {
      place(leader, 200);
      place(person, 200 - gap);
      person.health = leader.health = MAX_HEALTH;
      game.tick();
      if (ghost.input.aim) targets.add(ghost.input.aim.car);
    }
    return targets;
  };
  // It picks at random, so give it time to pick them both.
  assertEquals(
    aimedAt(MAX_IN_VIEW - 5, 2, 60 * 10),
    new Set([person.id, leader.id]),
  );
  // Let go of whoever it had in its sights.
  for (let i = 0; i < 60 * 20; i++) {
    place(leader, 200);
    place(person, 200 - MAX_IN_VIEW - 5);
    game.tick();
  }
  assertEquals(aimedAt(MAX_IN_VIEW + 5), new Set([leader.id]));
});

Deno.test("nobody can lock on to a car that's far off the screen", () => {
  for (
    const [gap, locks] of [[MAX_IN_VIEW, true], [
      MAX_IN_VIEW + LOCK_LEEWAY + 5,
      false,
    ]] as const
  ) {
    const { game, ghost, target, other, aim } = haunted(90, 3);
    for (let i = 0; i < LOCK_TICKS; i++) {
      place(other, 90 + gap);
      place(target, 90);
      aim(0);
      game.tick();
    }
    assertEquals(ghost.target, locks ? target.id : null, `${gap} m`);
    assertEquals(ghost.lock > 0, locks);
  }
});

Deno.test("a launch is called off if the target leaves the screen", () => {
  for (const gap of [0, MAX_IN_VIEW + LOCK_LEEWAY + 5]) {
    const { game, ghost, target, other, aim } = haunted(90, 3);
    const hold = (gap: number) => {
      place(other, 90 + gap);
      place(target, 90);
      game.tick();
    };
    for (let i = 0; i < LOCK_TICKS + 5 && ghost.launching === 0; i++) {
      aim(0, fire);
      hold(0);
    }
    assert(ghost.launching > 0);
    let launched = false;
    for (let i = 0; i < 120; i++) {
      aim(0);
      hold(gap);
      launched ||= game.world.missiles.length > 0;
    }
    assertEquals(launched, gap === 0, `${gap} m`);
  }
});

Deno.test("bots lose track of where they are off the screen", () => {
  /** How much its steering varies while it's held in one place. */
  const wandering = (gap: number) => {
    const { game, players: [leader, bot] } = startedRound(1, 1);
    let least = 1, most = -1;
    for (let i = 0; i < 60 * 10; i++) {
      place(leader, 200);
      place(bot, 200 - gap);
      const { x, z, heading } = lineAt(200 - gap);
      Object.assign(bot.car, { x, z, heading });
      bot.weapon = "shotgun";
      game.tick();
      least = Math.min(least, bot.input.steer);
      most = Math.max(most, bot.input.steer);
      if (gap > MAX_IN_VIEW) assert(!bot.input.fire);
    }
    return most - least;
  };
  assert(wandering(MAX_IN_VIEW + 5) > wandering(MAX_IN_VIEW - 5) + 0.1);
});

Deno.test("bots get a boost in some of their starts, but not all", () => {
  const { game, players } = startedRound(1, 7);
  let good = 0;
  const rounds = 60;
  for (let i = 0; i < rounds; i++) {
    game.receive(players[0], { type: "reset" });
    game.tick();
    until(game, () => game.world.locked === 0);
    good += players.filter((p) => p.bot && p.boost > 0).length;
    game.tick();
  }
  const rate = good / rounds / 7;
  assertAlmostEquals(rate, GOOD_START_CHANCE, 0.1);
});

Deno.test("oil lands spot by spot along the road, but never beyond it", () => {
  const drop = (car: Partial<Player["car"]>) => {
    const { game, shooter } = duel("oil");
    Object.assign(shooter.car, car);
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    const landed = [game.world.slicks.length];
    until(game, () => {
      landed.push(game.world.slicks.length);
      return shooter.spilling === 0;
    });
    return { game, shooter, landed, slicks: game.world.slicks };
  };
  const { slicks, landed } = drop({ z: -40, vz: 30 });
  assertEquals([...new Set(landed)], [1, 2, 3, 4], "one at a time");
  const across = slicks.map((s) => s.x);
  const along = slicks.map((s) => s.z);
  assert(Math.max(...across) - Math.min(...across) > 1);
  assert(Math.max(...along) - Math.min(...along) > 8);
  assertEquals(new Set(slicks.map((s) => s.id)).size, 4);

  // Sliding backwards across the road, until behind them is over the edge.
  const back = { x: -TURN_RADIUS - 4, heading: Math.PI / 2, vx: -12 };
  const few = drop({ z: STRAIGHT_HALF - 50, ...back }).slicks;
  assert(few.length > 0 && few.length < 4, `${few.length} spots`);
  assert(few.every((s) => isOverRoad(s.x, s.z)));
});

Deno.test("nobody slips on their own oil for a moment, but others do", () => {
  const { game, shooter, target } = duel("oil");
  // So small and slow that the oil lands right under it.
  shooter.car.size = RULE_LIMITS.size[0] / 100;
  press(game, shooter, fire);
  game.tick();
  press(game, shooter, IDLE);
  const [{ x, z }] = game.world.slicks;
  assert(Math.hypot(x - shooter.car.x, z - shooter.car.z) < SLICK_RADIUS);
  Object.assign(target.car, { x, z: z - SLICK_RADIUS + 0.1 });
  game.tick();
  assert(target.oiled > 0);
  target.car.z = 30;
  run(game, SLICK_FRESH_TICKS - 5);
  assertEquals(shooter.oiled, 0);
  run(game, 5);
  assert(shooter.oiled > 0);
});

Deno.test("a wreck stops dropping oil", () => {
  const { game, shooter } = duel("oil");
  press(game, shooter, fire);
  game.tick();
  shooter.health = 0;
  run(game, 60);
  assertEquals(game.world.slicks.length, 1);
});

Deno.test("bullets set off the first mine in their way", () => {
  // Nobody in the way, and a straight with room for it.
  const shoot = (away: number, { blocked = false, arming = 0, y = 0 } = {}) => {
    const { game, shooter, target } = duel("machinegun");
    Object.assign(shooter.car, { y, z: -45 });
    target.car.z = blocked ? -35 : -60;
    const mine = (id: number, away: number) => ({
      id,
      x: shooter.car.x,
      z: shooter.car.z + away,
      arming,
    });
    game.world.mines = [mine(1, away), mine(2, away + 12)];
    press(game, shooter, fire);
    game.tick();
    return game.world.mines.map((m) => m.id);
  };
  assertEquals(shoot(GUN_RANGE / 2), [2]);
  assertEquals(shoot(GUN_RANGE - 5), [2]);
  assertEquals(shoot(GUN_RANGE + 6), [1, 2], "out of range");
  assertEquals(shoot(30, { blocked: true }), [1, 2], "behind a car");
  assertEquals(shoot(30, { arming: 99 }), [1, 2], "not armed yet");
  assertEquals(shoot(30, { y: 3 }), [1, 2], "from the air");
});

Deno.test("shotguns, flames and missiles set off mines too", () => {
  const survives = (weapon: Weapon, ahead: number, arming = 0) => {
    const { game, shooter, target } = duel(weapon);
    target.car.z = shooter.car.z + 60;
    const { x, z } = shooter.car;
    game.world.mines = [{ id: 1, x, z: z + ahead, arming }];
    press(game, shooter, fire);
    game.tick();
    return game.world.mines.length > 0;
  };
  assert(!survives("shotgun", 5));
  assert(!survives("shotgun", -5));
  assert(survives("shotgun", 12), "too far away");
  assert(survives("shotgun", 5, 99), "not armed yet");
  assert(!survives("flamethrower", -7));
  assert(survives("flamethrower", 7), "in front");
  assert(survives("flamethrower", -7, 99), "not armed yet");

  const h = haunted();
  launch(h);
  const { x, z } = h.target.car;
  // Beside the car, too far away for it to drive over.
  h.game.world.mines = [{ id: 1, x: x + 3, z, arming: 0 }];
  until(h.game, () => h.game.world.missiles.length === 0);
  assertEquals(h.game.world.mines.length, 0);
});

Deno.test("mortar shells set off mines near where they land", () => {
  const land = (off: number, arming = 0) => {
    const { game, shooter, target } = duel("mortar");
    target.car.z = -60;
    press(game, shooter, fire);
    game.tick();
    press(game, shooter, IDLE);
    const [shell] = game.world.shells;
    // Find out where it lands from a copy of it, then put a mine near there.
    const other = duel("mortar").game;
    other.world.shells = [{ ...shell }];
    other.world.racers.forEach((r) => r.car.z = -60);
    let z = 0;
    until(other, () => {
      z = other.world.shells[0]?.z ?? z;
      return other.world.shells.length === 0;
    });
    game.world.mines = [{ id: 1, x: shell.x, z: z + off, arming }];
    until(game, () => game.world.shells.length === 0);
    return game.world.mines.length === 0;
  };
  assert(land(3), "close");
  assert(!land(12), "too far away");
  assert(!land(3, 999), "not armed yet");
});

Deno.test("flamethrowers set oil alight, which then burns away sooner", () => {
  const { game, shooter, target } = duel("flamethrower");
  target.car.z = 40;
  const slick = (id: number, z: number) => ({
    id,
    x: shooter.car.x,
    z,
    ticks: 1200,
    fresh: 0,
    burning: false,
  });
  const { z } = shooter.car;
  game.world.slicks = [slick(1, z - 6), slick(2, z + 10), slick(3, z - 25)];
  press(game, shooter, fire);
  game.tick();
  press(game, shooter, IDLE);
  assertEquals(game.world.slicks.map((s) => s.burning), [true, false, false]);
  run(game, 240);
  assertEquals(game.world.slicks.map((s) => s.id), [2, 3]);
});

Deno.test("walled in ends only leave gaps beside the straights", () => {
  let ever = 0, always = ALL_WALLS;
  for (let i = 0; i < 40; i++) {
    const game = new Game();
    game.endWalls = true;
    game.join();
    game.join();
    game.tick();
    ever |= game.world.walls;
    always &= game.world.walls;
  }
  assertEquals([ever, always], [ALL_WALLS, END_WALLS]);
  // At each end, two beside the straights and one between them can go.
  const others = WALLS.filter((_, i) => !isStanding(END_WALLS, i));
  assertEquals(others.length, 6);
  for (const { z1, z2 } of others) {
    assertEquals([Math.abs(z1), z2], [STRAIGHT_HALF, z1]);
  }
});

Deno.test("boxes only have weapons that are allowed", () => {
  const taken = (banned: Weapon[]) => {
    const game = new Game({ lobby: true });
    const host = game.join()!;
    for (const weapon of banned) {
      game.receive(host, { type: "allow", weapon, on: false });
    }
    game.receive(host, { type: "start" });
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      host.weapon = null;
      const [box] = game.pickups;
      if (!box) break;
      Object.assign(host.car, spawnCar(), { x: box.x, y: box.y, z: box.z });
      game.tick();
      if (host.weapon) seen.add(host.weapon);
      run(game, 10);
    }
    return [...seen].sort();
  };
  const [first, second, ...others] = WEAPON_NAMES;
  assertEquals(taken(others), [first, second].sort());
  assertEquals(taken([...WEAPON_NAMES]), []);
});

Deno.test("walls change each round, but not during one", () => {
  const { game } = startedRound(2, 1);
  const seen = new Set<number>();
  for (let i = 0; i < 20; i++) {
    game.receive(game.players[0], { type: "reset" });
    game.tick();
    const { walls } = game.world;
    seen.add(walls);
    run(game, 30);
    assertEquals(game.world.walls, walls);
  }
  assert(seen.size > 15, `${seen.size} different`);
  // Every wall is sometimes there and sometimes not.
  let ever = 0, always = ALL_WALLS;
  for (const walls of seen) [ever, always] = [ever | walls, always & walls];
  assertEquals([ever, always], [ALL_WALLS, 0]);
});

Deno.test("without a wall, cars go over the edge and bullets go on", () => {
  const attempt = (walls: number) => {
    const { game, shooter, target } = duel("machinegun");
    game.world.walls = walls;
    target.car.z = -60;
    // Facing out of the end of the yard.
    Object.assign(shooter.car, { x: -5, z: STRAIGHT_HALF + 10, heading: 0 });
    const { distance } = castRay(game.world, shooter);
    shooter.car.vz = 20;
    let out = false;
    for (let i = 0; i < 150; i++) {
      game.tick();
      out ||= isOut(shooter.car);
    }
    return { distance, out };
  };
  assertAlmostEquals(attempt(ALL_WALLS).distance, YARD_DEPTH - 10, 0.01);
  assertEquals(attempt(ALL_WALLS).out, false);
  assertEquals(attempt(0), { distance: GUN_RANGE, out: true });
});

Deno.test("machineguns turn a little to aim at cars", () => {
  const { game, shooter, target } = duel("machinegun");
  const degrees = () => {
    const { heading } = shooter.car;
    return (aimGun(game.world, shooter) - heading) * 180 / Math.PI;
  };
  const at = (angle: number) => {
    const turn = angle * Math.PI / 180;
    target.car.x = shooter.car.x + Math.sin(turn) * 50;
    target.car.z = shooter.car.z + Math.cos(turn) * 50;
  };
  for (const angle of [-3, 0, 3]) {
    at(angle);
    assertAlmostEquals(degrees(), angle, 1e-6);
  }
  at(6);
  assertEquals(degrees(), 0, "too far to the side");

  // It's enough to hit someone the gun would otherwise miss.
  at(3);
  assertEquals(castRay(game.world, shooter).target, null);
  press(game, shooter, fire);
  run(game, 5);
  assert(target.health < MAX_HEALTH);
  target.health = 0;
  assertEquals(degrees(), 0, "not at wrecks");
});

Deno.test("machineguns aim at mines they can reach, but not through walls", () => {
  const { game, shooter, target } = duel("machinegun");
  target.car.z = -60;
  const angleTo = (away: number, arming = 0) => {
    const turn = 3 * Math.PI / 180;
    const x = shooter.car.x + Math.sin(turn) * away;
    const z = shooter.car.z + Math.cos(turn) * away;
    game.world.mines = [{ id: 1, x, z, arming }];
    return (aimGun(game.world, shooter) - shooter.car.heading) * 180 / Math.PI;
  };
  assertAlmostEquals(angleTo(GUN_RANGE - 5), 3, 1e-6);
  assertAlmostEquals(angleTo(GUN_RANGE / 2), 3, 1e-6);
  assertEquals(angleTo(GUN_RANGE + 5), 0);
  assertEquals(angleTo(GUN_RANGE / 2, 10), 0);
  // Cars come first, even if a mine is nearer to straight ahead.
  const turn = -3.5 * Math.PI / 180;
  target.car.x = shooter.car.x + Math.sin(turn) * 50;
  target.car.z = shooter.car.z + Math.cos(turn) * 50;
  assertAlmostEquals(angleTo(GUN_RANGE / 2), -3.5, 1e-6);
  target.car.z = -60;
  angleTo(GUN_RANGE / 2);
  press(game, shooter, fire);
  run(game, 10);
  assertEquals(game.world.mines.length, 0);

  // Aiming across the gap, at a car behind the inner wall.
  const from = { x: 0, y: 0, z: STRAIGHT_HALF - 20, heading: 0 };
  Object.assign(target.car, { x: 1, z: STRAIGHT_HALF + 5 });
  game.world.walls = ALL_WALLS;
  assertEquals(aimGun(game.world, shooter, from), 0);
  game.world.walls = 0;
  assert(aimGun(game.world, shooter, from) > 0);
});

Deno.test("a flashbang stops missiles following anyone while it lasts", () => {
  // Whether it turns towards a car that moves aside.
  const chase = (flash: boolean) => {
    const h = haunted(110);
    launch(h);
    const { game, target } = h;
    const [missile] = game.world.missiles;
    if (flash) {
      arm(target, "flashbang");
      press(game, target, fire);
      game.tick();
      press(game, target, IDLE);
      assert(missile.blind > 0);
    }
    target.car.x += 4;
    const { heading, y } = missile;
    run(game, 20);
    return { game, missile, turned: missile.heading !== heading, y };
  };
  assert(chase(false).turned);
  const { game, missile, turned, y } = chase(true);
  assert(!turned);
  assertEquals(missile.y, y, "it keeps its height");

  // Then it finds them again.
  assertEquals(game.world.missiles, [missile]);
  missile.blind = 1;
  const { heading } = missile;
  run(game, 5);
  assert(missile.heading !== heading);
});

Deno.test("on the mountain, cars have to stay closer together", () => {
  const wharf = { inView: MAX_IN_VIEW, behind: MAX_BEHIND };
  /** Whether they're out, this far behind somebody else. */
  const isOutAt = (track: TrackName, gap: number) => {
    const game = new Game({ minPlayers: 2, pickups: false });
    game.world.track = track;
    const [leader, last] = [game.join()!, game.join()!];
    game.tick();
    while (game.world.locked > 0) game.tick();
    const from = progressAt(leader.car.x, leader.car.z);
    for (const [p, at] of [[leader, from], [last, from - gap]] as const) {
      Object.assign(p.car, spawnCar(), centreline(at), {
        heading: headingAt(at),
      });
      p.distance = at;
    }
    game.tick();
    return !isAlive(last);
  };
  useTrack("mountain");
  const mountain = { inView: MAX_IN_VIEW, behind: MAX_BEHIND };
  // Everyone has to be in view from the start.
  const grid = Array.from(
    { length: MAX_PLAYERS },
    (_, id) => gridSlot(id),
  ).map(({ x, z }) => progressAt(x, z));
  const length = Math.max(...grid) - Math.min(...grid);
  try {
    assert(length < mountain.inView, `${length} m`);
    assert(mountain.inView < wharf.inView);
    assert(mountain.behind < wharf.behind);
    const gap = (mountain.behind + wharf.behind) / 2;
    assert(isOutAt("mountain", gap));
    assert(!isOutAt("mountain", mountain.behind - 5));
    assert(!isOutAt("wharf", gap));
  } finally {
    useTrack("wharf");
  }
});
