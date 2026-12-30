/** Revenge for knocked-out players: lock on to a car, then launch a missile. */
import { type Car, DT, hasFallen, TOP_SPEED } from "./sim.ts";
import {
  centreline,
  distanceToHairpin,
  isDrivable,
  LAP_LENGTH,
  progressAt,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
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
/**
 * Missiles fly in formation, so that they don't overlap. Nobody has two at once,
 * so each player has their own place in it: how far sideways and up, times the
 * spacing in metres.
 */
const FORMATION = [
  [-1, 0],
  [1, 0],
  [0, 1],
  [-2, 1],
  [2, 1],
  [-3, 0],
  [3, 0],
  [0, 2],
];
const SPACING = { sideways: 0.9, up: 1.1 };
/** It closes up between these distances from the target, to this part. */
const SPREAD_DISTANCE = 10;
const CLOSED_DISTANCE = 3;
const CLOSED = 0.3;
/** How far to keep from the edge of the road, to clear the posts of arches. */
const EDGE_MARGIN = 0.9;
const FUSE_TICKS = 15 * 60;

/** Players can't aim again until their missile is gone. */
export const hasMissile = (world: World, { id }: Racer) =>
  world.missiles.some((m) => m.owner === id);

const isInReach = (world: World, target: Racer) =>
  isAlive(target) && fromLeader(world, target) <= MAX_IN_VIEW + LOCK_LEEWAY;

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
    ? world.racers.find((t) => t.id === aim.car && isInReach(world, t))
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
 * It's off if the target's knocked out, or leaves the screen.
 */
function prepareLaunch(world: World, r: Racer) {
  const target = world.racers.find((t) =>
    t.id === r.target && isInReach(world, t)
  );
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
  const { sideways, up } = placeOf(racer.id);
  world.missiles.push({
    id: nextShotId(racer),
    owner: racer.id,
    target: target.id,
    x: x + sideways,
    y: heightAt(Math.abs(target.car.z - zAt(along))) + up,
    z: zAt(along),
    heading: flip > 0 ? 0 : Math.PI,
    fuse: FUSE_TICKS,
    blind: 0,
  });
}

/** How high to fly at some distance from the target. */
const heightAt = (gap: number) =>
  MUZZLE_HEIGHT + Math.max(0, gap - LEVEL_DISTANCE) * GLIDE_SLOPE;

/** Someone's place in the formation, in metres. */
function placeOf(owner: number) {
  const [sideways, up] = FORMATION[owner % FORMATION.length];
  return { sideways: sideways * SPACING.sideways, up: up * SPACING.up };
}

/** From the middle of the formation to its sides, in metres. */
const HALF_WIDTH = Math.max(...FORMATION.map(([s]) => s)) * SPACING.sideways;

/** How spread out the formation is, from 0 to 1. */
function spreadOf(missile: Missile, car: Car) {
  const gap = distanceTo(missile, car);
  const spread = (gap - CLOSED_DISTANCE) / (SPREAD_DISTANCE - CLOSED_DISTANCE);
  // When it's catching up fast, it needs room to turn towards the target.
  const speed = speedOf(missile, car);
  const run = gap * speed / (speed - paceOf(missile, car));
  const room = run ** 2 / (4 * TURNING_CIRCLE * 2 * HALF_WIDTH);
  return Math.max(0, Math.min(1, spread, room));
}

/** Where to fly to, for a missile to keep its place on the way to its target. */
function aimFor(missile: Missile, car: Car) {
  const gap = distanceTo(missile, car);
  const spread = spreadOf(missile, car);
  const part = CLOSED + (1 - CLOSED) * spread;
  const { sideways, up } = placeOf(missile.owner);
  const middle = Math.sign(car.x) * TURN_RADIUS;
  const off = car.x - middle;
  // Cars in a side lane are further out than the edge of the road.
  const edge = Math.max(TRACK_HALF_WIDTH, Math.abs(off)) - EDGE_MARGIN;
  const within = (x: number, most: number) =>
    Math.max(-most, Math.min(most, x));
  // Next to an edge, the whole formation moves over, until it closes up.
  const over = within(off, edge - HALF_WIDTH * part) - off;
  return {
    x: middle + within(off + over * spread + sideways * part, edge),
    y: heightAt(gap) + up * part,
    z: car.z,
  };
}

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
    if (car) sinkTo(missile, aimFor(missile, car).y);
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
  const seen = car && isInSight(missile, car) ? aimFor(missile, car) : null;
  sinkTo(missile, seen ? seen.y : MUZZLE_HEIGHT);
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
  const gap = distanceTo(missile, car);
  const closing = CREEP_SPEED + Math.max(0, gap - CREEP_DISTANCE) * CATCH_UP;
  const pace = paceOf(missile, car);
  return Math.max(MIN_SPEED, pace + Math.min(MAX_CLOSING_SPEED, closing));
}

/** How fast a car moves the way a missile is flying. */
const paceOf = ({ heading }: Missile, { vx, vz }: Car) =>
  vx * Math.sin(heading) + vz * Math.cos(heading);

/** Whether there's road all the way. */
function isInSight({ x, z }: Missile, car: Car) {
  return [0.2, 0.4, 0.6, 0.8].every((t) =>
    isDrivable(x + (car.x - x) * t, z + (car.z - z) * t)
  );
}
