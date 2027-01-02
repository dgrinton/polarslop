/**
 * Times the laps of someone who practises alone, and keeps the best of each
 * track. Like the game, this knows nothing about files: see lap_file.ts.
 */
import type { BestLap, Spoiled } from "../shared/laps.ts";
import { cleanName } from "../shared/protocol.ts";
import { hasFallen } from "../shared/sim.ts";
import {
  besideTrack,
  isIcy,
  isOn,
  LAP_LENGTH,
  roadEdges,
  type TrackName,
} from "../shared/track.ts";
import { isAlive, type Racer } from "../shared/world.ts";

/** How many are kept of each track. Everyone is only in there once. */
export const MAX_BEST = 10;
/** With its middle this far over the edge, a whole car is on the grass. */
const OFF_ROAD = 1;
/** Longer than anyone would take, so the file must be wrong. */
const MAX_TICKS = 24 * 60 * 60 * 60;

/** Whether a car is cutting across the middle of the speedway. */
function isOnGrass(x: number, z: number) {
  // Everywhere else, leaving the road is a fall.
  if (!isOn("speedway") || isIcy()) return false;
  const { progress, aside } = besideTrack(x, z);
  return aside < -roadEdges(progress).left - OFF_ROAD;
}

/** A lap goes from the start line to the start line, all of it on the road. */
export class LapTimer {
  current: number | null = null;
  last: number | null = null;
  best: number | null = null;
  spoiled: Spoiled | null = null;
  /** How they were a tick ago. */
  #before: Pick<Racer, "spawned" | "weapon" | "ammo"> & { lap: number } | null =
    null;

  /**
   * Call it after each tick, with where the start line is, and whether any
   * weapon did something. Returns the time of a lap that was just finished.
   */
  tick(racer: Racer, start: number, hadEffects: boolean): number | null {
    const { spawned, weapon, ammo, distance, car } = racer;
    const before = this.#before;
    const lap = Math.floor((distance - start) / LAP_LENGTH);
    this.#before = { spawned, weapon, ammo, lap };
    // They're put back some way before the place where they went off.
    if (!before || spawned !== before.spawned) {
      this.#spoil("off");
      return null;
    }
    if (this.current !== null) this.current++;
    const isOff = !isAlive(racer) || hasFallen(car) || isOnGrass(car.x, car.z);
    if (isOff) this.#spoil("off");
    // Some push the car along. Just having one is fine, as the boxes are hard
    // to avoid, but a quadcopter is always at work.
    const hasFired = before.weapon !== null &&
      (weapon !== before.weapon || ammo < before.ammo);
    if (hasFired || hadEffects) this.#spoil("weapon");
    if (lap < before.lap) this.#spoil("back");
    if (lap <= before.lap || isOff) return null;

    const time = this.current;
    this.current = 0;
    this.spoiled = null;
    if (time === null) return null;
    this.last = time;
    this.best = Math.min(time, this.best ?? Infinity);
    return time;
  }

  #spoil(why: Spoiled) {
    if (this.current !== null) this.spoiled = why;
    this.current = null;
  }
}

/** Icy is a track of its own, but only the speedway can be. */
const keyOf = (track: TrackName, icy: boolean) =>
  icy && track === "speedway" ? `${track}-icy` : track;

/** The best laps of every track, from all rooms. */
export class BestLaps {
  readonly #tracks = new Map<string, BestLap[]>();
  /** Called when there's something new to save. */
  onChange = () => {};

  constructor(readonly now: () => Date = () => new Date()) {}

  /** Fastest first. */
  of(track: TrackName, icy: boolean): readonly BestLap[] {
    return this.#tracks.get(keyOf(track, icy)) ?? [];
  }

  /** Does nothing unless it's the best of whoever drove it, and fast enough. */
  add(track: TrackName, icy: boolean, name: string, ticks: number) {
    const date = this.now().toISOString().slice(0, 10);
    const lap = { name, ticks, date };
    const best = ranked([...this.of(track, icy), lap]);
    if (!best.includes(lap)) return;
    this.#tracks.set(keyOf(track, icy), best);
    this.onChange();
  }

  /** To save. */
  get text() {
    return JSON.stringify(Object.fromEntries(this.#tracks), null, 2) + "\n";
  }

  /**
   * Add those that were saved, leaving out whatever is damaged. Throws if none
   * of it makes sense. Tracks that we don't know are kept: after going back to
   * an older version for a while, they're still there.
   */
  load(text: string) {
    const saved = JSON.parse(text);
    if (typeof saved !== "object" || !saved || Array.isArray(saved)) {
      throw new Error("These aren't lap times");
    }
    for (const [key, laps] of Object.entries(saved)) {
      const good = Array.isArray(laps) ? laps.flatMap(parseLap) : [];
      if (good.length === 0) continue;
      this.#tracks.set(key, ranked([...this.#tracks.get(key) ?? [], ...good]));
    }
  }
}

/** The best of everyone, fastest first. For the same time, whoever had it. */
function ranked(laps: BestLap[]) {
  const names = new Set<string>();
  return laps.sort((a, b) => a.ticks - b.ticks).filter(({ name }) => {
    if (names.has(name)) return false;
    names.add(name);
    return true;
  }).slice(0, MAX_BEST);
}

function parseLap(saved: unknown): BestLap[] {
  const { name, ticks, date } = (saved ?? {}) as Partial<BestLap>;
  if (typeof name !== "string" || typeof date !== "string") return [];
  const isTime = Number.isInteger(ticks) && ticks! > 0 && ticks! < MAX_TICKS;
  const isDate = /^\d{4}-\d\d-\d\d$/.test(date);
  const clean = cleanName(name);
  return isTime && isDate && clean
    ? [{ name: clean, ticks: ticks!, date }]
    : [];
}
