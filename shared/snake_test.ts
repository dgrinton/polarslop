import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game, type Player } from "../server/game.ts";
import { CAR_WIDTH } from "./body.ts";
import { IDLE, type Input, TOP_SPEED } from "./sim.ts";
import {
  bodyAt,
  SNAKE_LENGTH,
  SNAKE_RADIUS,
  SNAKE_SPEED,
  SNAKE_TICKS,
} from "./snake.ts";
import { isOverRoad, progressAt, TURN_RADIUS } from "./track.ts";
import { giveWeapon } from "./weapons.ts";
import { MAX_HEALTH, RULE_LIMITS, stepWorld, type World } from "./world.ts";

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
      while (snake.age < SNAKE_TICKS - 1) {
        if (speed > 0) press(game, target, gas);
        game.tick();
        const { effects } = game.snapshots()[0][1];
        bites += effects.filter((e) => e.kind === "bite").length;
        moved = Math.max(moved, Math.abs(target.car.x + TURN_RADIUS));
        const { x, z } = target.car;
        if (snake.progress - SNAKE_LENGTH > progressAt(x, z) + 5) break;
      }
      const what = `at ${speed} m/s, size ${size}`;
      assert(snake.age < SNAKE_TICKS - 1, `never passed it ${what}`);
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

Deno.test("the snake stays on the road all the way, and then it's gone", () => {
  const { game, p } = lineUp();
  const snake = release(game, p);
  let fastest = 0, furthest = 0;
  while (game.world.snakes.length > 0) {
    if (snake.travelled > SNAKE_LENGTH) {
      for (let s = 0; s <= SNAKE_LENGTH; s++) {
        const { x, z } = bodyAt(snake, s);
        assert(isOverRoad(x, z), `${x}, ${z}`);
      }
      fastest = Math.max(fastest, snake.speed);
    }
    furthest = snake.travelled;
    game.tick();
    assert(snake.age <= SNAKE_TICKS);
  }
  assert(fastest >= SNAKE_SPEED - 1e-6);
  assert(furthest > 400, `${furthest} m`);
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
