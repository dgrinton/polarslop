/**
 * Blink: teleports a car a little way forwards. Whoever is right where it ends
 * up is blown into the air, and those who are only in the way get pushed aside.
 */
import { CAR_LENGTH } from "./body.ts";
import {
  applyExplosion,
  type Car,
  CAR_RADIUS,
  DT,
  hasFallen,
  overlapOf,
  sameHeight,
  touchedWalls,
} from "./sim.ts";
import { heightAbove, heightNear, type Standing } from "./track.ts";
import { BLAST_DAMAGE, hurt, knockbackOf, nextShotId } from "./weapons.ts";
import { groundAt } from "./wharf.ts";
import type { Effect, Racer, World } from "./world.ts";

/** In metres, whatever the size of the car. */
export const BLINK_DISTANCE = 15;
/** It blows up cars whose middle is closer than this, in car lengths. */
export const DIRECT_HIT = 1.0;
/**
 * For this long afterwards, the car goes through others while they're moved out
 * of its way, this fast. That has to be enough for the width of a car.
 */
export const BLINKING_TICKS = 15;
const NUDGE_SPEED = 12; // metres per second
/** How finely to look for room in front of a wall, in metres. */
const SEARCH_STEP = 0.05;
/** Touching a wall by less than this doesn't count. */
const LEEWAY = 1e-3;

type Spot = Pick<Car, "x" | "y" | "z" | "size">;

/** Move something out of any walls it's in, or null if it's in too deep. */
function pushOut(spot: Spot, walls: Standing): Spot | null {
  const at = { ...spot };
  // In a corner, one wall can push it into the other.
  for (let i = 0; i < 4; i++) {
    const [near] = touchedWalls(at, walls, -LEEWAY);
    if (!near) return at;
    const [dx, dz] = [at.x - near.x, at.z - near.z];
    const distance = Math.hypot(dx, dz);
    if (distance === 0) return null;
    const reach = CAR_RADIUS * at.size;
    at.x = near.x + dx / distance * reach;
    at.z = near.z + dz / distance * reach;
  }
  return touchedWalls(at, walls, -LEEWAY).length === 0 ? at : null;
}

/** The place nearest to where it's going that has no wall in it. */
function findRoom(car: Car, walls: Standing): { x: number; z: number } {
  const { x, y, z, size, heading } = car;
  const ahead = (distance: number) => ({
    x: x + Math.sin(heading) * distance,
    y,
    z: z + Math.cos(heading) * distance,
    size,
  });
  const wanted = ahead(BLINK_DISTANCE);
  // Under the road, there are no walls.
  if (hasFallen(car) || touchedWalls(wanted, walls, -LEEWAY).length === 0) {
    return wanted;
  }
  let best: { x: number; z: number } = car;
  let least = BLINK_DISTANCE;
  const steps = Math.ceil(BLINK_DISTANCE / SEARCH_STEP);
  for (let i = steps; i > 0; i--) {
    const at = pushOut(ahead(BLINK_DISTANCE * i / steps), walls);
    // Never further than usual, or it could come out behind the wall.
    if (!at || Math.hypot(at.x - x, at.z - z) > BLINK_DISTANCE) continue;
    const off = Math.hypot(at.x - wanted.x, at.z - wanted.z);
    if (off < least) [best, least] = [at, off];
  }
  return best;
}

/** Where a car would end up if it blinked now. */
export function blinkTo({ walls }: World, car: Car) {
  const { x, z } = findRoom(car, walls);
  // Up onto a ramp, but not out of the sea.
  const ground = hasFallen(car) ? null : groundAt(x, z, walls);
  const road = heightNear(x, z);
  return {
    x,
    y: Math.max(road + heightAbove(car), ground?.y ?? -Infinity),
    z,
  };
}

/** Everyone who'd be blown up by that. */
export function blinkHits(
  world: World,
  racer: Racer,
  to = blinkTo(world, racer.car),
) {
  const { size } = racer.car;
  return world.racers.filter((r) =>
    r !== racer && !hasFallen(r.car) && sameHeight(r.car, { y: to.y, size }) &&
    Math.hypot(r.car.x - to.x, r.car.z - to.z) <
      DIRECT_HIT * CAR_LENGTH * (r.car.size + size) / 2
  );
}

export function blink(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const { x, y, z, vx, vz, heading, pitch, roll, size } = car;
  const to = blinkTo(world, car);
  const hits = blinkHits(world, racer, to);
  effects.push({
    ...{ kind: "blink", id: nextShotId(racer), x, y, z },
    ...{ toX: to.x, toY: to.y, toZ: to.z },
    ...{ vx, vz, heading, pitch, roll, size },
  });
  Object.assign(car, to);
  racer.blinks++;
  racer.blinking = BLINKING_TICKS;
  // Like a mine, but it leaves everyone else alone.
  for (const r of hits) {
    const strength = applyExplosion(
      r.car,
      to.x,
      to.y,
      to.z,
      knockbackOf(world),
    );
    hurt(world, r, strength * BLAST_DAMAGE);
  }
  if (hits.length > 0) {
    effects.push({ kind: "boom", id: nextShotId(racer), ...to });
  }
}

/** Move a car sideways for a tick, if it's in the way of one that blinked. */
export function makeRoom(blinked: Car, other: Car) {
  if (!overlapOf(blinked, other)) return;
  const left = { x: Math.cos(blinked.heading), z: -Math.sin(blinked.heading) };
  const aside = (other.x - blinked.x) * left.x + (other.z - blinked.z) * left.z;
  const step = (aside < 0 ? -1 : 1) * NUDGE_SPEED * DT *
    (blinked.size + other.size) / 2;
  other.x += left.x * step;
  other.z += left.z * step;
}
