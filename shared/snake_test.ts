import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { lightFuse } from "./bomb.ts";
import { CAR_WIDTH } from "./body.ts";
import { IDLE, type Input, spawnCar, TOP_SPEED } from "./sim.ts";
import {
  bodyAt,
  launchSnake,
  SNAKE_LENGTH,
  SNAKE_RADIUS,
  snakeSpeed,
} from "./snake.ts";
import {
  isOverRoad,
  LAP_LENGTH,
  MAX_PLAYERS,
  progressAt,
  TRACK_NAMES,
  TURN_RADIUS,
} from "./track.ts";
import { explode, giveWeapon, type Weapon } from "./weapons.ts";
import { MAX_HEALTH, RULE_LIMITS, stepWorld, type World } from "./world.ts";

/** Plenty of time to pass a car. */
const PASSING_TICKS = 12 * 60;

const fire: Input = { ...IDLE, fire: true };
const gas: Input = { ...IDLE, throttle: 1 };

/** Cars on the first straight: one with a snake, and others ahead of it. */
function lineUp(...ahead: number[]) {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const [p, ...others] = [0, ...ahead].map((z) => {
    const player = game.join()!;
    Object.assign(player.car, { x: -TURN_RADIUS, z: -150 + z, heading: 0 });
    return player;
  });
  giveWeapon(p, "snake");
  p.reload = 0;
  return { game, p, others };
}

function press(game: Game, p: Player, input: Input) {
  game.receive(p, { type: "input", seq: p.received + 1, input });
}

function release(game: Game, p: Player) {
  press(game, p, fire);
  game.tick();
  press(game, p, IDLE);
  assertEquals([p.weapon, game.world.snakes.length], [null, 1]);
  return game.world.snakes[0];
}

Deno.test("the snake is two thirds as wide as a car", () => {
  assertAlmostEquals(2 * SNAKE_RADIUS, CAR_WIDTH * 2 / 3, 1e-6);
});

Deno.test("the snake hurts a car once, shoves it aside and passes it", () => {
  for (const speed of [0, TOP_SPEED]) {
    for (const size of RULE_LIMITS.size.map((percent) => percent / 100)) {
      const { game, p, others: [target] } = lineUp(30);
      target.car.size = size;
      p.car.vz = target.car.vz = speed;
      const snake = release(game, p);
      let bites = 0, moved = 0;
      while (snake.age < PASSING_TICKS) {
        if (speed > 0) press(game, target, gas);
        game.tick();
        const { effects } = game.snapshots()[0][1];
        bites += effects.filter((e) => e.kind === "bite").length;
        moved = Math.max(moved, Math.abs(target.car.x + TURN_RADIUS));
        const { x, z } = target.car;
        if (snake.progress - SNAKE_LENGTH > progressAt(x, z) + 5) break;
      }
      const what = `at ${speed} m/s, size ${size}`;
      assert(snake.age < PASSING_TICKS, `never passed it ${what}`);
      assertEquals(bites, 1, what);
      assert(target.health < MAX_HEALTH, what);
      assert(moved > 1, `${moved} m ${what}`);
      assertEquals(p.health, MAX_HEALTH);
    }
  }
});

Deno.test("the snake goes from one car to the next", () => {
  const { game, p, others } = lineUp(30, 80, 130);
  others.forEach(({ car }, i) => car.x += [-4, 4, -2][i]);
  release(game, p);
  for (let i = 0; i < 60 * 5; i++) game.tick();
  for (const { health } of others) assert(health < MAX_HEALTH);
  assertEquals(p.health, MAX_HEALTH);
});

Deno.test("the snake goes after whoever fired it, if they overtake it", () => {
  const { game, p } = lineUp();
  const snake = release(game, p);
  for (let i = 0; i < 60; i++) game.tick();
  assert(snake.isClear);
  assertEquals(p.health, MAX_HEALTH);
  p.car.z = snake.z + 20;
  p.car.x += 3;
  for (let i = 0; i < 60; i++) game.tick();
  assert(p.health < MAX_HEALTH);
});

for (const track of TRACK_NAMES) {
  Deno.test(`the snake gets away from whoever fired it on the ${track}`, () => {
    const game = new Game({
      ...{ minPlayers: Infinity, pickups: false, botsOnly: true },
      random: () => 0.5,
    });
    game.world.track = track;
    const bot = game.addBot()!;
    for (let i = 0; i < 8 * 60; i++) game.tick();
    // From all over the lap, so before and in all kinds of bends.
    for (let shot = 0; shot < 15; shot++) {
      game.world.snakes = [];
      launchSnake(game.world, bot, []);
      const [snake] = game.world.snakes;
      const from = bot.distance;
      const gaps = [1, 2, 3, 4].map(() => {
        for (let i = 0; i < 60; i++) game.tick();
        return snake.travelled - (bot.distance - from);
      });
      const what = `${gaps} m after each second, from ${from}`;
      // Its tail is soon clear of the car too, and stays clear.
      assert(gaps.slice(1).every((gap) => gap > SNAKE_LENGTH), what);
      assert(gaps[3] > gaps[1], what);
      assertEquals(bot.health, MAX_HEALTH);
    }
  });
}

Deno.test("the snake is faster than whoever fired it, with any boost", () => {
  const { game, p } = lineUp();
  const speed = 1.1 * snakeSpeed();
  p.car.vz = speed;
  const snake = release(game, p);
  for (let i = 0; i < 90; i++) {
    p.car.vz = speed;
    game.tick();
    assert(snake.speed > p.car.vz, `${snake.speed}, ${p.car.vz}`);
  }
});

