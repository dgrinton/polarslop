import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { CAR_WIDTH } from "./body.ts";
import {
  BYPASS,
  clearAt,
  CLIFFS,
  COUNTRYSIDE,
  deckAt,
  FREEWAY,
  FREEWAY_PICKUPS,
  type Gap,
  GAPS,
  HALF_ROAD,
  HOLES,
  isClosedOff,
  jumpSpeed,
  PARAPET_HEIGHT,
  parapetsAt,
  SIDE_ROADS,
  STREET,
  WORKS,
} from "./freeway.ts";
import { SIDE_HALF } from "./side_road.ts";
import { hasFallen, IDLE, isOut, spawnCar, stepCar } from "./sim.ts";
import {
  besideTrack,
  groundUnder,
  headingAt,
  LAP_LENGTH,
  MAX_PLAYERS,
  nearestRoad,
  placeAt,
  STARTS,
  surfaceAt,
  useTrack,
  wallAlong,
} from "./track.ts";
import { giveWeapon } from "./weapons.ts";
import { isAlive } from "./world.ts";

/** Tests share the track in use, so leave the usual one behind. */
function onFreeway(name: string, test: () => void) {
  Deno.test(name, () => {
    useTrack("freeway");
    try {
      test();
    } finally {
      useTrack("wharf");
    }
  });
}

function carAt(progress: number, aside: number, turn: number, speed: number) {
  const car = { ...spawnCar(), ...placeAt({ progress, aside }) };
  car.heading = headingAt(progress) + turn;
  car.pitch = -Math.atan(FREEWAY.heightAt(progress).slope);
  car.vx = Math.sin(car.heading) * speed;
  car.vz = Math.cos(car.heading) * speed;
  return car;
}

const places = Array.from({ length: Math.floor(LAP_LENGTH) }, (_, i) => i);
const isMissing = (progress: number, aside: number) =>
  GAPS.some((g) => progress > g.at && progress < g.at + g.length) ||
  HOLES.some((h) =>
    progress > h.at && progress < h.at + h.length &&
    aside > h.from && aside < h.to
  );

onFreeway("the freeway's road is where its guide line is", () => {
  assertEquals(LAP_LENGTH, FREEWAY.length);
  for (const progress of places) {
    const { left, right } = deckAt(progress);
    for (const aside of [0.1 - left.to, 0, right.to - 0.1]) {
      const { x, y, z } = placeAt({ progress, aside });
      if (isMissing(progress, aside)) {
        assert(nearestRoad(x, z).distance > 0);
        continue;
      }
      assertAlmostEquals(surfaceAt(x, z)!.y, y, 1e-6);
      assertEquals(nearestRoad(x, z).distance, 0);
    }
    const { x, z } = placeAt({ progress, aside: right.to + 3 });
    const isOnSide = SIDE_ROADS.some((road) => {
      const spot = road.beside(x, z);
      return spot && Math.abs(spot.out) <= SIDE_HALF;
    });
    if (isOnSide) continue;
    assertEquals(surfaceAt(x, z), null);
  }
});

/** Whether a car that leaves the ramp at this speed gets across. */
function clears({ at, length, run }: Gap, speed: number) {
  const car = carAt(at - run / 3, 0, 0, speed);
  for (let i = 0; i < 300; i++) {
    // Without an engine, it slows down a bit on the way up.
    stepCar(car, IDLE);
    if (hasFallen(car)) return false;
    if (besideTrack(car.x, car.z).progress > at + length + 10) return true;
  }
  return false;
}

onFreeway("cars have to be fast enough to get over the gaps", () => {
  for (const gap of GAPS) {
    for (let on = 1; on < gap.length; on++) {
      const { x, z } = placeAt({ progress: gap.at + on, aside: 0 });
      const isNearEnd = on <= 1 || on >= gap.length - 1;
      if (!isNearEnd) assertEquals(surfaceAt(x, z), null);
    }
    assert(!clears(gap, jumpSpeed(gap) * 0.7), `slow over ${gap.at}`);
    assert(clears(gap, jumpSpeed(gap) * 1.25), `fast over ${gap.at}`);
  }
});

