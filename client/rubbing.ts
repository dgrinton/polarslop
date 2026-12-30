/** Works out how hard cars crash, grind and slide, for their sounds. */
import { type Car, isAirborne, isFlipped } from "../shared/sim.ts";
import type { Standing } from "../shared/track.ts";
import { contactsOf, type Surface } from "./contacts.ts";

/** A sudden change of speed, in metres per second: just heard, and loudest. */
const SOFTEST = 2;
const HARDEST = 18;
/** Seconds before the same car can be heard crashing again. */
const PAUSE = 0.2;
/** A jolt and a touch this many seconds apart belong together. */
const TOGETHER = 0.1;
/** Speed of things that grind along each other: just heard, and loudest. */
const GRIND_FROM = 3;
const GRIND_FULL = 35;
/** Seconds for it to die down. Cars bounce a little, so it comes and goes. */
const GRIND_FADE = 0.12;
/** The same for the speed of wheels sliding sideways. */
const SKID_FROM = 2.5;
const SKID_FULL = 18;

interface At {
  x: number;
  y: number;
  z: number;
}

export interface Crash {
  kind: Surface;
  at: At;
  /** From 0 to 1. */
  force: number;
}

export interface Grind {
  /** The same for as long as it lasts. */
  key: string;
  kind: Surface;
  at: At;
  /** From 0 to 1. */
  strength: number;
}

/** How far a value is between two others, from 0 to 1. */
const between = (value: number, from: number, to: number) =>
  Math.max(0, Math.min(1, (value - from) / (to - from)));

/** How much a car's wheels slide sideways, from 0 to 1. */
export function skidOf(car: Car) {
  if (isAirborne(car) || isFlipped(car)) return 0;
  const { vx, vz, heading } = car;
  const side = vx * Math.cos(heading) - vz * Math.sin(heading);
  return between(Math.abs(side), SKID_FROM, SKID_FULL);
}

/** What we remember of a car. */
interface Known {
  vx: number;
  vy: number;
  vz: number;
  /** Its latest change of speed that no crash has explained yet. */
  jolt: number;
  joltAt: number;
  crashedAt: number;
}

export class Rubs {
  readonly #cars = new Map<number, Known>();
  readonly #grinds = new Map<string, Grind>();
  #clock = 0;

  /** Call every frame. Returns new crashes, and all grinding there is. */
  update(cars: { id: number; car: Car }[], walls: Standing, dt: number) {
    this.#clock += dt;
    this.#noteJolts(cars);
    for (const grind of this.#grinds.values()) {
      grind.strength *= Math.exp(-dt / GRIND_FADE);
    }
    const crashes: Crash[] = [];
    const all = contactsOf(cars.map(({ id, car }) => ({ ...car, id })), walls);
    for (const { kind, ids, speed, x, y, z } of all) {
      const at = { x, y, z };
      const force = this.#crash(ids);
      if (force > 0) crashes.push({ kind, at, force });
      const strength = between(speed, GRIND_FROM, GRIND_FULL);
      const key = `${kind} ${ids}`;
      if (strength > (this.#grinds.get(key)?.strength ?? 0)) {
        this.#grinds.set(key, { key, kind, at, strength });
      }
    }
    for (const [key, { strength }] of this.#grinds) {
      if (strength < 0.01) this.#grinds.delete(key);
    }
    return { crashes, grinds: [...this.#grinds.values()] };
  }

  #noteJolts(cars: { id: number; car: Car }[]) {
    for (const id of this.#cars.keys()) {
      if (!cars.some((c) => c.id === id)) this.#cars.delete(id);
    }
    for (const { id, car: { vx, vy, vz } } of cars) {
      const known = this.#cars.get(id);
      if (!known) {
        const never = -Infinity;
        const jolts = { jolt: 0, joltAt: never, crashedAt: never };
        this.#cars.set(id, { vx, vy, vz, ...jolts });
        continue;
      }
      const jolt = Math.hypot(vx - known.vx, vy - known.vy, vz - known.vz);
      if (this.#clock - known.joltAt > TOGETHER) known.jolt = 0;
      if (jolt > SOFTEST && jolt > known.jolt) {
        known.jolt = jolt;
        known.joltAt = this.#clock;
      }
      Object.assign(known, { vx, vy, vz });
    }
  }

  /** How hard these cars, which are touching something, have just crashed. */
  #crash(ids: number[]) {
    const known = ids.map((id) => this.#cars.get(id)!);
    const jolt = Math.max(...known.map((k) => k.jolt));
    if (jolt === 0) return 0;
    const isSoon = known.some((k) => this.#clock - k.crashedAt < PAUSE);
    for (const k of known) {
      k.jolt = 0;
      if (!isSoon) k.crashedAt = this.#clock;
    }
    // Even the softest can be heard.
    return isSoon ? 0 : 0.1 + 0.9 * between(jolt, SOFTEST, HARDEST);
  }
}
