import { assert, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { uprightness } from "./body.ts";
import { type Car, isOut } from "./sim.ts";
import {
  headingAt,
  isOverRoad,
  placeAt,
  progressAt,
  STRAIGHT_HALF,
  surfaceAt,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  useTrack,
} from "./track.ts";
import { IDLE_TICKS, LAUNCH_HEIGHT, REACT_TICKS } from "./quadcopter.ts";
import { giveWeapon, WEAPONS } from "./weapons.ts";
import { RULE_LIMITS } from "./world.ts";

const SIZES = [1, ...RULE_LIMITS.size.map((percent) => percent / 100)];
/** On a straight, clear of the side lanes and the arch. */
const START = { x: -TURN_RADIUS, z: 130 };

/** Leave a car to itself for some seconds, with or without a quadcopter. */
function leave(change: Partial<Car>, hasOne = true, seconds = 4) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  Object.assign(p.car, START, change);
  if (hasOne) giveWeapon(p, "quadcopter");
  for (let i = 0; i < seconds * 60 && !isOut(p.car); i++) game.tick();
  return { ...p, used: WEAPONS.quadcopter.ammo - p.ammo };
}

/** The most that idling uses in some seconds. */
const idled = (seconds: number) => Math.ceil(seconds * 60 / IDLE_TICKS);

Deno.test("a quadcopter turns cars of any size the right way up", () => {
  for (const size of SIZES) {
    for (const roll of [Math.PI, Math.PI / 2, -2.5]) {
      const { car, used } = leave({ size, roll, y: 0.3 * size }, true, 2.5);
      assert(uprightness(car) > 0.95, `${roll} at size ${size}`);
      assert(used > 0 && used < WEAPONS.quadcopter.ammo);
    }
  }
});

Deno.test("a quadcopter lets a car tumble for a moment first", () => {
  const roll = 2;
  const tumble = (hasOne: boolean, ticks: number) =>
    leave({ y: 3, roll, rollRate: 3 }, hasOne, ticks / 60).car;
  const early = REACT_TICKS - 1;
  assertEquals(tumble(true, early), tumble(false, early));
  const late = REACT_TICKS + 5;
  assert(uprightness(tumble(true, late)) > uprightness(tumble(false, late)));
});

Deno.test("a quadcopter stops cars from sliding off the road", () => {
  for (const size of SIZES) {
    for (const vx of [-20, 20]) {
      assert(isOut(leave({ size, vx }, false).car));
      const { car, used } = leave({ size, vx });
      assert(!isOut(car), `${vx} m/s at size ${size}`);
      assert(Math.abs(car.x - START.x) < TRACK_HALF_WIDTH);
      assert(uprightness(car) > 0.95);
      assert(used > 0);
    }
  }
});

Deno.test("a quadcopter pulls back a car that hangs over the edge", () => {
  for (const size of SIZES) {
    // Fast and close enough to go past it, whatever the rotors do.
    const x = START.x - TRACK_HALF_WIDTH + 2.5;
    const { car } = leave({ size, x, vx: -22 });
    assert(!isOut(car), `size ${size}`);
    assert(uprightness(car) > 0.98, `${uprightness(car)} at size ${size}`);
  }
});

/** How far a car is from facing down the track, in radians. */
function astray({ x, z, heading }: Car) {
  const off = heading - headingAt(progressAt(x, z));
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
}

Deno.test("a quadcopter points cars that face the wrong way down the track", () => {
  const ahead = headingAt(progressAt(START.x, START.z));
  for (const size of SIZES) {
    for (const turned of [Math.PI, -2.2, 2.2]) {
      for (const change of [{}, { roll: Math.PI, y: 0.3 * size }, { y: 4 }]) {
        const start = { size, heading: ahead + turned, ...change };
        const what = `${turned} ${JSON.stringify(change)} at size ${size}`;
        const { car, used } = leave(start);
        assert(astray(car) < 0.4, `${astray(car)}: ${what}`);
        assert(uprightness(car) > 0.95, what);
        assert(used < WEAPONS.quadcopter.ammo, what);
      }
    }
  }
});

