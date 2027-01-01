import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { dropBall } from "./ball.ts";
import { CAR_WIDTH } from "./body.ts";
import { FAVE_HEIGHT, launchFave } from "./fave.ts";
import {
  edgesAt,
  FACE_DEPTH,
  LODGE,
  PASS,
  PASS_PICKUPS,
  PASS_STARTS,
  ROADWORKS,
  VALLEY,
} from "./mountain.ts";
import {
  IDLE,
  isAirborne,
  isFlipped,
  isOut,
  spawnCar,
  stepCar,
} from "./sim.ts";
import { launchSnake, SNAKE_LENGTH } from "./snake.ts";
import { groundBelow } from "./wharf.ts";
import {
  besideTrack,
  headingAt,
  heightAbove,
  LAP_LENGTH,
  MAX_PLAYERS,
  nearestRoad,
  placeAt,
  STARTS,
  surfaceAt,
  useTrack,
  wallAlong,
} from "./track.ts";
import { castRay, giveWeapon, type Weapon } from "./weapons.ts";
import { isAlive, type Racer } from "./world.ts";

/** Halfway up the steepest climb, and down the steepest descent. */
const slopeAt = (progress: number) => PASS.heightAt(progress).slope;
const places = Array.from({ length: Math.floor(PASS.length) }, (_, i) => i);
/** Where the road stays straight for long enough to shoot along it. */
const straights = places.filter((p) => PASS.toBend(p) > 35);
const STEEP_UP = straights.reduce((a, b) => slopeAt(b) > slopeAt(a) ? b : a);
const STEEP_DOWN = straights.reduce((a, b) => slopeAt(b) < slopeAt(a) ? b : a);

/** Tests share the track in use, so leave the usual one behind. */
function onMountain(name: string, test: () => void) {
  Deno.test(name, () => {
    useTrack("mountain");
    try {
      test();
    } finally {
      useTrack("wharf");
    }
  });
}

function newGame(players: number) {
  const game = new Game({
    minPlayers: Infinity,
    pickups: false,
    random: () => 0.5,
  });
  game.world.track = "mountain";
  useTrack("mountain");
  for (let i = 0; i < players; i++) game.join();
  return game;
}

function put(racer: Racer, progress: number, aside = 0) {
  const pitch = -Math.atan(slopeAt(progress));
  Object.assign(racer.car, spawnCar(), {
    ...placeAt({ progress, aside }),
    heading: headingAt(progress),
    pitch,
  });
  racer.distance = progress;
}

onMountain("the mountain's road is where its guide line is", () => {
  assertEquals(LAP_LENGTH, PASS.length);
  for (let progress = 0; progress < LAP_LENGTH; progress += 5) {
    const { left, right } = edgesAt(progress);
    for (const aside of [0.1 - left.to, 0, right.to - 0.1]) {
      const { x, y, z } = placeAt({ progress, aside });
      assertAlmostEquals(surfaceAt(x, z)!.y, y, 1e-6);
      assertEquals(nearestRoad(x, z).distance, 0);
    }
    const { x, z } = placeAt({ progress, aside: right.to + 3 });
    assertEquals(surfaceAt(x, z), null);
    assertAlmostEquals(nearestRoad(x, z).distance, 3, 1e-6);
  }
});

onMountain("there's ice from near the top until just past the hairpin", () => {
  const isIce = places.map((p) => {
    const { x, z } = placeAt({ progress: p, aside: 0 });
    return nearestRoad(x, z).material === "ice";
  });
  const first = isIce.indexOf(true);
  const last = isIce.lastIndexOf(true);
  assert(isIce.slice(first, last + 1).every((ice) => ice));
  const height = (p: number) => PASS.heightAt(p).y;
  const top = places.reduce((a, b) => height(b) > height(a) ? b : a);
  assert(first < top && height(first) > 0.7 * height(top));
  const hairpin = LODGE.at(-1)!.progress;
  assert(last > hairpin && last < hairpin + 80);
  assert(last < ROADWORKS.at - ROADWORKS.length);
});

onMountain("cars wait on a sloping grid without rolling off", () => {
  const game = newGame(1);
  const [p] = game.players;
  for (const start of STARTS) {
    p.car = spawnCar(0, start);
    const { x, z } = p.car;
    game.world.locked = 180;
    for (let i = 0; i < 170; i++) game.tick();
    assert(Math.hypot(p.car.x - x, p.car.z - z) < 0.3, `rolled at ${start}`);
    assert(!isAirborne(p.car));
  }
});

onMountain("the rock stops cars, and the drop doesn't", () => {
  for (const progress of [100, STEEP_UP, STEEP_DOWN]) {
    for (const way of [1, -1]) {
      const car = { ...spawnCar(), ...placeAt({ progress, aside: 0 }) };
      car.heading = headingAt(progress) + way * Math.PI / 2;
      let isGone = false;
      for (let i = 0; i < 300 && !isGone; i++) {
        stepCar(car, { ...IDLE, throttle: 1 });
        if (way > 0) {
          const { progress, aside } = besideTrack(car.x, car.z);
          assert(aside > -edgesAt(progress).left.to - FACE_DEPTH);
        }
        isGone = isOut(car);
      }
      assertEquals(isGone, way < 0);
    }
  }
});

