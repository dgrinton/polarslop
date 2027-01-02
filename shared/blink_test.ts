import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Prediction } from "../client/prediction.ts";
import { Game, type Player } from "../server/game.ts";
import {
  BLINK_DISTANCE,
  blinkHits,
  BLINKING_TICKS,
  blinkTo,
  DIRECT_HIT,
} from "./blink.ts";
import { CAR_LENGTH } from "./body.ts";
import {
  CAR_RADIUS,
  IDLE,
  type Input,
  overlapOf,
  SUNK_Y,
  touchedWalls,
} from "./sim.ts";
import { STRAIGHT_HALF, TURN_RADIUS, YARD_DEPTH } from "./track.ts";
import { giveWeapon } from "./weapons.ts";
import { MAX_HEALTH, stepWorld, type World } from "./world.ts";

const fire: Input = { ...IDLE, fire: true };

function press(game: Game, p: Player, input: Input) {
  game.receive(p, { type: "input", seq: p.received + 1, input });
}

/** A car about to blink, and another this far ahead and to its left. */
function pair(ahead: number, aside = 0) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const [p, other] = [game.join()!, game.join()!];
  Object.assign(p.car, { x: -TURN_RADIUS, z: 0, heading: 0 });
  Object.assign(other.car, { x: -TURN_RADIUS + aside, z: ahead, heading: 0 });
  giveWeapon(p, "blink");
  p.reload = 0;
  return { game, p, other };
}

function blinkOnce(game: Game, p: Player) {
  press(game, p, fire);
  game.tick();
  press(game, p, IDLE);
  return game.snapshots()[0][1].effects;
}

Deno.test("blinking moves a car forwards at once, and keeps its speed", () => {
  const { game, p } = pair(100);
  p.car.heading = 0.3;
  const effects = blinkOnce(game, p);
  const { x, z, vx, vz } = p.car;
  assertAlmostEquals(x, -TURN_RADIUS + Math.sin(0.3) * BLINK_DISTANCE, 0.01);
  assertAlmostEquals(z, Math.cos(0.3) * BLINK_DISTANCE, 0.01);
  assertAlmostEquals(Math.hypot(vx, vz), 0, 0.1);
  assertEquals(p.weapon, null);
  assertEquals(effects.map((e) => e.kind), ["blink"]);
});

Deno.test("blinking counts as having driven there", () => {
  const { game, p } = pair(100);
  game.tick();
  const { distance } = p;
  blinkOnce(game, p);
  assertAlmostEquals(p.distance, distance + BLINK_DISTANCE, 0.1);
});

Deno.test("blinking onto a car blows it up, but nobody else", () => {
  const reach = DIRECT_HIT * CAR_LENGTH;
  const near = reach - 0.1;
  for (const off of [-near, 0, near]) {
    const { game, p, other } = pair(BLINK_DISTANCE + off);
    const third = game.join()!;
    Object.assign(third.car, {
      x: -TURN_RADIUS + reach + 0.5,
      z: BLINK_DISTANCE,
    });
    const effects = blinkOnce(game, p);
    assertEquals(effects.map((e) => e.kind), ["blink", "boom"]);
    assertEquals(new Set(effects.map((e) => e.id)).size, 2);
    assert(other.car.vy > 5 && other.health < MAX_HEALTH);
    for (const { car, health } of [p, third]) {
      assert(car.vy < 1);
      assertEquals(health, MAX_HEALTH);
    }
  }
});

