/**
 * Weapon pickups. These live only on the server, so that clients can't know
 * what is in the next one.
 */
import { isAirborne } from "../shared/sim.ts";
import { START_LINE_Z, STRAIGHT_HALF, TURN_RADIUS } from "../shared/track.ts";
import { giveWeapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { isAlive, type Racer } from "../shared/world.ts";

/** Distance from the pickups to the turn before or after them. */
const TURN_GAP = 15;
/** Where on the lap there are pickups, in the order cars reach them. */
const ROWS = [
  // Just past the start line, which is also just after a turn. There's no row
  // right at the turn, because that's where the cars start.
  { x: -TURN_RADIUS, z: START_LINE_Z + 6 },
  { x: -TURN_RADIUS, z: STRAIGHT_HALF - TURN_GAP },
  { x: TURN_RADIUS, z: STRAIGHT_HALF - TURN_GAP },
  { x: TURN_RADIUS, z: -STRAIGHT_HALF + TURN_GAP },
];
/** Each row is four boxes side by side across the road. */
const OFFSETS = [-5.25, -1.75, 1.75, 5.25];
const BOXES: Pickup[] = ROWS.flatMap(({ x, z }, row) =>
  OFFSETS.map((offset, i) => ({
    id: row * OFFSETS.length + i,
    x: x + offset,
    z,
  }))
);
/** Wide enough that a car can't slip between two boxes. */
const REACH = 2.5;
const RETURN_TICKS = 180;
/** How long a player must wait between boxes. */
const COOLDOWN_TICKS = 5 * 60;

export interface Pickup {
  id: number;
  x: number;
  z: number;
}

export class Pickups {
  /** Ticks until each box that was taken comes back. */
  #returning = new Map<number, number>();
  #tick = 0;
  /** The tick from which each player may take another box. */
  #readyAt = new WeakMap<Racer, number>();

  constructor(readonly random: () => number) {}

  /** On the track right now. */
  get available(): Pickup[] {
    return BOXES.filter((p) => !this.#returning.has(p.id));
  }

  reset() {
    this.#returning.clear();
    this.#readyAt = new WeakMap();
  }

  tick(racers: Racer[]) {
    this.#tick++;
    for (const [id, ticks] of this.#returning) {
      if (ticks > 1) this.#returning.set(id, ticks - 1);
      else this.#returning.delete(id);
    }
    for (const r of racers) {
      if (r.weapon || !isAlive(r) || isAirborne(r.car)) continue;
      if (this.#tick < (this.#readyAt.get(r) ?? 0)) continue;
      let found: Pickup | null = null;
      let nearest = REACH;
      for (const p of this.available) {
        const distance = Math.hypot(p.x - r.car.x, p.z - r.car.z);
        if (distance < nearest) [found, nearest] = [p, distance];
      }
      if (!found) continue;
      this.#returning.set(found.id, RETURN_TICKS);
      this.#readyAt.set(r, this.#tick + COOLDOWN_TICKS);
      const pick = Math.floor(this.random() * WEAPON_NAMES.length);
      giveWeapon(r, WEAPON_NAMES[pick]);
    }
  }
}