onMountain("cars that run into the rock ride up it, and come back down", () => {
  const car = { ...spawnCar(), ...placeAt({ progress: 100, aside: 0 }) };
  car.heading = headingAt(100) + 0.5;
  car.vx = Math.sin(car.heading) * 25;
  car.vz = Math.cos(car.heading) * 25;
  let highest = 0;
  for (let i = 0; i < 240; i++) {
    stepCar(car, { ...IDLE, throttle: i < 60 ? 1 : 0 });
    highest = Math.max(highest, heightAbove(car));
  }
  assert(highest > 0.5 && highest < 8, `${highest}`);
  assert(heightAbove(car) < 0.5, `${heightAbove(car)}`);
  assert(!isFlipped(car));
});

onMountain("nobody rides up the barriers at the roadworks", () => {
  const progress = ROADWORKS.at;
  const car = { ...spawnCar(), ...placeAt({ progress, aside: 0 }) };
  car.heading = headingAt(progress) + Math.PI / 2;
  for (let i = 0; i < 120; i++) {
    stepCar(car, { ...IDLE, throttle: 1 });
    const beside = besideTrack(car.x, car.z);
    assert(beside.aside > -edgesAt(beside.progress).left.to);
    assert(heightAbove(car) < 1);
  }
});

onMountain("the road is wider in places, and narrower in others", () => {
  const widths = places.map((p) => {
    const { left, right } = edgesAt(p);
    return left.to + right.to;
  });
  const { left, right } = edgesAt(ROADWORKS.at);
  const narrowest = Math.min(...widths);
  assertAlmostEquals(left.to + right.to, narrowest, 0.5);
  // Two cars fit, just about.
  assert(narrowest > 2 * CAR_WIDTH);
  assert(Math.max(...widths) > 2 * narrowest);
  for (const { x, z } of PASS_PICKUPS) {
    assertEquals(nearestRoad(x, z).distance, 0);
  }
  // Nobody starts off in the rock, or over the drop.
  for (const start of STARTS) {
    for (let id = 0; id < MAX_PLAYERS; id++) {
      const { x, z } = spawnCar(id, start);
      const { progress, aside } = besideTrack(x, z);
      const edges = edgesAt(progress);
      assert(aside > CAR_WIDTH / 2 - edges.left.to);
      assert(aside < edges.right.to - CAR_WIDTH / 2);
    }
  }
});

onMountain("the lodge stops cars at the far side of the hairpin", () => {
  for (const { progress, height } of LODGE) {
    const { to } = edgesAt(progress).right;
    const spot = placeAt({ progress, aside: 4 });
    const heading = headingAt(progress) - Math.PI / 2;
    const car = { ...spawnCar(), ...spot, heading };
    for (let i = 0; i < 200; i++) {
      stepCar(car, { ...IDLE, throttle: 1 });
      assert(besideTrack(car.x, car.z).aside < to);
    }
    const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
    const { x, y, z } = spot;
    assert(wallAlong(0, x, z, dx * 30, dz * 30, y) < 1);
    // But not over the top of it.
    const over = y + height + 0.1;
    assert(wallAlong(0, x, z, dx * 20, dz * 20, over) > 1);
  }
});

onMountain("cars that go over the edge tumble down the mountain", () => {
  for (const progress of [100, 330, ROADWORKS.at, STEEP_UP, STEEP_DOWN]) {
    for (const speed of [8, 20, 35]) {
      const car = { ...spawnCar(), ...placeAt({ progress, aside: 0 }) };
      car.heading = headingAt(progress) - Math.PI / 3;
      car.vx = Math.sin(car.heading) * speed;
      car.vz = Math.cos(car.heading) * speed;
      let lowest = Infinity;
      for (let i = 0; i < 60 * 20; i++) {
        stepCar(car, { ...IDLE, throttle: i < 200 ? 1 : 0 });
        const { y } = groundBelow(car.x, car.z, car.y)!;
        if (isOut(car)) lowest = Math.min(lowest, car.y - y);
      }
      const name = `${speed} m/s at ${progress}`;
      assert(isOut(car), `${name}: still up`);
      assert(lowest > -1.5, `${name}: ${lowest} m inside`);
      assert(car.y > VALLEY - 1, name);
    }
  }
});

onMountain("bots get round the mountain", () => {
  const game = newGame(0);
  const bot = game.addBot()!;
  put(bot, STARTS[0]);
  for (let i = 0; i < 60 * 120 && bot.distance < LAP_LENGTH + 60; i++) {
    game.tick();
    assert(isAlive(bot), `fell off at ${bot.distance}`);
  }
  assert(bot.distance > LAP_LENGTH);
});

onMountain("shots follow the slope", () => {
  const game = newGame(2);
  const [a, b] = game.players;
  for (const progress of [STEEP_UP, STEEP_DOWN]) {
    put(a, progress);
    put(b, progress + 15);
    const { x, z } = b.car;
    const heading = Math.atan2(x - a.car.x, z - a.car.z);
    const hit = castRay(game.world, a, { ...a.car, heading });
    assertEquals(hit.target, b);
    assertAlmostEquals(hit.y, b.car.y, 1.5);
  }
});

