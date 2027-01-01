/**
 * Weapon pickups. These live only on the server, so that clients can't know
 * what is in the next one.
 */
import { isAirborne } from "../shared/sim.ts";
import { PICKUP_SPOTS } from "../shared/track.ts";
import { giveWeapon, type Weapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { isAlive, type Racer } from "../shared/world.ts";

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
    return PICKUP_SPOTS.map(({ x, y, z }, id) => ({ id, x, y, z }))
      .filter((p) => !this.#returning.has(p.id));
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
        if (!PICKUP_SPOTS[p.id].isHigh && isAirborne(r.car)) continue;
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
