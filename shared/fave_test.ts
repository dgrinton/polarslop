import { assert, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { Pickups } from "../server/pickups.ts";
import {
  CROUCH_TICKS,
  FAVE_HEIGHT,
  LAST_LOOK,
  LEG_REACH,
  REST_TICKS,
  STOMP_RADIUS,
  timeToLand,
} from "./fave.ts";
import { CAR_HEIGHT, CAR_RADIUS, IDLE, type Input, TOP_SPEED } from "./sim.ts";
import { TURN_RADIUS } from "./track.ts";
import { giveWeapon, type Weapon, WEAPON_NAMES } from "./weapons.ts";
import { MAX_HEALTH, stepWorld, type World } from "./world.ts";

const fire: Input = { ...IDLE, fire: true };
const gas: Input = { ...IDLE, throttle: 1 };

/** Two cars on the first straight, the second this far ahead, without rounds. */
function pair(ahead = 30) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const shooter = game.join()!;
  const target = game.join()!;
  Object.assign(shooter.car, { x: -TURN_RADIUS, z: 0 });
  Object.assign(target.car, { x: -TURN_RADIUS, z: ahead });
  // Or the one at the front couldn't be the leader.
  shooter.distance = 0;
  target.distance = ahead;
  giveWeapon(shooter, "fave");
  shooter.reload = 0;
  return { game, shooter, target };
}

function press(game: Game, p: Player, input: Input) {
  game.receive(p, { type: "input", seq: p.received + 1, input });
}

function run(game: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) game.tick();
}

/** Fire, and tick until it has come down. Returns the ticks that took. */
function throwFave(game: Game, shooter: Player) {
  press(game, shooter, fire);
  game.tick();
  press(game, shooter, IDLE);
  const [fave] = game.world.faves;
  assert(fave);
  let ticks = 1;
  while (fave.rider !== null || fave.isJumping) {
    game.tick();
    ticks++;
    assert(ticks < 600, "never came down");
  }
  return { fave, ticks };
}

Deno.test("Fave is about three cars tall", () => {
  assertEquals(FAVE_HEIGHT, 3 * CAR_HEIGHT);
});

Deno.test("fired, Fave crouches on the roof, roars, then jumps on the leader", () => {
  const { game, shooter, target } = pair();
  press(game, shooter, fire);
  game.tick();
  const [fave] = game.world.faves;
  assert(fave);
  assertEquals(shooter.weapon, null);
  // It has been on the roof for a tick already.
  assertEquals([fave.rider, fave.crouch], [shooter.id, CROUCH_TICKS - 1]);
  assertEquals(
    game.snapshots()[0][1].effects.map((e) => e.kind),
    ["roar"],
  );
  // It rides along until it jumps.
  press(game, shooter, gas);
  run(game, CROUCH_TICKS - 2);
  assert(!fave.isJumping && fave.x === shooter.car.x);
  assert(fave.y > shooter.car.y + 1, "on the roof");
  game.tick();
  assert(fave.isJumping && fave.vy > 0);
  assertEquals([fave.rider, fave.target], [null, target.id]);
  while (fave.isJumping) game.tick();
  assert(Math.hypot(fave.x - target.car.x, fave.z - target.car.z) < 2);
  assert(target.health < MAX_HEALTH, "hurt");
  assert(target.car.vy > 3, "thrown");
  assertEquals(shooter.health, MAX_HEALTH);
  const { effects } = game.snapshots()[0][1];
  assertEquals(effects.map((e) => e.kind), ["stomp"]);
  // It stands there for a while, and then it's gone.
  assertEquals(fave.rest, REST_TICKS);
  run(game, REST_TICKS - 1);
  assertEquals(game.world.faves, [fave]);
  game.tick();
  assertEquals(game.world.faves, []);
});

