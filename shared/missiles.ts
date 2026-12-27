/** Revenge for knocked-out players: lock on to a car, then launch a missile. */
import { DT, isOut, TOP_SPEED } from "./sim.ts";
import {
  centreline,
  distanceToHairpin,
  isOverRoad,
  LAP_LENGTH,
  progressAt,
  STRAIGHT_HALF,
  wallAlong,
} from "./track.ts";
import { explode, MUZZLE_HEIGHT, nextShotId, touchesCar } from "./weapons.ts";
import {
  type Effect,
  isAlive,
  type Missile,
  type Racer,
  type World,
} from "./world.ts";

/** The size of the reticle, which must be over a car, in half screen heights. */
export const LOCK_RADIUS = 0.15;
/** And for how long. */
export const LOCK_TICKS = 1.5 * 60;

/** Between firing and the launch. */
export const LAUNCH_DELAY = 1 * 60;
/** How far behind its target a missile starts. */
const LAUNCH_DISTANCE = 50;
/** It starts further back still if any car would be closer than this. */
const LAUNCH_CLEARANCE = 25;
/** Missiles that start before the straight glide down to it, this steeply. */
const GLIDE_SLOPE = 0.25;
/**
 * Missiles match their target's speed, plus a closing speed. They catch up fast
 * until they're about on screen, then creep the rest of the way.
 */
const CREEP_DISTANCE = 20;
const CREEP_SPEED = 4;
/** Extra closing speed for each metre beyond the creep distance. */
const CATCH_UP = 3;
const MAX_CLOSING_SPEED = 30;
const MIN_SPEED = 30;
/** In metres. Far too wide to get round the turns, whatever the speed. */
const TURNING_CIRCLE = 60;
const LOOK_AHEAD = 20;
const FUSE_TICKS = 15 * 60;

/** Let everyone who's out aim, and fire once locked on. */
export function stepTargeting(world: World) {
  for (const r of world.racers) {
    if (r.launching > 0) prepareLaunch(world, r);
    else aim(world, r);
  }
}

function aim(world: World, r: Racer) {
  const { aim, fire } = r.input;
  const target = !isAlive(r) && world.locked === 0 && aim &&
      Math.hypot(aim.right, aim.up) < LOCK_RADIUS
    ? world.racers.find((t) => t.id === aim.car && isAlive(t))
    : undefined;
  if (!target) {
    r.target = null;
    r.lock = 0;
    return;
  }
  if (r.target !== target.id) r.lock = 0;
  r.target = target.id;
  r.lock = Math.min(LOCK_TICKS, r.lock + 1);
  // One at a time each.
  const flying = world.missiles.some((m) => m.owner === r.id);
  if (fire && r.lock === LOCK_TICKS && !flying) r.launching = LAUNCH_DELAY;
}

/**
 * Count down to the launch, then hold it until the target is on a straight.
 * It's off if the target's knocked out.
 */
function prepareLaunch(world: World, r: Racer) {
  const target = world.racers.find((t) => t.id === r.target && isAlive(t));
  if (target) {
    if (r.launching > 1) r.launching--;
    if (r.launching > 1 || !isOnStraight(target)) return;
    launch(world, r, target);
  }
  r.launching = 0;
  r.lock = 0;
}

const isOnStraight = ({ car }: Racer) =>
  distanceToHairpin(progressAt(car.x, car.z)) > 0;

function launch(world: World, racer: Racer, target: Racer) {
  const half = LAP_LENGTH / 2;
  const progress = progressAt(target.car.x, target.car.z);
  const flip = progress < half ? 1 : -1;
  const x = centreline(progress - progress % half).x;
  // Metres from the start of the target's straight. It may be negative.
  let along = progress % half - LAUNCH_DISTANCE;
  const zAt = (along: number) => (along - STRAIGHT_HALF) * flip;
  while (
    world.racers.some(({ car }) =>
      !isOut(car) &&
      Math.hypot(car.x - x, car.z - zAt(along)) < LAUNCH_CLEARANCE
    )
  ) along--;
  world.missiles.push({
    id: nextShotId(racer),
    owner: racer.id,
    target: target.id,
    x,
    y: heightAt(along),
    z: zAt(along),
    heading: flip > 0 ? 0 : Math.PI,
    fuse: FUSE_TICKS,
  });
}

const heightAt = (along: number) =>
  MUZZLE_HEIGHT + Math.max(0, -along) * GLIDE_SLOPE;

export function stepMissiles(world: World, effects: Effect[]) {
  const exploding = world.missiles.filter((m) => stepMissile(m, world));
  world.missiles = world.missiles.filter((m) => !exploding.includes(m));
  for (const m of exploding) effects.push(explode(world, m));
}

/** Advance a missile by one tick. Returns whether it goes off. */
function stepMissile(missile: Missile, world: World) {
  const step = speedOf(missile, world) * DT;
  const along = missile.z * Math.sign(Math.cos(missile.heading)) +
    STRAIGHT_HALF;
  if (along < 0) {
    // Not there yet. Come in over the wall and the yard.
    missile.z += Math.cos(missile.heading) * step;
    missile.y = heightAt(along + step);
    return false;
  }
  const aim = aimPoint(missile, world);
  const turn = Math.atan2(aim.x - missile.x, aim.z - missile.z) -
    missile.heading;
  const error = Math.atan2(Math.sin(turn), Math.cos(turn));
  const most = step / TURNING_CIRCLE;
  missile.heading += Math.max(-most, Math.min(most, error));

  const dx = Math.sin(missile.heading) * step;
  const dz = Math.cos(missile.heading) * step;
  const wall = wallAlong(missile.x, missile.z, dx, dz);
  missile.x += dx * Math.min(1, wall);
  missile.z += dz * Math.min(1, wall);
  return wall <= 1 || --missile.fuse <= 0 ||
    !isOverRoad(missile.x, missile.z) ||
    world.racers.some(({ car }) => !isOut(car) && touchesCar(missile, car));
}

function speedOf({ x, z, heading, target }: Missile, world: World) {
  const car = world.racers.find((r) => r.id === target && isAlive(r))?.car;
  if (!car) return TOP_SPEED;
  const gap = Math.hypot(car.x - x, car.z - z);
  const closing = CREEP_SPEED + Math.max(0, gap - CREEP_DISTANCE) * CATCH_UP;
  const pace = car.vx * Math.sin(heading) + car.vz * Math.cos(heading);
  return Math.max(MIN_SPEED, pace + Math.min(MAX_CLOSING_SPEED, closing));
}

/** Straight at the target if there's road all the way, else along the track. */
function aimPoint({ x, z, target }: Missile, world: World) {
  const car = world.racers.find((r) => r.id === target && isAlive(r))?.car;
  if (car) {
    const clear = [0.2, 0.4, 0.6, 0.8].every((t) =>
      isOverRoad(x + (car.x - x) * t, z + (car.z - z) * t)
    );
    if (clear) return car;
  }
  return centreline(progressAt(x, z) + LOOK_AHEAD);
}
