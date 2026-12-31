import { assert, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { Pickups } from "../server/pickups.ts";
import { FUSE_TICKS, PASSED_TICKS } from "./bomb.ts";
import { spawnCar } from "./sim.ts";
import { STRAIGHT_HALF, TURN_RADIUS } from "./track.ts";
import { giveWeapon } from "./weapons.ts";
import { isAlive, MAX_HEALTH, stepWorld } from "./world.ts";

function put(p: Player, z: number, vz = 0) {
  Object.assign(p.car, spawnCar(), { x: -TURN_RADIUS, y: 0, z, vz });
  p.car.heading = 0;
}

/** Cars in a row down the straight, 30 m apart. */
function cars(count = 2) {
  const game = new Game({ minPlayers: Infinity, pickups: false, debug: true });
  const players = Array.from({ length: count }, () => game.join()!);
  players.forEach((p, i) => put(p, i * 30));
  return { game, players };
}

Deno.test("a bomb blows up once its fuse has burnt, and hurts who is near", () => {
  const { game, players: [a, near, far] } = cars(3);
  giveWeapon(a, "mortar");
  giveWeapon(a, "bomb");
  assertEquals([a.fuse, a.weapon], [FUSE_TICKS, "mortar"]);
  for (let i = 1; i < FUSE_TICKS; i++) game.tick();
  assertEquals([a.fuse, a.health], [1, MAX_HEALTH]);
  put(near, a.car.z + 4.5);
  const effects = stepWorld(game.world);
  assertEquals(effects.map((e) => e.kind), ["boom"]);
  assertEquals(a.fuse, 0);
  assert(a.health < near.health && near.health < MAX_HEALTH);
  assertEquals(far.health, MAX_HEALTH);
  assert(a.car.vy > 5 && isAlive(a));
});

Deno.test("touching another car passes a bomb on, with what's left of it", () => {
  const { game, players: [a, b] } = cars();
  giveWeapon(a, "bomb");
  for (let i = 0; i < 100; i++) game.tick();
  const left = a.fuse;
  put(a, b.car.z - 3);
  game.tick();
  assertEquals([a.fuse, b.fuse], [0, left - 1]);
  // Not straight back, though they still touch.
  for (let i = 1; i < PASSED_TICKS; i++) {
    put(a, b.car.z - 3);
    game.tick();
    assertEquals(a.fuse, 0);
  }
  put(a, b.car.z - 3);
  game.tick();
  put(a, b.car.z - 3);
  game.tick();
  assert(a.fuse > 0 && b.fuse === 0);
});

Deno.test("a bomb can't be passed to a wreck, and goes out in the sea", () => {
  const { game, players: [a, b] } = cars();
  giveWeapon(a, "bomb");
  b.health = 0;
  put(a, b.car.z - 3);
  stepWorld(game.world);
  assert(a.fuse > 0 && b.fuse === 0);
  a.health = 0;
  stepWorld(game.world);
  assertEquals(a.fuse, 0);
});

Deno.test("nobody who is a bomb finds another", () => {
  const pickups = new Pickups(() => 0);
  const { players: [p] } = cars(1);
  p.fuse = 5;
  pickups.ban(
    ["mortar", "machinegun", "flamethrower", "oil", "flashbang"],
  );
  for (let i = 0; i < 50; i++) {
    pickups.reset();
    p.weapon = null;
    const [box] = pickups.available;
    Object.assign(p.car, { x: box.x, y: 0, z: box.z });
    pickups.tick([p]);
    assert(p.weapon);
    assertEquals(p.fuse, 5);
  }
});

Deno.test("a bot that's a bomb drives into someone", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const bot = game.addBot()!;
  const other = game.join()!;
  put(bot, -STRAIGHT_HALF / 2);
  put(other, -STRAIGHT_HALF / 2 + 35);
  // Well away from the middle of the road, where it would drive otherwise.
  other.car.x -= 5;
  giveWeapon(bot, "bomb");
  for (let i = 0; i < FUSE_TICKS / 2 && bot.fuse > 0; i++) game.tick();
  assert(other.fuse > 0);
});
