import { assert, assertEquals } from "@std/assert";
import { MAX_HEALTH, MAX_IN_VIEW } from "../shared/world.ts";
import { BLINK_DISTANCE } from "../shared/blink.ts";
import {
  FLAME_RANGE,
  giveWeapon,
  GUN_RANGE,
  MORTAR_MAX_RANGE,
  MORTAR_MIN_RANGE,
  SHOTGUN_RANGE,
  type Weapon,
} from "../shared/weapons.ts";
import { STRAIGHT_HALF, TURN_RADIUS } from "../shared/track.ts";
import { Game, type Player } from "./game.ts";
import { judgeShot } from "./gunner.ts";

/** How far ahead another car has to be. Negative is behind. */
const PLACES: [Weapon, number][] = [
  ["machinegun", GUN_RANGE / 2],
  ["mortar", (MORTAR_MIN_RANGE + MORTAR_MAX_RANGE) / 2],
  ["shotgun", SHOTGUN_RANGE * 0.7],
  ["flamethrower", -FLAME_RANGE * 0.7],
  ["laser", MAX_IN_VIEW - 5],
  ["mine", -15],
  ["oil", -15],
  ["blink", BLINK_DISTANCE],
  ["snake", 20],
  ["ball", -15],
];

/** A bot with a weapon, and another car that is always as far ahead of it. */
function pair(weapon: Weapon, ahead: number, teams: [number, number] | null) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const [bot, other] = [game.addBot()!, game.addBot()!];
  if (teams) [bot.team, other.team] = teams;
  const put = (p: Player, z: number) => {
    Object.assign(p.car, { x: -TURN_RADIUS, z, heading: 0, vx: 0, vz: 0 });
    p.health = MAX_HEALTH;
    p.weapon = null;
  };
  const hold = () => {
    put(bot, 0);
    put(other, ahead);
    giveWeapon(bot, weapon);
  };
  hold();
  return { game, bot, other, hold };
}

Deno.test("bots fire at opponents, but not at team mates", () => {
  for (const [weapon, ahead] of PLACES) {
    for (
      const [teams, fires] of [[null, true], [[0, 1], true], [
        [1, 1],
        false,
      ]] as const
    ) {
      const { game, bot, hold } = pair(weapon, ahead, teams && [...teams]);
      assertEquals(judgeShot(game.world, bot), fires ? "good" : "bad", weapon);
      let fired = false;
      for (let i = 0; i < 300; i++) {
        hold();
        game.tick();
        fired ||= bot.input.fire;
      }
      assertEquals(fired, fires, `${weapon}, teams ${teams}`);
    }
  }
});

Deno.test("bots don't waste shots, but get rid of a useless weapon", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const bot = game.addBot()!;
  giveWeapon(bot, "machinegun");
  assertEquals(judgeShot(game.world, bot), null);
  for (let i = 0; i < 60 * 5; i++) {
    game.tick();
    assert(!bot.input.fire);
  }
  for (let i = 0; i < 60 * 60 && bot.weapon; i++) game.tick();
  assertEquals(bot.weapon, null);
});

Deno.test("bots blink to catch up, sooner than just to get ahead", () => {
  /** How long a bot holds on to it, this far behind the other car. */
  const wait = (behind: number, heading = 0) => {
    const { game, bot, other } = pair("blink", behind, null);
    let ticks = 0;
    while (bot.weapon && ticks < 60 * 8) {
      Object.assign(bot.car, { x: -TURN_RADIUS, z: 0, heading });
      Object.assign(other.car, { x: -TURN_RADIUS, z: behind });
      game.tick();
      ticks++;
    }
    return ticks;
  };
  const average = (behind: number) => {
    const waits = Array.from({ length: 20 }, () => wait(behind));
    return waits.reduce((a, b) => a + b) / waits.length;
  };
  const leading = average(-BLINK_DISTANCE);
  assert(leading < 60 * 8);
  // Whether it's about to be off the screen, or is already.
  for (const behind of [MAX_IN_VIEW - 2, MAX_IN_VIEW + 10]) {
    assert(average(behind) < leading / 2, `${behind} m behind`);
  }
  // Not back the way it came.
  assertEquals(wait(MAX_IN_VIEW - 2, Math.PI), 60 * 8);
});

Deno.test("bots use the push of a flamethrower where it gets them ahead", () => {
  /** Whether a bot fires it with this other car about, and how soon. */
  const wait = (
    ahead: number,
    place: { z?: number; heading?: number; vz?: number } = {},
    teams: [number, number] | null = null,
  ) => {
    const { game, bot, other } = pair("flamethrower", ahead, teams);
    const at = { x: -TURN_RADIUS, z: 0, heading: 0, vx: 0, vz: 20, ...place };
    for (let ticks = 0; ticks < 60 * 8; ticks++) {
      Object.assign(bot.car, at);
      Object.assign(other.car, { x: -TURN_RADIUS, z: at.z + ahead });
      bot.health = other.health = MAX_HEALTH;
      game.tick();
      if (bot.input.fire) return ticks;
    }
    return Infinity;
  };
  const average = (ahead: number) => {
    const waits = Array.from({ length: 20 }, () => wait(ahead));
    return waits.reduce((a, b) => a + b) / waits.length;
  };
  const leading = average(-FLAME_RANGE * 3);
  assert(leading < 60 * 8);
  // Whether it's about to be off the screen, or is already.
  for (const ahead of [MAX_IN_VIEW - 2, MAX_IN_VIEW + 10]) {
    assert(average(ahead) < leading / 2, `${ahead} m behind`);
  }
  const far = MAX_IN_VIEW - 2;
  // Not when it's about to brake, or would be pushed the wrong way.
  assertEquals(wait(-far, { z: STRAIGHT_HALF - 25 }), Infinity);
  assertEquals(wait(far, { heading: Math.PI, vz: -20 }), Infinity);
  assertEquals(wait(far, { heading: Math.PI / 2 }), Infinity);
  // Nor onto a team mate.
  assertEquals(wait(-FLAME_RANGE * 0.7, {}, [1, 1]), Infinity);
});