Deno.test("the snake stays on the road, lap after lap", () => {
  const { game, p } = lineUp();
  const snake = release(game, p);
  let fastest = 0;
  while (snake.travelled < 2.5 * LAP_LENGTH) {
    if (snake.travelled > SNAKE_LENGTH) {
      for (let s = 0; s <= SNAKE_LENGTH; s++) {
        const { x, z } = bodyAt(snake, s);
        assert(isOverRoad(x, z), `${x}, ${z}`);
      }
      fastest = Math.max(fastest, snake.speed);
    }
    game.tick();
    assert(snake.age < 60 * 120);
  }
  assert(fastest >= snakeSpeed() - 1e-6);
  assertEquals(game.world.snakes, [snake]);
});

Deno.test("the snake hurts a car again when it's back round", () => {
  const { game, p, others: [target] } = lineUp(30);
  const snake = release(game, p);
  let bites = 0;
  while (snake.travelled < 1.5 * LAP_LENGTH) {
    game.tick();
    bites += game.snapshots()[0][1].effects.filter((e) =>
      e.kind === "bite" && e.id % MAX_PLAYERS === target.id
    ).length;
  }
  assertEquals(bites, 2);
});

Deno.test("the snake is gone by the next round", () => {
  const game = new Game({ pickups: false, debug: true });
  const [p] = [game.join()!, game.join()!];
  game.tick();
  while (game.world.locked > 0) game.tick();
  giveWeapon(p, "snake");
  p.reload = 0;
  release(game, p);
  game.receive(p, { type: "reset" });
  game.tick();
  assertEquals(game.world.snakes, []);
});

Deno.test("the snake survives being sent as JSON", () => {
  const { game, p } = lineUp(40);
  release(game, p);
  for (let i = 0; i < 20; i++) game.tick();
  const copy: World = JSON.parse(JSON.stringify(game.world));
  for (let i = 0; i < 120; i++) {
    stepWorld(game.world);
    stepWorld(copy);
  }
  assertEquals(copy.snakes, game.world.snakes);
  assertEquals(
    copy.racers.map((r) => r.car),
    game.world.racers.map((r) => r.car),
  );
});

Deno.test("one hit from any weapon kills the snake", () => {
  /** Whether it's killed, lying this far ahead of a car that fires this. */
  const kills = (weapon: Weapon, ahead: number, aside = 0) => {
    const { game, p, others: [target] } = lineUp(30);
    const snake = release(game, p);
    for (let i = 0; i < 60; i++) game.tick();
    // Hold it still, with the middle of its body in front of the gun.
    const { x, z } = bodyAt(snake, SNAKE_LENGTH / 2);
    snake.speed = 0;
    Object.assign(target.car, spawnCar(), { x: TURN_RADIUS, y: 0, z: 0 });
    Object.assign(p.car, spawnCar(), {
      ...{ x: x + aside, y: 0, z: z - ahead, heading: 0 },
    });
    giveWeapon(p, weapon);
    p.reload = 0;
    p.input = { ...fire };
    for (let i = 0; i < 200; i++) {
      snake.speed = 0;
      const splats = stepWorld(game.world).filter((e) => e.kind === "splat");
      if (splats.length === 0) continue;
      assertEquals([splats.length, game.world.snakes.length], [1, 0]);
      return true;
    }
    return false;
  };
  assert(kills("machinegun", 20));
  assert(kills("shotgun", 9));
  assert(kills("laser", 40));
  assert(kills("flamethrower", -8));
  assert(!kills("machinegun", 20, 9));
});

Deno.test("explosions kill the snake, but only from close by", () => {
  for (const [away, left] of [[2, 0], [30, 1]]) {
    const { game, p } = lineUp();
    const snake = release(game, p);
    for (let i = 0; i < 60; i++) game.tick();
    const { x, z } = bodyAt(snake, SNAKE_LENGTH / 2);
    explode(game.world, { id: -1, x: x + away, y: 0, z });
    stepWorld(game.world);
    assertEquals(game.world.snakes.length, left, `${away} m`);
  }
});

Deno.test("the snake steals the bomb off a car, and blows up itself", () => {
  const { game, p, others: [target] } = lineUp(30);
  const snake = release(game, p);
  lightFuse(target);
  for (let i = 0; i < 120 && snake.fuse === 0; i++) game.tick();
  assert(snake.fuse > 0);
  assertEquals(target.fuse, 0);
  // Nobody is near by the time that it goes off.
  Object.assign(target.car, { x: TURN_RADIUS, y: 0, z: 0 });
  const left = snake.fuse;
  const kinds: string[] = [];
  let ticks = 0;
  while (game.world.snakes.length > 0) {
    kinds.push(...stepWorld(game.world).map((e) => e.kind));
    assert(++ticks <= left, "never went off");
  }
  assertEquals(ticks, left);
  assertEquals(kinds.filter((k) => k === "boom" || k === "splat"), [
    "splat",
    "boom",
  ]);
});

Deno.test("shooting a snake that is a bomb sets it off", () => {
  const { game, p } = lineUp();
  const snake = release(game, p);
  for (let i = 0; i < 60; i++) game.tick();
  Object.assign(snake, { fuse: 300, isHit: true });
  const kinds = stepWorld(game.world).map((e) => e.kind);
  assert(kinds.includes("boom") && kinds.includes("splat"));
  assertEquals(game.world.snakes, []);
});