onFreeway("parapets stop cars, and open edges don't", () => {
  const sides = [["left", 1], ["right", -1]] as const;
  for (const [side, way] of sides) {
    const closed = places.find((p) =>
      [0, 10, 20, 30].every((on) => parapetsAt(p + on)[side])
    )!;
    const work = WORKS.find(({ open, length }) =>
      open === side && length > 30
    )!;
    for (const [progress, isOpen] of [[closed, false], [work.at, true]]) {
      const car = carAt(progress as number, 0, way * Math.PI / 2, 8);
      for (let i = 0; i < 180 && !isOut(car); i++) {
        stepCar(car, { ...IDLE, throttle: 1 });
      }
      assertEquals(isOut(car), isOpen, `${side} at ${progress}`);
    }
  }
});

onFreeway("parapets stop shots, but not those from outside or above", () => {
  const progress = places.find((p) => parapetsAt(p).right)!;
  const { x, y, z } = placeAt({ progress, aside: 0 });
  const out = placeAt({ progress, aside: 2 * HALF_ROAD });
  const [dx, dz] = [out.x - x, out.z - z];
  assert(wallAlong(0, x, z, dx, dz, y + 0.5) < 1);
  assert(wallAlong(0, x, z, dx, dz, y + 3) > 1);
  assert(wallAlong(0, out.x, out.z, -dx, -dz, y + 0.5) > 1);
});

onFreeway("cars that fall off land on the street", () => {
  for (const { at, open } of WORKS) {
    const car = carAt(at, 0, open === "left" ? 1.2 : -1.2, 20);
    for (let i = 0; i < 600; i++) {
      stepCar(car, { ...IDLE, throttle: i < 120 ? 1 : 0 });
    }
    assert(isOut(car), `still up at ${at}`);
    assertAlmostEquals(car.y, STREET, 1.5);
  }
});

onFreeway("cars that go over a cliff in the mountains are out", () => {
  for (const { from, to, side } of CLIFFS) {
    const at = (from + to) / 2;
    for (let p = from; p <= to; p++) {
      assertEquals(COUNTRYSIDE.bankAt(p, side), 0, `a bank at ${p}`);
    }
    const car = carAt(at, 0, side === "left" ? 1.4 : -1.4, 14);
    for (let i = 0; i < 240 && !isOut(car); i++) stepCar(car, IDLE);
    assert(isOut(car), `still in at ${at}`);
  }
});

onFreeway("cars stay on top of the land beside the road", () => {
  const { from, to, groundAt } = COUNTRYSIDE;
  for (let progress = from + 70; progress < to - 70; progress += 37) {
    for (const aside of [-20, -13, 13, 20]) {
      const { x, z } = placeAt({ progress, aside });
      const car = { ...spawnCar(), x, z, y: groundAt(x, z) + 1.5 };
      for (let i = 0; i < 240; i++) {
        stepCar(car, IDLE);
        // They can roll in under the road too.
        const ground = groundUnder(car.x, car.z, car.y);
        assert(
          ground && car.y > ground.y - 1,
          `in the ground at ${progress}, ${aside}`,
        );
      }
    }
  }
});

onFreeway("closed roads meet the freeway, and are as high as it there", () => {
  for (const road of SIDE_ROADS) {
    for (let on = 1; on < road.mouth; on++) {
      const progress = road.at + road.way * on;
      const edge = { progress, aside: HALF_ROAD };
      if (road.side === "left") edge.aside *= -1;
      assert(isClosedOff(edge));
      assert(parapetsAt(progress)[road.side], `open at ${progress}`);
      const past = placeAt({ progress, aside: edge.aside * 1.001 });
      if (on < 3 || on > road.mouth - 3) continue;
      assertAlmostEquals(surfaceAt(past.x, past.z)!.y, past.y, 0.01);
    }
    for (let along = road.clear; along < road.length; along += 5) {
      for (const out of [-SIDE_HALF + 0.1, 0, SIDE_HALF - 0.1]) {
        const { x, y, z } = road.place({ along, out });
        const spot = road.beside(x, z)!;
        assertAlmostEquals(spot.along, along, 1e-6);
        assertAlmostEquals(spot.out, out, 1e-6);
        assertAlmostEquals(surfaceAt(x, z)!.y, y, 1e-6);
        assert(y > STREET + 5);
      }
    }
  }
});

