/**
 * Can a car that's going backwards do a J-turn? Tries many ways to, on a flat
 * plane of each material, for a driver who sees everything at once, and for a
 * rough idea of a person. See j_turns.md for what came out.
 *
 *   deno run experiments/j_turn.ts [material] [perfect|human]
 *
 * All of it takes a few minutes.
 */
import type { Ground } from "../shared/body.ts";
import { type MaterialName, MATERIALS } from "../shared/materials.ts";
import {
  IDLE,
  type Input,
  isStranded,
  spawnCar,
  stepCar,
} from "../shared/sim.ts";
import { useTrack } from "../shared/track.ts";

const SPEEDS = [10, 20, 30, 40, 50];
const SURFACES: MaterialName[] = [
  "concrete",
  "asphalt",
  "snow",
  "ice",
  "grass",
];
/** In ticks: how long to drive for, and by when it has to face forwards. */
const DRIVE = 300;
const IN_TIME = 210;
/** It does once it's off by less than this, and turns slower than this. */
const STRAIGHT = 0.35;
const SETTLED = 1.5;

/** A person sees things this late, in seconds, and is this far off. */
const LATE = 0.2;
const LATE_SPREAD = 0.04;
const ANGLE_SPREAD = 12;
/** They hold a key for at least this many ticks. */
const TAP = 6;
/** How often a person tries each way, and then the best few of them. */
const TRIES = 12;
const MORE_TRIES = 150;
const BEST = 8;

/** Far from anything to bump into. */
const X = 5000;
const DEGREES = 180 / Math.PI;

/** A way to do it. Angles are how far round the car is, in degrees. */
interface Way {
  /** The throttle to begin with, holding the wheel over. */
  begin: number;
  /** From here on, drive forwards, still with the wheel over. */
  gas: number;
  /** From here on, catch the slide... */
  catchAt: number;
  /** ...but lift off until it's this close to facing forwards. */
  easeUntil: number;
}
const WAYS: Way[] = [-1, 0, 1].flatMap((begin) =>
  [[20, 60], [60, 60], [200, 60], [90, 90], [200, 90], [200, 120], [200, 150]]
    .flatMap(([gas, catchAt]) =>
      [15, 40, 180].map((easeUntil) => ({ begin, gas, catchAt, easeUntil }))
    )
);

let seed = 5;
function random() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
const gauss = () =>
  Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];

function attempt(
  material: MaterialName,
  speed: number,
  way: Way,
  isHuman: boolean,
) {
  const ground: Ground = () => ({ y: 0, normal: [0, 1, 0], material });
  const off = isHuman ? gauss : () => 0;
  const car = {
    ...spawnCar(),
    ...{ x: X, z: 0, y: 0.05, heading: Math.PI + off() * 0.03 },
    ...{ vx: off() * 0.4, vz: speed },
  };
  const late = isHuman
    ? Math.max(TAP, Math.round((LATE + off() * LATE_SPREAD) * 60))
    : 0;
  const gas = way.gas + off() * ANGLE_SPREAD;
  const catchAt = way.catchAt + off() * ANGLE_SPREAD;
  const seen: { turned: number; rate: number }[] = [];
  let turned = 0, done = 0, aside = 0, slowest = speed;
  let isCatching = false, hasFlipped = false, key = 0, held = 0;
  for (let tick = 0; tick < DRIVE; tick++) {
    seen.push({ turned, rate: car.yawRate });
    const now = seen[Math.max(0, tick - late)];
    const degrees = now.turned * DEGREES;
    if (degrees > catchAt) isCatching = true;
    // Steering is mirrored in reverse: this swings the nose to the left.
    const input: Input = { ...IDLE, steer: -1 };
    if (!isCatching) input.throttle = degrees > gas ? 1 : way.begin;
    else {
      input.throttle = Math.abs(degrees - 180) < way.easeUntil
        ? 1
        : degrees < 90 && way.easeUntil < 90
        ? way.begin
        : 0;
      // Steer by where it will be facing soon.
      const soon = now.turned + now.rate * (isHuman ? 0.25 : 0.2) - Math.PI;
      if (!isHuman) input.steer = Math.max(-1, Math.min(1, -3 * soon));
      else {
        if (--held <= 0) {
          const next = Math.abs(soon) < 0.12 ? 0 : -Math.sign(soon);
          if (next !== key) [key, held] = [next, TAP];
        }
        input.steer = key;
      }
    }
    const before = car.heading;
    stepCar(car, input, false, 1, undefined, 0, ground);
    turned += wrap(car.heading - before);
    slowest = Math.min(slowest, car.vz);
    if (isStranded(car)) hasFlipped = true;
    const isDone = Math.abs(turned - Math.PI) < STRAIGHT &&
      Math.abs(car.yawRate) < SETTLED;
    if (!isDone) done = 0;
    else done ||= Math.max(1, tick);
    if (!done) aside = Math.max(aside, Math.abs(car.x - X));
  }
  const isGood = !hasFlipped && done > 0 && done < IN_TIME;
  return { isGood, seconds: done / 60, aside, slowest, far: car.z };
}

function report(material: MaterialName, speed: number, isHuman: boolean) {
  const good = (way: Way, tries: number) =>
    Array.from(
      { length: isHuman ? tries : 1 },
      () => attempt(material, speed, way, isHuman),
    ).filter((r) => r.isGood);
  const ranked = WAYS.map((way) => {
    const list = good(way, TRIES);
    const cost = list.reduce((sum, r) => sum + r.seconds + 0.08 * r.aside, 0);
    return { way, count: list.length, cost: cost / (list.length || 1) };
  }).sort((a, b) => b.count - a.count || a.cost - b.cost);
  const name = `${material} ${isHuman ? "human" : "perfect"} ${speed} m/s:`;
  if (ranked[0].count === 0) return console.log(name, "never");
  const [{ way, list }] = ranked.slice(0, isHuman ? BEST : 1)
    .map(({ way }) => ({ way, list: good(way, MORE_TRIES) }))
    .sort((a, b) => b.list.length - a.list.length);
  const part = list.length / (isHuman ? MORE_TRIES : 1);
  const typical = (key: "seconds" | "aside" | "slowest" | "far") =>
    median(list.map((r) => r[key]));
  console.log(
    name,
    `${(100 * part).toFixed(0)}%, in ${typical("seconds").toFixed(1)} s,`,
    `${typical("aside").toFixed(0)} m aside,`,
    `slowest ${typical("slowest").toFixed(0)} m/s,`,
    `${typical("far").toFixed(0)} m in ${DRIVE / 60} s`,
    JSON.stringify(way),
  );
}

const [only, driver] = Deno.args;
if (only && !(only in MATERIALS)) throw new Error(`No such material: ${only}`);
// Only for its walls, which are far away.
useTrack("wharf");
for (const material of SURFACES.filter((m) => !only || m === only)) {
  for (
    const who of ["perfect", "human"].filter((w) => !driver || w === driver)
  ) {
    for (const speed of SPEEDS) report(material, speed, who === "human");
  }
}
