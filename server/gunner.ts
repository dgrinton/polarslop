/** Who a bot would hit if it fired now, so that it can pick its moment. */
import { blinkHits } from "../shared/blink.ts";
import { LEAP_REACH, preyOf } from "../shared/fave.ts";
import { nextAhead } from "../shared/snake.ts";
import { distanceToHairpin, progressAt } from "../shared/track.ts";
import {
  aimGun,
  aimMortar,
  castRay,
  isInFlame,
  laserHits,
  shotgunHit,
  widthOf,
} from "../shared/weapons.ts";
import { isAlive, type Racer, type World } from "../shared/world.ts";

/** Hold back if a team mate is this close to where a mortar would land. */
const BLAST_ROOM = 7;
/** Drop mines and oil for cars that are this far behind... */
const MIN_DROP_GAP = 6;
const MAX_DROP_GAP = 45;
/** ...and no further than this to either side of our path. */
const DROP_ASIDE = 5;
/** Flashbangs are for when an opponent is this close to a turn, or to us. */
const FLASH_TURN = 120;
const FLASH_NEAR = 60;
/** Snakes are for whoever is next on the track, if they're this close. */
const SNAKE_REACH = 60;

export const areFriends = (a: Racer, b: Racer) =>
  a.team !== null && a.team === b.team;

/** Everyone still in who the weapon would reach, or who'd run into it. */
function inLine(world: World, racer: Racer): Racer[] {
  const { weapon, car } = racer;
  const others = world.racers.filter((r) => r !== racer && isAlive(r));
  if (weapon === "machinegun") {
    const heading = aimGun(world, racer);
    const { target } = castRay(world, racer, { ...car, heading });
    return others.filter((r) => r === target);
  }
  if (weapon === "mortar") {
    const target = aimMortar(world, racer);
    if (!target) return [];
    return others.filter((r) =>
      r === target ||
      Math.hypot(r.car.x - target.car.x, r.car.z - target.car.z) < BLAST_ROOM
    );
  }
  if (weapon === "flamethrower") {
    return others.filter((r) => isInFlame(world, car, r.car, widthOf(r.car)));
  }
  if (weapon === "shotgun") {
    return others.filter((r) => shotgunHit(world, car, r.car));
  }
  if (weapon === "laser") {
    const hits = laserHits(world, racer);
    return others.filter((r) => hits.includes(r));
  }
  if (weapon === "blink") {
    const hits = blinkHits(world, racer);
    return others.filter((r) => hits.includes(r));
  }
  if (weapon === "snake") {
    const next = nextAhead(world, progressAt(car.x, car.z), racer.id);
    return next && next.gap < SNAKE_REACH ? [next.racer] : [];
  }
  if (weapon === "fave") {
    const prey = preyOf(world, racer);
    if (!prey) return [];
    const away = Math.hypot(prey.car.x - car.x, prey.car.z - car.z);
    return away < LEAP_REACH ? [prey] : [];
  }
  if (weapon === "flashbang") {
    // It blinds everyone, so it's worth it for those who need to see.
    return others.filter((r) => {
      const toTurn = distanceToHairpin(progressAt(r.car.x, r.car.z));
      return toTurn < FLASH_TURN ||
        Math.hypot(r.car.x - car.x, r.car.z - car.z) < FLASH_NEAR;
    });
  }
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  return others.filter((r) => {
    const [dx, dz] = [r.car.x - car.x, r.car.z - car.z];
    const behind = -(dx * sin + dz * cos);
    return behind > MIN_DROP_GAP && behind < MAX_DROP_GAP &&
      Math.abs(dx * cos - dz * sin) < DROP_ASIDE;
  });
}

/**
 * Whether firing would hit opponents ("good"), a team mate ("bad"), or nobody.
 * A flashbang is good if it blinds more opponents than team mates.
 */
export function judgeShot(world: World, racer: Racer): "good" | "bad" | null {
  const hit = inLine(world, racer);
  const friends = hit.filter((r) => areFriends(r, racer)).length;
  const enemies = hit.length - friends;
  if (racer.weapon === "flashbang" && enemies > friends) return "good";
  return friends > 0 ? "bad" : enemies > 0 ? "good" : null;
}