Deno.test("a car that's only in the way is moved aside, unharmed", () => {
  for (const [ahead, aside] of [[2, 0.3], [-2.2, -0.3], [1.3, 1.3]]) {
    // Out of reach of the blast, but then it gets in the way.
    const { game, p, other } = pair(100, aside);
    assertEquals(blinkHits(game.world, p), []);
    blinkOnce(game, p);
    const z = other.car.z = BLINK_DISTANCE + ahead;
    assert(overlapOf(p.car, other.car), "not all at once");
    for (let i = 0; i < BLINKING_TICKS; i++) game.tick();
    assertEquals(p.blinking, 0);
    assertEquals(overlapOf(p.car, other.car), null);
    assert(Math.sign(other.car.x + TURN_RADIUS) === Math.sign(aside));
    assertAlmostEquals(other.car.z, z, 0.1);
    // Whoever blinked isn't pushed back.
    assertAlmostEquals(p.car.x, -TURN_RADIUS, 0.01);
    assertAlmostEquals(p.car.z, BLINK_DISTANCE, 0.01);
    assertEquals(other.health, MAX_HEALTH);
  }
});

Deno.test("blinking stops in front of a wall", () => {
  const { game, p } = pair(100);
  const wall = STRAIGHT_HALF + YARD_DEPTH;
  // Ending up just too close to it, or inside.
  for (const past of [-CAR_RADIUS + 0.2, 0.2, 1]) {
    for (const heading of [0, 0.3]) {
      const z = wall + past - Math.cos(heading) * BLINK_DISTANCE;
      const x = -Math.sin(heading) * BLINK_DISTANCE;
      Object.assign(p.car, { x, z, heading });
      const to = blinkTo(game.world, p.car);
      assertAlmostEquals(to.z, wall - CAR_RADIUS, 0.1);
      assertEquals(
        touchedWalls({ ...p.car, ...to }, game.world.walls, -0.01),
        [],
      );
    }
  }
  // Along a wall, it isn't held back.
  Object.assign(p.car, {
    x: -BLINK_DISTANCE,
    z: wall - CAR_RADIUS,
    heading: Math.PI / 2 - 0.02,
  });
  assertAlmostEquals(blinkTo(game.world, p.car).x, 0, 0.1);
});

Deno.test("blinking doesn't bring back a car that has fallen", () => {
  const { game, p } = pair(100);
  // Beside the road, facing it.
  Object.assign(p.car, { x: 0, z: 0, y: -2, heading: -Math.PI / 2 });
  assertEquals(blinkTo(game.world, p.car).y, -2);
  p.car.y = -0.5;
  Object.assign(p.car, { x: -2 });
  assertEquals(blinkTo(game.world, p.car).y, 0);
  p.car.y = SUNK_Y;
  assertEquals(blinkTo(game.world, p.car).y, SUNK_Y);
});

Deno.test("blinking survives being sent as JSON", () => {
  const { game, p } = pair(BLINK_DISTANCE + 2, 0.3);
  blinkOnce(game, p);
  const copy: World = JSON.parse(JSON.stringify(game.world));
  for (let i = 0; i < BLINKING_TICKS + 10; i++) {
    stepWorld(game.world);
    stepWorld(copy);
  }
  assertEquals(
    copy.racers.map((r) => r.car),
    game.world.racers.map((r) => r.car),
  );
});

Deno.test("everyone sees a car blink, rather than slide there", () => {
  for (const isOwn of [true, false]) {
    const { game, p, other } = pair(100);
    const view = new Prediction(isOwn ? p.id : other.id);
    const update = () => {
      const [, snapshot] = game.snapshots()
        .find(([to]) => to.id === view.id)!;
      view.receive(JSON.parse(JSON.stringify(snapshot)), 0.5);
    };
    update();
    view.tick(IDLE);
    view.teleported.clear();
    const { z } = p.car;
    if (isOwn) view.tick(fire);
    else {
      press(game, p, fire);
      game.tick();
      update();
    }
    assert(view.teleported.has(p.id));
    const shown = view.pose(p.id, 0.5).z;
    assertAlmostEquals(shown, z + BLINK_DISTANCE, 0.1);
    assertEquals(view.takeEffects().map((e) => e.kind), ["blink"]);
    if (!isOwn) continue;
    // Replaying it isn't another jump.
    view.teleported.clear();
    update();
    assertEquals([...view.teleported], []);
    assertAlmostEquals(view.pose(p.id, 0.5).z, shown, 0.1);
    assertEquals(view.takeEffects(), []);
  }
});
