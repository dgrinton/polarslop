import { assert, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { Pickups } from "../server/pickups.ts";
import {
  CROUCH_TICKS,
  FAVE_HEIGHT,
  isStandingStill,
  LAST_LOOK,
  LEG_REACH,
  MAX_FAVES,
  STANDING_TICKS,
  STOMP_RADIUS,
  timeToLand,
} from "./fave.ts";
import { CAR_WIDTH } from "./body.ts";
import {
  BUMPER_OFFSET,
  BUMPER_RADIUS,
  CAR_HEIGHT,
  CAR_RADIUS,
  IDLE,
  type Input,
  spawnCar,
  TOP_SPEED,
} from "./sim.ts";
import { STRAIGHT_HALF, TURN_RADIUS } from "./track.ts";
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
  const { x, y, z } = fave;
  run(game, STANDING_TICKS - 1);
  assertEquals(game.world.faves, [fave]);
  assertEquals([fave.x, fave.y, fave.z], [x, y, z]);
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
    assert(isStandingStill(fave), "landed");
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
  assert(isStandingStill(fave), "landed");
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
  assert(
    fave.z - target.car.z >= BUMPER_OFFSET + BUMPER_RADIUS + LEG_REACH - 1e-6,
  );
});

Deno.test("Fave is only as wide as its feet, so cars can pass close by", () => {
  const passes = (gap: number) => {
    const { game, shooter, target } = pair();
    const { fave } = throwFave(game, shooter);
    const aside = CAR_WIDTH / 2 + LEG_REACH + gap;
    Object.assign(target.car, spawnCar(), {
      ...{ x: fave.x + aside, y: 0, z: fave.z - 8, vz: 20 },
    });
    run(game, 40);
    return target.car.z > fave.z && Math.abs(target.car.vx) < 0.5;
  };
  assert(passes(0.05));
  assert(!passes(-0.6));
});

Deno.test("a standing Fave is still there in the next round", () => {
  const game = new Game({ pickups: false, debug: true });
  const [a, b] = [game.join()!, game.join()!];
  game.tick();
  while (game.world.locked > 0) game.tick();
  giveWeapon(a, "fave");
  a.reload = 0;
  const { fave } = throwFave(game, a);
  assert(isStandingStill(fave));
  // Away from any start, as those get cleared.
  Object.assign(fave, { x: TURN_RADIUS, y: 0, z: STRAIGHT_HALF / 2 });
  const { number } = game.rounds;
  b.health = 0;
  for (let i = 0; i < 60 * 20 && game.rounds.number === number; i++) {
    game.tick();
  }
  assert(game.rounds.number > number, "next round");
  assertEquals(game.world.faves, [fave]);
  // It waits for the countdown.
  const { ticks } = fave;
  assert(game.world.locked > 1);
  game.tick();
  assertEquals(fave.ticks, ticks);
  // Starting all over clears the road.
  game.receive(a, { type: "reset" });
  game.tick();
  assertEquals(game.world.faves, []);
});

Deno.test("there are never too many Faves", () => {
  const { game: practice, shooter } = pair();
  for (let i = 0; i < MAX_FAVES + 2; i++) {
    giveWeapon(shooter, "fave");
    shooter.reload = 0;
    shooter.input = { ...fire };
    stepWorld(practice.world);
  }
  assertEquals(practice.world.faves.length, MAX_FAVES);
});

Deno.test("Fave falls into the sea if it misses the road", () => {
  const { game, shooter, target } = pair();
  press(game, shooter, fire);
  game.tick();
  const [fave] = game.world.faves;
  while (!fave.isJumping) game.tick();
  fave.target = null;
  Object.assign(fave, { x: 0, y: 5, z: 0, vx: 0, vz: 0, vy: 0 });
  let stomps = 0;
  for (let i = 0; i < 180; i++) {
    stomps += stepWorld(game.world).filter((e) => e.kind === "stomp").length;
  }
  assertEquals([game.world.faves, stomps], [[], 0]);
  assertEquals(target.health, MAX_HEALTH);
});

Deno.test("any weapon or explosion takes down a Fave that stands there", () => {
  /** Whether it breaks, this far ahead of a car that fires this. */
  const breaks = (weapon: Weapon, ahead: number, aside = 0) => {
    const { game, shooter, target } = pair();
    const { fave } = throwFave(game, shooter);
    // Out of the way.
    Object.assign(target.car, spawnCar(), { x: TURN_RADIUS, y: 0, z: 0 });
    Object.assign(shooter.car, spawnCar(), {
      ...{ x: fave.x + aside, y: 0, z: fave.z - ahead, heading: 0 },
    });
    giveWeapon(shooter, weapon);
    shooter.reload = 0;
    shooter.input = { ...fire };
    for (let i = 0; i < 200; i++) {
      const effects = stepWorld(game.world);
      if (weapon === "snake") shooter.input = { ...IDLE };
      if (effects.some((e) => e.kind === "break")) {
        assertEquals(game.world.faves.includes(fave), false);
        return true;
      }
    }
    return false;
  };
  for (
    const [weapon, ahead] of [
      ["machinegun", 40],
      ["flamethrower", -8],
      ["shotgun", 6],
      ["laser", 60],
      ["mortar", 34],
      ["snake", 40],
    ] as const
  ) assert(breaks(weapon, ahead), weapon);
  assert(!breaks("machinegun", 40, 8));
  assert(!breaks("flamethrower", 8));
});

Deno.test("Fave comes down on another one that stands there", () => {
  const { game, shooter } = pair();
  const { fave } = throwFave(game, shooter);
  const above = {
    ...{ ...fave, id: -1, breakId: -2, stompId: -3 },
    ...{ y: 1, vy: -10, isJumping: true },
  };
  game.world.faves.push(above);
  for (let i = 0; i < 10; i++) stepWorld(game.world);
  assertEquals(game.world.faves, [above]);
  assert(isStandingStill(above));
});

Deno.test("iron balls bounce off Fave too", () => {
  const { game, shooter } = pair();
  const { fave } = throwFave(game, shooter);
  const { x, z } = fave;
  game.world.balls = [
    { id: -1, x, y: 0, z: z - 8, vx: 0, vy: 0, vz: 15, size: 1.2 },
  ];
  for (let i = 0; i < 60; i++) stepWorld(game.world);
  assert(game.world.balls[0].vz < 0);
});

Deno.test("bots drive round a Fave that stands in their way", () => {
  for (const aside of [-3, -1, 0, 1, 3]) {
    const { game, shooter } = pair();
    const { fave } = throwFave(game, shooter);
    for (const p of [...game.players]) game.leave(p);
    const bot = game.addBot()!;
    Object.assign(bot.car, { x: -TURN_RADIUS, z: -60, vz: 20 });
    Object.assign(fave, { x: -TURN_RADIUS + aside, y: 0, z: 20 });
    game.world.faves = [fave];
    let ticks = 0;
    while (bot.car.z < 40 && ticks < 60 * 8) {
      game.tick();
      ticks++;
    }
    assert(ticks < 60 * 6, `${ticks} ticks, ${aside} m aside`);
  }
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