Deno.test("Fave lands on a leader who keeps their speed up, even flat out", () => {
  for (const throttle of [1, 0.5]) {
    const { game, shooter, target } = pair();
    target.car.vz = TOP_SPEED;
    press(game, shooter, fire);
    game.tick();
    const [fave] = game.world.faves;
    for (let i = 0; i < 600 && (fave.rider !== null || fave.isJumping); i++) {
      press(game, target, { ...gas, throttle });
      game.tick();
    }
    assert(fave.rest > 0, "landed");
    const missed = Math.hypot(fave.x - target.car.x, fave.z - target.car.z);
    assert(missed < 3, `missed by ${missed} m with throttle ${throttle}`);
    assert(target.health < MAX_HEALTH, `unhurt with throttle ${throttle}`);
  }
});

Deno.test("a leader who brakes and swerves at the last moment gets away", () => {
  const { game, shooter, target } = pair(40);
  target.car.vz = 30;
  press(game, shooter, fire);
  game.tick();
  const [fave] = game.world.faves;
  for (let i = 0; i < 600 && (fave.rider !== null || fave.isJumping); i++) {
    // Once it has stopped following, which is when the mark on the road stops moving.
    const isLate = fave.isJumping && timeToLand(fave) < LAST_LOOK;
    const dodge = { ...IDLE, throttle: -1, steer: -1 };
    press(game, target, isLate ? dodge : { ...gas, throttle: 0.6 });
    game.tick();
  }
  assert(fave.rest > 0, "landed");
  const missed = Math.hypot(fave.x - target.car.x, fave.z - target.car.z);
  assert(missed > STOMP_RADIUS, `missed by only ${missed} m`);
  assertEquals(target.health, MAX_HEALTH);
});

Deno.test("Fave only hurts cars right under where it comes down", () => {
  const { game, shooter, target } = pair();
  const bystander = game.join()!;
  Object.assign(bystander.car, {
    x: target.car.x + STOMP_RADIUS + CAR_RADIUS + 0.5,
    z: target.car.z,
  });
  bystander.distance = 1;
  throwFave(game, shooter);
  assert(target.health < MAX_HEALTH);
  assertEquals(bystander.health, MAX_HEALTH);
  assertEquals(bystander.car.vy, 0);
});

Deno.test("with nobody else about, Fave jumps off ahead of the car", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  Object.assign(p.car, { x: -TURN_RADIUS, z: 0 });
  giveWeapon(p, "fave");
  p.reload = 0;
  const { fave } = throwFave(game, p);
  assert(fave.z > p.car.z + 10, `${fave.z}`);
  assertEquals(p.health, MAX_HEALTH);
});

Deno.test("cars bounce off Fave's legs while it stands there", () => {
  const { game, shooter, target } = pair();
  const { fave } = throwFave(game, shooter);
  Object.assign(target.car, {
    x: fave.x,
    z: fave.z - 8,
    y: 0,
    vx: 0,
    vy: 0,
    vz: 20,
    pitch: 0,
    roll: 0,
  });
  run(game, 30);
  assert(target.car.vz < 0, `${target.car.vz}`);
  assert(fave.z - target.car.z >= CAR_RADIUS + LEG_REACH - 1e-6);
});

Deno.test("Fave survives being sent as JSON", () => {
  const { game, shooter } = pair();
  press(game, shooter, fire);
  game.tick();
  const copy: World = JSON.parse(JSON.stringify(game.world));
  for (let i = 0; i < CROUCH_TICKS + 60; i++) {
    stepWorld(game.world);
    stepWorld(copy);
  }
  assert(game.world.faves[0].isJumping);
  assertEquals(copy.faves, game.world.faves);
});

Deno.test("Fave is in the pickups like any other weapon", () => {
  const pickups = new Pickups(() => Math.random());
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  const found = new Set<Weapon>();
  for (let i = 0; i < 300; i++) {
    pickups.reset();
    p.weapon = null;
    const [box] = pickups.available;
    Object.assign(p.car, { x: box.x, y: 0, z: box.z });
    pickups.tick([p]);
    if (p.weapon) found.add(p.weapon);
    if (p.fuse > 0) found.add("bomb");
    p.fuse = 0;
  }
  assert(found.has("fave"));
  assertEquals(found.size, WEAPON_NAMES.length);
});
