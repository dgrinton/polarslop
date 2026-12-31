/**
 * Weapon pickups. These live only on the server, so that clients can't know
 * what is in the next one.
 */
import { isAirborne } from "../shared/sim.ts";
import {
  LANDING,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  RAMP_HEIGHT,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "../shared/track.ts";
import { giveWeapon, type Weapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { isAlive, type Racer } from "../shared/world.ts";

/** Distance from the pickups to the turn before or after them. */
const TURN_GAP = 15;
/** Where on the lap there are pickups, in the order cars reach them. */
const ROWS = [
  // Further from the turn than the others, to leave room for a starting grid.
  { x: -TURN_RADIUS, z: -STRAIGHT_HALF + 34 },
  { x: -TURN_RADIUS, z: STRAIGHT_HALF - TURN_GAP },
  { x: TURN_RADIUS, z: STRAIGHT_HALF - TURN_GAP },
  { x: TURN_RADIUS, z: -STRAIGHT_HALF + TURN_GAP },
];
/** Each row is four boxes side by side across the road. */
const OFFSETS = [-5.25, -1.75, 1.75, 5.25];
/**
 * Down the middle of each side lane: before the ramp, in the air after it, and
 * on the landing strip, beyond where the fastest cars come down. Out of reach
 * from the main road, so they're only for those who turn off.
 */
const LANE_X = TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2;
const LANE_BOXES = [
  { y: 0, z: 0 },
  { y: RAMP_HEIGHT + 0.7, z: LANE_HALF_LENGTH + 8 },
  { y: 0, z: LANDING.z2 - 18 },
];
/**
 * On their own in the outside corners of each yard, well off the line round the
 * turn: straight on past the first straight, and beside the way out. z is from
 * the end of the straights.
 */
const YARD_BOXES = [
  { x: -14.9, z: 23.9 },
  { x: 21.9, z: 16.9 },
];
const BOXES: Pickup[] = [
  ...ROWS.flatMap(({ x, z }) => OFFSETS.map((o) => ({ x: x + o, y: 0, z }))),
  // Laid out for the side where traffic goes towards +z.
  ...[1, -1].flatMap((way) =>
    LANE_BOXES.map(({ y, z }) => ({ x: -way * LANE_X, y, z: way * z }))
  ),
  ...[1, -1].flatMap((end) =>
    YARD_BOXES.map(({ x, z }) => ({
      x: end * x,
      y: 0,
      z: end * (STRAIGHT_HALF + z),
    }))
  ),
].map((place, id) => ({ id, ...place }));
/**
 * Wide enough that a car can't slip between two boxes. Big cars reach further,
 * but small ones don't reach less.
 */
const REACH = 2.5;
const RETURN_TICKS = 180;

export interface Pickup {
  id: number;
  x: number;
  /** Height above the road. Only cars in the air reach those that have any. */
  y: number;
  z: number;
}

export class Pickups {
  /** Ticks until each box that was taken comes back. */
  #returning = new Map<number, number>();
  /** What can be in the boxes. */
  #weapons = WEAPON_NAMES;

  constructor(readonly random: () => number) {}

  /** Leave these out of the boxes. */
  ban(banned: Weapon[]) {
    this.#weapons = WEAPON_NAMES.filter((w) => !banned.includes(w));
  }

  /** On the track right now. */
  get available(): Pickup[] {
    if (this.#weapons.length === 0) return [];
    return BOXES.filter((p) => !this.#returning.has(p.id));
  }

  reset() {
    this.#returning.clear();
  }

  tick(racers: Racer[]) {
    for (const [id, ticks] of this.#returning) {
      if (ticks > 1) this.#returning.set(id, ticks - 1);
      else this.#returning.delete(id);
    }
    for (const r of racers) {
      if (r.weapon || !isAlive(r)) continue;
      let found: Pickup | null = null;
      let nearest = REACH * Math.max(1, r.car.size);
      for (const p of this.available) {
        if (p.y === 0 && isAirborne(r.car)) continue;
        const { x, y, z } = r.car;
        const distance = Math.hypot(p.x - x, p.y - y, p.z - z);
        if (distance < nearest) [found, nearest] = [p, distance];
      }
      // Nobody can be two bombs at once.
      const weapons = this.#weapons.filter((w) => w !== "bomb" || r.fuse === 0);
      if (!found || weapons.length === 0) continue;
      this.#returning.set(found.id, RETURN_TICKS);
      const pick = Math.floor(this.random() * weapons.length);
      giveWeapon(r, weapons[pick]);
    }
  }
}
