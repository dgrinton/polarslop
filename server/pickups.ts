/**
 * Weapon pickups. These live only on the server, so that clients can't know
 * where the next one will be or what is in it.
 */
import { isAirborne } from "../shared/sim.ts";
import {
  centreline,
  LAP_LENGTH,
  progressAt,
  START_LINE_Z,
  TURN_RADIUS,
} from "../shared/track.ts";
import { giveWeapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { isAlive, type Racer } from "../shared/world.ts";

const COUNT = 4;
const REACH = 2.5;
const RETURN_TICKS = 180;
/** Least distance between two pickups, measured along the lap. */
const SPACING = LAP_LENGTH / 8;
const MAX_OFFSET = 4;

/** The first pickup is always here, just past the start line. */
const FIRST = { x: -TURN_RADIUS, z: START_LINE_Z + 6 };

export interface Pickup {
  id: number;
  x: number;
  z: number;
}

export class Pickups {
  /** On the track right now. */
  available: Pickup[] = [];
  /** Taken, and the ticks until each comes back. */
  #returning = new Map<number, number>();

  constructor(readonly random: () => number) {
    this.reset();
  }

  reset() {
    this.available = [];
    this.#returning.clear();
    for (let id = 0; id < COUNT; id++) this.#place(id);
  }

  tick(racers: Racer[]) {
    for (const [id, ticks] of this.#returning) {
      if (ticks > 1) this.#returning.set(id, ticks - 1);
      else {
        this.#returning.delete(id);
        this.#place(id);
      }
    }
    for (const r of racers) {
      if (!isAlive(r) || isAirborne(r.car)) continue;
      const found = this.available.find((p) =>
        Math.hypot(p.x - r.car.x, p.z - r.car.z) < REACH
      );
      if (!found) continue;
      this.available = this.available.filter((p) => p !== found);
      this.#returning.set(found.id, RETURN_TICKS);
      giveWeapon(
        r,
        WEAPON_NAMES[Math.floor(this.random() * WEAPON_NAMES.length)],
      );
    }
  }

  #place(id: number) {
    this.available.push({ id, ...(id === 0 ? FIRST : this.#randomSpot()) });
  }

  #randomSpot() {
    // The first pickup's place counts as taken even while it's away.
    const taken = [FIRST, ...this.available].map((p) => progressAt(p.x, p.z));
    let progress;
    do progress = this.random() * LAP_LENGTH; while (
      taken.some((t) => {
        const gap = Math.abs(t - progress!);
        return Math.min(gap, LAP_LENGTH - gap) < SPACING;
      })
    );
    const { x, z } = centreline(progress);
    const ahead = centreline(progress + 0.1);
    const length = Math.hypot(ahead.x - x, ahead.z - z);
    const offset = (this.random() * 2 - 1) * MAX_OFFSET;
    return {
      x: x + (ahead.z - z) / length * offset,
      z: z - (ahead.x - x) / length * offset,
    };
  }
}