/** Fire at a car ahead on a slope, or drive it onto what the other one drops. */
function getsHurt(weapon: Weapon, progress: number, gap: number) {
  const game = newGame(2);
  const [a, b] = game.players;
  put(a, progress);
  put(b, progress + gap);
  giveWeapon(a, weapon);
  a.reload = 0;
  for (let i = 0; i < 200; i++) {
    // Held still, so that nothing rolls away.
    const places = [progress, progress + gap];
    if (i < 199 && b.health === 100) {
      game.players.forEach((p, n) => put(p, places[n]));
    }
    a.queue = [{ seq: i + 1, input: { ...IDLE, fire: true } }];
    game.tick();
  }
  return b.health < 100;
}

onMountain("weapons reach cars up and down the slope", () => {
  for (const progress of [STEEP_UP, STEEP_DOWN]) {
    assert(getsHurt("machinegun", progress, 20), `machinegun ${progress}`);
    assert(getsHurt("laser", progress, 15), `laser ${progress}`);
    assert(getsHurt("mortar", progress, 30), `mortar ${progress}`);
    assert(getsHurt("shotgun", progress, 5), `shotgun ${progress}`);
    assert(getsHurt("flamethrower", progress, -6), `flames ${progress}`);
  }
});

onMountain("mines and oil lie on the slope", () => {
  const game = newGame(2);
  const [a, b] = game.players;
  put(a, STEEP_UP);
  put(b, STEEP_UP + 60);
  giveWeapon(a, "oil");
  a.reload = 0;
  const fire = { ...IDLE, fire: true };
  a.queue = [{ seq: 1, input: fire }];
  for (let i = 0; i < 60; i++) game.tick();
  assert(game.world.slicks.length > 0);
  giveWeapon(a, "mine");
  a.reload = 0;
  a.queue = [{ seq: 2, input: fire }];
  game.tick();
  assertEquals(game.world.mines.length, 1);
  const [mine] = game.world.mines;
  put(a, STEEP_UP + 100);
  for (let i = 0; i < 60; i++) game.tick();
  Object.assign(b.car, { x: mine.x, z: mine.z }, {
    y: surfaceAt(mine.x, mine.z)!.y,
  });
  game.tick();
  assert(b.health < 100);
});

onMountain("the snake goes all the way round on the road", () => {
  const game = newGame(1);
  const [p] = game.players;
  put(p, 20);
  launchSnake(game.world, p, []);
  const [snake] = game.world.snakes;
  for (let i = 0; i < 60 * 90 && snake.travelled < LAP_LENGTH; i++) {
    // Out of its way.
    put(p, snake.progress + LAP_LENGTH / 2);
    game.tick();
    assertAlmostEquals(heightAbove(snake), 0, 1e-6);
    assertEquals(nearestRoad(snake.x, snake.z).distance, 0);
  }
  assert(snake.travelled > LAP_LENGTH - SNAKE_LENGTH);
});

onMountain("Fave lands on the slope and stands there", () => {
  for (const progress of [STEEP_UP, STEEP_DOWN]) {
    const game = newGame(2);
    const [a, b] = game.players;
    launchFave(game.world, a, []);
    const [fave] = game.world.faves;
    for (let i = 0; i < 300; i++) {
      put(a, progress);
      put(b, progress + 40);
      game.tick();
    }
    assertEquals(game.world.faves, [fave]);
    assertAlmostEquals(heightAbove(fave), 0, 1e-6);
    const from = Math.hypot(fave.x - b.car.x, fave.z - b.car.z);
    assert(from < FAVE_HEIGHT, `${from} m off`);
  }
});

onMountain("iron balls roll downhill", () => {
  const game = newGame(1);
  const [p] = game.players;
  put(p, STEEP_DOWN);
  dropBall(game.world, p);
  put(p, STEEP_DOWN + LAP_LENGTH / 2);
  const [ball] = game.world.balls;
  assertAlmostEquals(heightAbove(ball), 0, 0.01);
  const before = ball.y;
  for (let i = 0; i < 180; i++) game.tick();
  assert(ball.y < before - 0.5);
});

onMountain("missiles chase cars round the mountain", () => {
  const SPEED = 22;
  let hits = 0, count = 0;
  for (const start of PASS_STARTS) {
    const game = newGame(2);
    const [a, b] = game.players;
    put(a, start);
    put(b, start);
    const { x, y, z } = placeAt({ progress: start - 30, aside: 0 });
    game.world.missiles.push({
      ...{ id: 1, owner: a.id, target: b.id, x, y: y + 6, z },
      ...{ heading: headingAt(start - 30), fuse: 900, blind: 0 },
    });
    for (let i = 0; i < 400 && game.world.missiles.length > 0; i++) {
      // Out of the way.
      put(a, start + LAP_LENGTH / 2);
      put(b, start + i * SPEED / 60);
      game.tick();
    }
    count++;
    if (b.health < 100) hits++;
  }
  assert(hits > 0.6 * count, `${hits} of ${count}`);
});
