/**
 * Weapon pickups. These live only on the server, so that clients can't know
 * what is in the next one.
 */
import { isAirborne } from "../shared/sim.ts";
import {
  LANE_WIDTH,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "../shared/track.ts";
import { giveWeapon, WEAPON_NAMES } from "../shared/weapons.ts";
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
 * Down the middle of each side lane, one after another. Out of reach from the
 * main road, so they're only for those who turn off.
 */
const LANE_X = TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2;
const LANE_BOXES = [-LANE_X, LANE_X].flatMap((x) =>
  [-15, 0, 15].map((z) => ({ x, z }))
);
const BOXES: Pickup[] = [
  ...ROWS.flatMap(({ x, z }) => OFFSETS.map((o) => ({ x: x + o, z }))),
  ...LANE_BOXES,
].map((place, id) => ({ id, ...place }));
/** Wide enough that a car can't slip between two boxes. */
const REACH = 2.5;
const RETURN_TICKS = 180;

export interface Pickup {
  id: number;
  x: number;
  z: number;
}

export class Pickups {
  /** Ticks until each box that was taken comes back. */
  #returning = new Map<number, number>();

  constructor(readonly random: () => number) {}

  /** On the track right now. */
  get available(): Pickup[] {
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
      if (r.weapon || !isAlive(r) || isAirborne(r.car)) continue;
      let found: Pickup | null = null;
      let nearest = REACH;
      for (const p of this.available) {
        const distance = Math.hypot(p.x - r.car.x, p.z - r.car.z);
        if (distance < nearest) [found, nearest] = [p, distance];
      }
      if (!found) continue;
      this.#returning.set(found.id, RETURN_TICKS);
      const pick = Math.floor(this.random() * WEAPON_NAMES.length);
      giveWeapon(r, WEAPON_NAMES[pick]);
    }
  }
}
