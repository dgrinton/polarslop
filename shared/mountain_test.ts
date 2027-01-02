import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { dropBall } from "./ball.ts";
import { CAR_WIDTH } from "./body.ts";
import { FAVE_HEIGHT, launchFave } from "./fave.ts";
import {
  BANKED,
  BLADE,
  BOULDERS_LEFT,
  BOULDERS_RIGHT,
  CLOCK_TOWER,
  edgesAt,
  FACE_DEPTH,
  landHeight,
  LODGE,
  PASS,
  PASS_PICKUPS,
  PASS_STARTS,
  PLOUGH,
  ROADWORKS,
  shoulder,
  TOWN_HOUSES,
  TRUCK,
  VALLEY,
} from "./mountain.ts";
import {
  hasFallen,
  IDLE,
  isAirborne,
  isFlipped,
  isOut,
  spawnCar,
  stepCar,
} from "./sim.ts";
import { launchSnake, SNAKE_LENGTH } from "./snake.ts";
import { groundAt, groundBelow } from "./wharf.ts";
import {
  besideTrack,
  headingAt,
  heightAbove,
  LAP_LENGTH,
  MAX_PLAYERS,
  nearestRoad,
  placeAt,
  roadEdges,
  rockNear,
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

onMountain("the road leans into the sharper bends", () => {
  const height = (progress: number, aside: number) => {
    const { x, z } = placeAt({ progress, aside });
    return surfaceAt(x, z)!.y;
  };
  /** How much higher it is on the left. */
  const lean = (progress: number) => height(progress, -5) - height(progress, 5);
  for (const { at, length, ramp } of BANKED) {
    const before = headingAt(at - length / 2);
    const turn = Math.sin(headingAt(at + length / 2) - before);
    assert(turn * lean(at) < 0, `${at}`);
    // Which way it faces goes with how high it is.
    const off = length / 2 + ramp / 2;
    for (const progress of [at - off, at, at + off]) {
      for (const aside of [-5, 0, 5]) {
        const { x, z } = placeAt({ progress, aside });
        const [nx, ny, nz] = surfaceAt(x, z)!.normal;
        const d = 0.01;
        const overX = (surfaceAt(x + d, z)!.y - surfaceAt(x - d, z)!.y) / 2 / d;
        const overZ = (surfaceAt(x, z + d)!.y - surfaceAt(x, z - d)!.y) / 2 / d;
        assertAlmostEquals(-nx / ny, overX, 0.06);
        assertAlmostEquals(-nz / ny, overZ, 0.06);
      }
    }
  }
  // It's level in front of the houses.
  for (const { progress } of [...LODGE, ...TOWN_HOUSES]) {
    assertAlmostEquals(lean(progress), 0);
  }
});

onMountain("the houses by the drop have ground behind them", () => {
  for (const { progress } of [...LODGE, ...TOWN_HOUSES]) {
    const { to } = edgesAt(progress).right;
    for (const out of [8, 16, 24]) {
      const { x, y, z } = placeAt({ progress, aside: to + out });
      assert(landHeight(x, z) > y - 16, `${y - landHeight(x, z)} m down`);
      // But cars that get there are out.
      assert(isOut({ ...spawnCar(), x, y: landHeight(x, z) + 1, z }));
    }
  }
});

const materialAt = (progress: number, aside: number) => {
  const { x, z } = placeAt({ progress, aside });
  return nearestRoad(x, z).material;
};

onMountain("there's ice from near the top until halfway round a bend", () => {
  const isIce = places.map((p) => materialAt(p, 0) === "ice");
  const first = isIce.indexOf(true);
  const last = isIce.lastIndexOf(true);
  assert(isIce.slice(first, last + 1).every((ice) => ice));
  const height = (p: number) => PASS.heightAt(p).y;
  const top = places.reduce((a, b) => height(b) > height(a) ? b : a);
  assert(first < top && height(first) > 0.7 * height(top));
  assert(last > top && last < TOWN_HOUSES[0].progress);
});

onMountain(
  "the hairpin has asphalt on the inside, and snow further out",
  () => {
    const hairpin = LODGE[(LODGE.length - 1) / 2].progress;
    for (const aside of [-5, 0, 5]) {
      assertEquals(materialAt(hairpin, aside), "asphalt");
    }
    assertEquals(materialAt(hairpin, edgesAt(hairpin).right.to - 2), "snow");
  },
);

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

onMountain("the lodge and the houses of the town stop cars", () => {
  for (const { progress, height } of [...LODGE, ...TOWN_HOUSES]) {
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

onMountain("cars can still go over the edge between the houses", () => {
  for (let i = 1; i < TOWN_HOUSES.length; i++) {
    const [a, b] = [TOWN_HOUSES[i - 1], TOWN_HOUSES[i]];
    const from = a.progress + a.length / 2, to = b.progress - b.length / 2;
    // The lodge is between these two, and others stand close together.
    if (to - from < 2 * CAR_WIDTH || to - from > 30) continue;
    const progress = (from + to) / 2;
    const car = { ...spawnCar(), ...placeAt({ progress, aside: 4 }) };
    car.heading = headingAt(progress) - Math.PI / 2;
    for (let i = 0; i < 300 && !isOut(car); i++) {
      stepCar(car, { ...IDLE, throttle: 1 });
    }
    assert(isOut(car), `held up at ${progress}`);
  }
});

/** Drive straight at the snow plough, this far to the right of its tip. */
function hitPlough(off: number, speed: number) {
  const progress = PLOUGH.at - BLADE.tip - 8;
  const aside = PLOUGH.aside + off;
  const car = { ...spawnCar(), ...placeAt({ progress, aside }) };
  car.heading = headingAt(progress);
  car.vx = Math.sin(car.heading) * speed;
  car.vz = Math.cos(car.heading) * speed;
  let least = aside, highest = 0, lean = 0;
  for (let i = 0; i < 60 * 3 && !isOut(car); i++) {
    stepCar(car, { ...IDLE, throttle: i < 30 ? 1 : 0 });
    least = Math.min(least, besideTrack(car.x, car.z).aside);
    highest = Math.max(highest, heightAbove(car));
    lean = Math.min(lean, car.roll);
  }
  return { car, least, highest, aside, lean };
}

onMountain(
  "the snow plough pushes cars that clip it back onto the road",
  () => {
    for (const speed of [15, 25, 35]) {
      const { car, least, aside, highest } = hitPlough(-1.5, speed);
      assert(!isOut(car), `${speed}`);
      assert(least < aside - 1.5, `only to ${least}`);
      // Nothing like the other side.
      assert(highest < hitPlough(1.5, speed).highest / 2, `${highest}`);
    }
  },
);

onMountain("that tips them up on the two wheels away from it", () => {
  const { car, lean } = hitPlough(-1.5, 28);
  assert(lean < -0.3, `${lean}`);
  assert(!isFlipped(car));
  // Slowly, it's only a bump.
  assert(hitPlough(-1.5, 8).lean > lean / 2);
});

onMountain("the other side of its blade throws them off the mountain", () => {
  let last = 0;
  for (const speed of [15, 25, 35]) {
    const { car, highest } = hitPlough(1.5, speed);
    assert(isOut(car), `${speed}`);
    // The faster, the higher.
    assert(highest > last + 1, `${speed}: ${highest}`);
    last = highest;
  }
});

onMountain("the snow plough stops shots, and bots keep clear of it", () => {
  const spot = placeAt({ progress: PLOUGH.at - 20, aside: PLOUGH.aside });
  const heading = headingAt(PLOUGH.at);
  const [dx, dz] = [Math.sin(heading) * 30, Math.cos(heading) * 30];
  assert(wallAlong(0, spot.x, spot.z, dx, dz, spot.y + 1) < 1);
  assert(roadEdges(PLOUGH.at).right < PLOUGH.aside - TRUCK.half);
});

onMountain("the boulders at the edges of the road stop cars", () => {
  const places = [
    ...BOULDERS_LEFT.map(({ at }) => ({ at, way: 1 })),
    ...BOULDERS_RIGHT.map(({ progress }) => ({ at: progress, way: -1 })),
  ];
  for (const { at, way } of places) {
    const { left, right } = edgesAt(at);
    const car = { ...spawnCar(), ...placeAt({ progress: at, aside: 0 }) };
    car.heading = headingAt(at) + way * Math.PI / 2;
    for (let i = 0; i < 150; i++) {
      stepCar(car, { ...IDLE, throttle: 1 });
      const { aside } = besideTrack(car.x, car.z);
      assert(aside < right.to && aside > -left.to, `${at}`);
      assert(heightAbove(car) < 1, `${at}`);
    }
  }
  // None of them are in the way of the pickups.
  for (const { x, z } of PASS_PICKUPS) {
    assertEquals(nearestRoad(x, z).distance, 0);
  }
});

onMountain("the boulders by the drop are solid at their ends too", () => {
  for (const { progress, length } of BOULDERS_RIGHT) {
    for (const way of [1, -1]) {
      for (const out of [0.5, 1.5, 2.5]) {
        const from = progress - way * (length / 2 + 7);
        const aside = edgesAt(from).right.to + out;
        const { x, z } = placeAt({ progress: from, aside });
        const car = { ...spawnCar(), x, z, y: shoulder(x, z)!.y };
        car.heading = headingAt(from) + (way > 0 ? 0 : Math.PI);
        car.vx = Math.sin(car.heading) * 25;
        car.vz = Math.cos(car.heading) * 25;
        let hits = 0;
        for (let i = 0; i < 40; i++) {
          const { vx, vz } = car;
          stepCar(car, IDLE);
          if (Math.hypot(car.vx - vx, car.vz - vz) > 5) hits++;
          const rock = rockNear(car.x, car.y, car.z, 5);
          // Hardly into it, and never through it.
          if (rock) assert(rock.distance > 0.5, `${progress}, ${out}`);
        }
        assert(hits > 0, `missed ${progress}, ${out}`);
      }
    }
  }
});

onMountain("the clock tower stops cars from every side", () => {
  const { x, y, z } = CLOCK_TOWER;
  let hits = 0;
  for (let way = 0; way < 2 * Math.PI; way += Math.PI / 8) {
    // Flying at it, above the ground, and tumbling past it lower down.
    for (const up of [6, 2]) {
      const [dx, dz] = [Math.sin(way), Math.cos(way)];
      const car = { ...spawnCar(), x: x - dx * 20, y: y + up, z: z - dz * 20 };
      [car.heading, car.vx, car.vz] = [way, dx * 30, dz * 30];
      if (landHeight(car.x, car.z) > car.y) continue; // inside the mountain
      for (let i = 0; i < 60; i++) {
        stepCar(car, IDLE);
        const away = Math.hypot(car.x - x, car.z - z);
        assert(away > 2.5, `in it from ${way}, ${up} m up`);
      }
      hits++;
    }
  }
  assert(hits > 8, `${hits}`);
  assert(wallAlong(0, x - 20, z, 40, 0, y + 6) < 1);
});

onMountain("the slope starts right at the edge of the road", () => {
  for (let progress = 0; progress < LAP_LENGTH; progress += 20) {
    const { to } = edgesAt(progress).right;
    const heightAt = (out: number) => {
      const { x, z } = placeAt({ progress, aside: to + out });
      return groundAt(x, z, 0)!.y;
    };
    for (let out = -1; out < 2; out += 0.1) {
      assertAlmostEquals(heightAt(out), heightAt(out + 0.1), 0.25);
    }
    assert(heightAt(2) < heightAt(0) - 1);
  }
});

onMountain("cars that slip over the edge slowly don't get stuck there", () => {
  let count = 0;
  for (const progress of [30, STEEP_UP, STEEP_DOWN, 1150]) {
    for (const turn of [0.4, 1.5]) {
      for (const speed of [2, 4, 12]) {
        const { to } = edgesAt(progress).right;
        const at = placeAt({ progress, aside: to - 1 });
        const car = { ...spawnCar(), ...at };
        car.heading = headingAt(progress) - turn;
        const step = () => {
          const isSlow = Math.hypot(car.vx, car.vz) < speed;
          stepCar(car, { ...IDLE, throttle: isSlow ? 1 : 0 });
        };
        for (let i = 0; i < 60 * 10 && !hasFallen(car); i++) step();
        if (!hasFallen(car)) continue;
        count++;
        for (let i = 0; i < 60 * 2 && !isOut(car); i++) step();
        assert(isOut(car), `${progress} ${turn} ${speed}`);
      }
    }
  }
  assert(count > 12, `only ${count} went over`);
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
