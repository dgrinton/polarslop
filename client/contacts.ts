/** Where cars rub against each other, the walls and the ground. */
import { type Orientation, scrapes } from "../shared/body.ts";
import {
  BUMPER_OFFSET,
  BUMPER_RADIUS,
  type Car,
  CAR_HEIGHT,
  hasFallen,
  touchedWalls,
} from "../shared/sim.ts";
import type { Standing } from "../shared/track.ts";
import { groundAt } from "../shared/wharf.ts";

/**
 * In metres. Cars that lean on something keep bouncing off it a little, which
 * should still look like grinding along it.
 */
const MARGIN = 0.25;
const GROUND_MARGIN = 0.05;
/** How high up cars rub against walls and each other. */
const SIDE_HEIGHT = 0.55;

/** A car as it's drawn, with its real speed. */
export type Rubbing =
  & { id: number }
  & Pick<Car, "x" | "y" | "z" | "vx" | "vz">
  & Orientation;

export type Surface = "wall" | "ground" | "car";

export interface Contact {
  /** The same for as long as the same things touch. */
  key: string;
  /** What the car is touching. */
  kind: Surface;
  /** The car, or both of them. */
  ids: number[];
  x: number;
  y: number;
  z: number;
  /** How the surfaces move past each other, in metres per second. */
  speed: number;
  /** How the touching car, or both on average, moves. */
  vx: number;
  vz: number;
}

/** Every contact there is, whatever the speed. */
export function contactsOf(cars: Rubbing[], walls: Standing): Contact[] {
  const contacts: Contact[] = [];
  const up = cars.filter((c) => !hasFallen(c));
  for (const [i, a] of up.entries()) {
    const { id, vx, vz } = a;
    const speed = Math.hypot(vx, vz);
    touchedWalls(a, walls, MARGIN).forEach(({ x, z }, n) =>
      contacts.push({
        key: `${id} wall ${n}`,
        kind: "wall",
        ids: [id],
        x,
        y: a.y + SIDE_HEIGHT,
        z,
        speed,
        vx,
        vz,
      })
    );
    const ground = (x: number, z: number) => groundAt(x, z, walls);
    scrapes(a, ground, GROUND_MARGIN)
      .forEach(([x, y, z], n) =>
        contacts.push({
          key: `${id} ground ${n}`,
          kind: "ground",
          ids: [id],
          x,
          y,
          z,
          speed,
          vx,
          vz,
        })
      );
    for (const b of up.slice(i + 1)) {
      const at = bumpersTouch(a, b);
      if (!at) continue;
      contacts.push({
        key: `${id} car ${b.id}`,
        kind: "car",
        ids: [id, b.id],
        ...at,
        speed: Math.hypot(vx - b.vx, vz - b.vz),
        vx: (vx + b.vx) / 2,
        vz: (vz + b.vz) / 2,
      });
    }
  }
  return contacts;
}

/** In between the closest of their bumpers, if those touch. */
function bumpersTouch(a: Rubbing, b: Rubbing) {
  if (Math.abs(a.y - b.y) > CAR_HEIGHT) return null;
  let nearest = 2 * BUMPER_RADIUS + MARGIN;
  let at = null;
  const bumper = (car: Rubbing, offset: number) => ({
    x: car.x + Math.sin(car.heading) * offset,
    z: car.z + Math.cos(car.heading) * offset,
  });
  for (const i of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
    for (const j of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
      const [p, q] = [bumper(a, i), bumper(b, j)];
      const gap = Math.hypot(p.x - q.x, p.z - q.z);
      if (gap >= nearest) continue;
      nearest = gap;
      at = {
        x: (p.x + q.x) / 2,
        y: (a.y + b.y) / 2 + SIDE_HEIGHT,
        z: (p.z + q.z) / 2,
      };
    }
  }
  return at;
}