onFreeway("the closed freeway goes from the off-ramp to the on-ramp", () => {
  const { length, half, innerAt, mouths } = BYPASS;
  for (let along = 1; along < length; along += 3) {
    const inner = innerAt(along);
    for (const out of [inner + 0.1, half - 0.1]) {
      if (out < inner) continue;
      const { x, y, z } = BYPASS.place({ along, out });
      const spot = BYPASS.beside(x, z)!;
      assertAlmostEquals(spot.along, along, 1e-6);
      assertAlmostEquals(spot.out, out, 1e-6);
      assertAlmostEquals(surfaceAt(x, z)!.y, y, 0.01);
    }
  }
  for (const { from, to } of mouths) {
    for (let progress = from + 3; progress < to - 3; progress++) {
      const edge = deckAt(progress).left.to;
      assert(isClosedOff({ progress, aside: -edge }));
      assert(parapetsAt(progress).left, `open at ${progress}`);
      // No step from one to the other.
      const past = placeAt({ progress, aside: -edge - 0.01 });
      assertAlmostEquals(surfaceAt(past.x, past.z)!.y, past.y, 0.05);
    }
    // Those who don't take the ramp end up against the barriers.
    const car = carAt((from + to) / 2, 0, Math.PI / 4, 15);
    for (let i = 0; i < 120; i++) stepCar(car, { ...IDLE, throttle: 1 });
    const { progress, aside } = besideTrack(car.x, car.z);
    assert(-aside < deckAt(progress).left.to, `through at ${from}`);
  }
});

onFreeway("barriers stop cars, but those thrown over land behind them", () => {
  for (const { at, way, side, mouth } of SIDE_ROADS) {
    const progress = at + way * mouth * 0.7;
    const out = side === "right" ? 1 : -1;
    const car = carAt(progress, 0, -out * Math.PI / 2, 10);
    for (let i = 0; i < 120; i++) stepCar(car, { ...IDLE, throttle: 1 });
    assert(Math.abs(besideTrack(car.x, car.z).aside) < HALF_ROAD);

    const thrown = carAt(progress, out * (HALF_ROAD + 2), 0, 0);
    thrown.y += 2 * PARAPET_HEIGHT;
    for (let i = 0; i < 120; i++) stepCar(thrown, IDLE);
    assert(!hasFallen(thrown), `fell through at ${at}`);
  }
});

onFreeway("there's always room for cars to get by", () => {
  for (const progress of places) {
    const { left, right } = clearAt(progress);
    assert(left + right > 2 * CAR_WIDTH, `${left} + ${right} at ${progress}`);
  }
  for (const { x, z, isHigh } of FREEWAY_PICKUPS) {
    assertEquals(nearestRoad(x, z).distance === 0, !isHigh);
  }
  for (const start of STARTS) {
    for (let id = 0; id < MAX_PLAYERS; id++) {
      const { x, z } = spawnCar(id, start);
      assertEquals(nearestRoad(x, z).distance, 0);
    }
  }
});

function newGame() {
  const game = new Game({
    minPlayers: Infinity,
    pickups: false,
    random: () => 0.5,
  });
  game.world.track = "freeway";
  return game;
}

onFreeway("bots get round the freeway from every start line", () => {
  for (const start of STARTS) {
    const game = newGame();
    const bot = game.addBot()!;
    Object.assign(bot.car, spawnCar(0, start));
    bot.distance = start;
    const end = start + LAP_LENGTH;
    for (let i = 0; i < 60 * 90 && bot.distance < end; i++) {
      game.tick();
      assert(isAlive(bot), `from ${start}, fell off at ${bot.distance}`);
    }
    assert(bot.distance >= end, `from ${start}`);
  }
});

onFreeway("a quadcopter holds cars back only if they can't jump", () => {
  for (const gap of GAPS) {
    for (const part of [0.5, 1.4]) {
      const game = newGame();
      const racer = game.join()!;
      const speed = part * jumpSpeed(gap);
      Object.assign(racer.car, carAt(gap.at - gap.run / 3, 0, 0, speed));
      racer.distance = gap.at - gap.run / 3;
      giveWeapon(racer, "quadcopter");
      for (let i = 0; i < 120; i++) game.tick();
      const { progress } = besideTrack(racer.car.x, racer.car.z);
      assert(!hasFallen(racer.car), `${part} over ${gap.at}`);
      assertEquals(progress > gap.at + gap.length, part > 1);
    }
  }
});
