/** Revenge for knocked-out players: lock on to a car, then launch a missile. */
import { type Car, DT, hasFallen, TOP_SPEED } from "./sim.ts";
import {
  centreline,
  distanceToHairpin,
  isDrivable,
  LAP_LENGTH,
  progressAt,
  STRAIGHT_HALF,
  wallAlong,
} from "./track.ts";
import { explode, MUZZLE_HEIGHT, nextShotId, touchesCar } from "./weapons.ts";
import {
  type Effect,
  fromLeader,
  isAlive,
  MAX_IN_VIEW,
  type Missile,
  type Racer,
  type World,
} from "./world.ts";

/** The size of the reticle, which must be over a car, in half screen heights. */
export const LOCK_RADIUS = 0.30;
/** And for how long. */
export const LOCK_TICKS = 1.3 * 60;

/**
 * Cars can't be locked on to when they're off the screen: this much further from
 * the leader than MAX_IN_VIEW. Some screens show a little more than others.
 */
export const LOCK_LEEWAY = 15;

/** Between firing and the launch. */
export const LAUNCH_DELAY = 1 * 60;
/** How far behind its target a missile starts. */
const LAUNCH_DISTANCE = 50;
/** It starts further back still if any car would be closer than this. */
const LAUNCH_CLEARANCE = 25;
/**
 * Missiles come down on their target from above, this steeply, and only fly
 * level this close to it. So they pass over any car that's well behind it.
 */
const GLIDE_SLOPE = 0.3;
export const LEVEL_DISTANCE = 8;
/** The fastest they lose height, in metres per second. */
const SINK_SPEED = 15;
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

/** Players can't aim again until their missile is gone. */
export const hasMissile = (world: World, { id }: Racer) =>
  world.missiles.some((m) => m.owner === id);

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
      !hasMissile(world, r) &&
      Math.hypot(aim.right, aim.up) < LOCK_RADIUS
    ? world.racers.find((t) =>
      t.id === aim.car && isAlive(t) &&
      fromLeader(world, t) <= MAX_IN_VIEW + LOCK_LEEWAY
    )
    : undefined;
  if (!target) {
    r.target = null;
    r.lock = 0;
    return;
  }
  if (r.target !== target.id) r.lock = 0;
  r.target = target.id;
  r.lock = Math.min(LOCK_TICKS, r.lock + 1);
  if (fire && r.lock === LOCK_TICKS) r.launching = LAUNCH_DELAY;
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
      !hasFallen(car) &&
      Math.hypot(car.x - x, car.z - zAt(along)) < LAUNCH_CLEARANCE
    )
  ) along--;
  world.missiles.push({
    id: nextShotId(racer),
    owner: racer.id,
    target: target.id,
    x,
    y: heightAt(Math.abs(target.car.z - zAt(along))),
    z: zAt(along),
    heading: flip > 0 ? 0 : Math.PI,
    fuse: FUSE_TICKS,
    blind: 0,
  });
}

/** How high to fly at some distance from the target. */
const heightAt = (gap: number) =>
  MUZZLE_HEIGHT + Math.max(0, gap - LEVEL_DISTANCE) * GLIDE_SLOPE;

const distanceTo = ({ x, z }: Missile, car: Car) =>
  Math.hypot(car.x - x, car.z - z);

const targetOf = ({ target }: Missile, world: World) =>
  world.racers.find((r) => r.id === target && isAlive(r))?.car;

export function stepMissiles(world: World, effects: Effect[]) {
  const exploding = world.missiles.filter((m) => stepMissile(m, world));
  world.missiles = world.missiles.filter((m) => !exploding.includes(m));
  for (const m of exploding) effects.push(explode(world, m));
}

/** Advance a missile by one tick. Returns whether it goes off. */
function stepMissile(missile: Missile, world: World) {
  const blind = missile.blind > 0;
  if (blind) missile.blind--;
  const car = blind ? undefined : targetOf(missile, world);
  const step = speedOf(missile, car) * DT;
  const along = missile.z * Math.sign(Math.cos(missile.heading)) +
    STRAIGHT_HALF;
  if (along < 0) {
    // Not there yet. Come in over the wall and the yard.
    missile.z += Math.cos(missile.heading) * step;
    if (car) sinkTo(missile, heightAt(distanceTo(missile, car)));
    return false;
  }
  // When blinded, fly straight on, and level.
  if (!blind) steer(missile, step, car);

  const dx = Math.sin(missile.heading) * step;
  const dz = Math.cos(missile.heading) * step;
  const wall = wallAlong(world.walls, missile.x, missile.z, dx, dz);
  missile.x += dx * Math.min(1, wall);
  missile.z += dz * Math.min(1, wall);
  return wall <= 1 || --missile.fuse <= 0 ||
    !isDrivable(missile.x, missile.z) ||
    world.racers.some(({ car }) => !hasFallen(car) && touchesCar(missile, car));
}

function steer(missile: Missile, step: number, car?: Car) {
  // Without a target in sight, follow the track, and come down to crash.
  const seen = car && isInSight(missile, car) ? car : null;
  sinkTo(missile, seen ? heightAt(distanceTo(missile, seen)) : MUZZLE_HEIGHT);
  const aim = seen ??
    centreline(progressAt(missile.x, missile.z) + LOOK_AHEAD);
  const turn = Math.atan2(aim.x - missile.x, aim.z - missile.z) -
    missile.heading;
  const error = Math.atan2(Math.sin(turn), Math.cos(turn));
  const most = step / TURNING_CIRCLE;
  missile.heading += Math.max(-most, Math.min(most, error));
}

function sinkTo(missile: Missile, height: number) {
  missile.y = Math.min(
    missile.y,
    Math.max(height, missile.y - SINK_SPEED * DT),
  );
}

function speedOf(missile: Missile, car?: Car) {
  if (!car) return TOP_SPEED;
  const { heading } = missile;
  const gap = distanceTo(missile, car);
  const closing = CREEP_SPEED + Math.max(0, gap - CREEP_DISTANCE) * CATCH_UP;
  const pace = car.vx * Math.sin(heading) + car.vz * Math.cos(heading);
  return Math.max(MIN_SPEED, pace + Math.min(MAX_CLOSING_SPEED, closing));
}

/** Whether there's road all the way. */
function isInSight({ x, z }: Missile, car: Car) {
  return [0.2, 0.4, 0.6, 0.8].every((t) =>
    isDrivable(x + (car.x - x) * t, z + (car.z - z) * t)
  );
}