Deno.test("a quadcopter also turns cars round where the tires grip", () => {
  const game = new Game({ lobby: true, pickups: false });
  const p = game.join()!;
  game.receive(p, { type: "track", track: "mountain" });
  game.receive(p, { type: "start" });
  game.world.locked = 0;
  const { x, y, z } = placeAt({ progress: 60, aside: 0 });
  Object.assign(p.car, { x, y, z, heading: headingAt(60) + Math.PI });
  assertEquals(surfaceAt(x, z)?.material, "asphalt");
  giveWeapon(p, "quadcopter");
  for (let i = 0; i < 150; i++) game.tick();
  const left = astray(p.car);
  useTrack("wharf");
  assert(left < 0.4, `${left}`);
  assert(p.ammo > 0);
});

Deno.test("a quadcopter leaves cars alone that only slide at an angle", () => {
  const ahead = headingAt(progressAt(START.x, START.z));
  const { car, used } = leave({ heading: ahead + 1.2 });
  assert(astray(car) > 1);
  assert(used <= idled(4));
});

Deno.test("firing a quadcopter also lands the car facing down the track", () => {
  const ahead = headingAt(progressAt(START.x, START.z));
  for (const size of SIZES) {
    for (const turned of [0.8, -2, Math.PI]) {
      const { car } = fire({ size, heading: ahead + turned });
      assert(astray(car) < 0.4, `${astray(car)}: ${turned} at size ${size}`);
      assert(uprightness(car) > 0.9, `${turned} at size ${size}`);
    }
  }
});

Deno.test("a quadcopter saves its battery when all is well", () => {
  // Along the road, even right next to the edge, and into a wall.
  const nearEdge = START.x - TRACK_HALF_WIDTH + 1.5;
  for (
    const change of [
      {},
      { z: -100, vz: 40 },
      { x: nearEdge, z: -100, vz: 20 },
      { z: STRAIGHT_HALF, vz: 20 },
    ]
  ) assert(leave(change).used <= idled(4), JSON.stringify(change));
});

Deno.test("a quadcopter is gone once it's out of battery", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  giveWeapon(p, "quadcopter");
  p.ammo = 5;
  Object.assign(p.car, START, { roll: Math.PI, y: 0.3 });
  for (let i = 0; i < 60; i++) game.tick();
  assertEquals(p.weapon, null);
  assert(uprightness(p.car) < 0);
});

/** Just enough to work for one more tick, before it fires. */
const NEARLY_EMPTY = 3;

/** Fire a quadcopter once, and see how it goes until it's gone. */
function fire(change: Partial<Car>, ammo: number = WEAPONS.quadcopter.ammo) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const p = game.join()!;
  giveWeapon(p, "quadcopter");
  Object.assign(p, { reload: 0, ammo });
  Object.assign(p.car, START, change);
  const from = p.car.y;
  const input = { ...p.input, fire: true };
  game.receive(p, { type: "input", seq: 1, input });
  game.tick();
  assertEquals(p.ammo, 0);
  let height = 0;
  let ticks = 0;
  for (; p.weapon && ticks < 600; ticks++) {
    game.tick();
    height = Math.max(height, p.car.y - from);
  }
  assert(ticks < 600);
  return { car: p.car, height };
}

Deno.test("firing a quadcopter throws the car up, and lands it upright", () => {
  for (const size of SIZES) {
    for (
      const change of [
        {},
        { vz: 30 },
        { roll: Math.PI, y: 0.1 * size },
        { y: 3, vy: -8, roll: 2, rollRate: 3 },
      ]
    ) {
      for (const ammo of [WEAPONS.quadcopter.ammo, NEARLY_EMPTY]) {
        const { car, height } = fire({ size, ...change }, ammo);
        const what = `${JSON.stringify(change)} at size ${size}`;
        const ideal = LAUNCH_HEIGHT * size;
        assert(Math.abs(height - ideal) < 0.25 * ideal, `${height}: ${what}`);
        assert(uprightness(car) > 0.9, `${uprightness(car)}: ${what}`);
      }
    }
  }
});

Deno.test("firing a quadcopter past the edge still brings the car back", () => {
  const x = START.x - TRACK_HALF_WIDTH - 1.5;
  for (const size of SIZES) {
    for (const vy of [0, -8]) {
      const { car } = fire({ size, x, vx: -3, vy });
      assert(!isOut(car) && isOverRoad(car.x, car.z), `${vy} at size ${size}`);
      assert(uprightness(car) > 0.9, `${vy} at size ${size}`);
    }
  }
});

Deno.test("a quadcopter that's never needed doesn't last for ever", () => {
  const { weapon } = leave(
    {},
    true,
    WEAPONS.quadcopter.ammo * IDLE_TICKS / 60 + 2,
  );
  assertEquals(weapon, null);
});
