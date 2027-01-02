/** Revenge for knocked-out players: lock on to a car, then launch a missile. */
import { touchesFragile } from "./fragile.ts";
import { type Car, DT, hasFallen, IDLE, topSpeed } from "./sim.ts";
import { rightOf } from "./guide.ts";
import {
  besideTrack,
  centreline,
  distanceToBend,
  headingAt,
  heightNear,
  isDrivable,
  isOn,
  progressAt,
  roomFrom,
  wallAlong,
} from "./track.ts";
import { viewOf } from "./view.ts";
import {
  explode,
  MINE_BLAST_DISTANCE,
  MUZZLE_HEIGHT,
  nextShotId,
  PROJECTILE_RADIUS,
  setOffMines,
  touchesCar,
} from "./weapons.ts";
import {
  type Effect,
  fromLeader,
  isAlive,
  MAX_IN_VIEW,
  type Missile,
  type Racer,
  type Watcher,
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
/** From being knocked out until locking on for the first time. */
export const FIRST_COOLDOWN = 5 * 60;
/** From when a missile goes off until its owner can lock on again. */
export const COOLDOWN = 5 * 60;
/**
 * Missiles come from the camera, as if it were a helicopter: from this far
 * behind it, and lower, so that they fly into view under it.
 */
const LAUNCH_BEHIND = 20;
/** This part of the way up from the road to the camera. */
const LAUNCH_HEIGHT = 0.5;
/**
 * Missiles come down soon after the launch, then chase low: only this much higher
 * per metre from their target, and level once they're this close to it. So they
 * hit any car in between.
 */
const GLIDE_SLOPE = 0.06;
const LEVEL_DISTANCE = 8;
/** How fast they come down after the launch, in metres per second. */
const SINK_SPEED = 15;
/**
 * Missiles always fly at this speed: 5 km/h faster than a car that's flat out.
 * So they only creep up on those, but soon catch anyone who slows down.
 */
export const missileSpeed = () => topSpeed() + 5 / 3.6;
/** The tightest they can turn, in metres. The wider, the easier to dodge. */
const TURNING_CIRCLE = 60;
/** In the bends they aim for where a car will be, up to this many seconds ahead. */
const MAX_LEAD = 0.5;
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

/** Their shots count up from far below 0, so that no car's ever have their ids. */
const WATCHER_SHOTS = -1e9;
export const createWatcher = (id: number): Watcher => ({
  id,
  input: { ...IDLE },
  shots: WATCHER_SHOTS,
  target: null,
  lock: 0,
  launching: 0,
  cooldown: 0,
});

/** Players can't aim again until their missile is gone. */
export const hasMissile = (world: World, { id }: Pick<Racer, "id">) =>
  world.missiles.some((m) => m.owner === id);

const isInReach = (world: World, target: Racer) =>
  isAlive(target) && fromLeader(world, target) <= MAX_IN_VIEW + LOCK_LEEWAY;

/** Let everyone who's out aim, or is watching, and fire once locked on. */
export function stepTargeting(world: World) {
  const { racers, watcher } = world;
  for (const r of watcher ? [...racers, watcher] : racers) {
    if (r.launching > 0) prepareLaunch(world, r);
    else aim(world, r);
  }
}

function aim(world: World, r: Racer | Watcher) {
  const isDriving = "car" in r && isAlive(r);
  if (isDriving) r.cooldown = FIRST_COOLDOWN;
  else if (hasMissile(world, r)) {
    // Those who are watching only have to wait until it's gone.
    r.cooldown = r === world.watcher ? 1 : COOLDOWN;
  } else if (r.cooldown > 0) r.cooldown--;
  const { aim, fire } = r.input;
  const target = world.deathMissiles && !isDriving &&
      world.locked === 0 && aim &&
      r.cooldown === 0 &&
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
 * Count down to the launch. It's off if the target's knocked out, or leaves the
 * screen.
 */
function prepareLaunch(world: World, r: Racer | Watcher) {
  const target = world.racers.find((t) =>
    t.id === r.target && isInReach(world, t)
  );
  if (target) {
    if (--r.launching > 1) return;
    launch(world, r, target);
  }
  r.launching = 0;
  r.lock = 0;
}

function launch(
  world: World,
  racer: Racer | Watcher,
  { id, car }: Racer,
) {
  const view = viewOf(world);
  if (!view) return;
  const { sideways, up } = placeOf(racer.id);
  const sin = Math.sin(view.heading), cos = Math.cos(view.heading);
  const x = view.x - sin * LAUNCH_BEHIND + cos * sideways;
  const z = view.z - cos * LAUNCH_BEHIND - sin * sideways;
  const road = heightNear(view.x, view.z);
  world.missiles.push({
    id: nextShotId(racer),
    owner: racer.id,
    target: id,
    x,
    y: road + (view.y - road) * LAUNCH_HEIGHT + up,
    z,
    heading: Math.atan2(car.x - x, car.z - z),
    fuse: FUSE_TICKS,
    blind: 0,
  });
}

/** How high above the road to fly, at some distance from the target. */
const heightAt = (gap: number) =>
  MUZZLE_HEIGHT + Math.max(0, gap - LEVEL_DISTANCE) * GLIDE_SLOPE;

/** Someone's place in the formation, in metres. */
function placeOf(owner: number) {
  const [sideways, up] = FORMATION.at(owner % FORMATION.length)!;
  return { sideways: sideways * SPACING.sideways, up: up * SPACING.up };
}

/** From the middle of the formation to its sides, in metres. */
const HALF_WIDTH = Math.max(...FORMATION.map(([s]) => s)) * SPACING.sideways;

/** How spread out the formation is, from 0 to 1. */
function spreadOf(missile: Missile, car: Car) {
  const gap = distanceTo(missile, car);
  const spread = (gap - CLOSED_DISTANCE) / (SPREAD_DISTANCE - CLOSED_DISTANCE);
  // When it's catching up fast, it needs room to turn towards the target.
  const closing = Math.max(1, missileSpeed() - paceOf(missile, car));
  const run = gap * missileSpeed() / closing;
  const room = run ** 2 / (4 * TURNING_CIRCLE * 2 * HALF_WIDTH);
  return Math.max(0, Math.min(1, spread, room));
}

/** Where to fly to, for a missile to keep its place on the way to its target. */
function aimFor(missile: Missile, car: Car) {
  const gap = distanceTo(missile, car);
  const spread = spreadOf(missile, car);
  const part = CLOSED + (1 - CLOSED) * spread;
  const { sideways, up } = placeOf(missile.owner);
  const y = heightAt(gap) + up * part;
  const spot = {
    x: car.x + sideways * part * Math.cos(missile.heading),
    z: car.z - sideways * part * Math.sin(missile.heading),
  };
  const { progress, aside: off } = besideTrack(car.x, car.z);
  // There's room to spare in the bends.
  if (distanceToBend(progress) === 0) {
    const lead = Math.min(MAX_LEAD, gap / missileSpeed());
    return { x: spot.x + car.vx * lead, y, z: spot.z + car.vz * lead };
  }
  const right = rightOf(headingAt(progress));
  const shift = (spot.x - car.x) * right.x + (spot.z - car.z) * right.z;
  // Cars in a side lane are further out than the edge of the road.
  const edge = Math.max(roomFrom(progress), Math.abs(off)) - EDGE_MARGIN;
  const within = (x: number, most: number) =>
    Math.max(-most, Math.min(most, x));
  // Next to an edge, the whole formation moves over, until it closes up.
  const over = within(off, edge - HALF_WIDTH * part) - off;
  const more = within(off + over * spread + shift, edge) - off - shift;
  return { x: spot.x + right.x * more, y, z: spot.z + right.z * more };
}

const distanceTo = ({ x, z }: Missile, car: Car) =>
  Math.hypot(car.x - x, car.z - z);

/** The car it's following. Once it has flown past, it doesn't turn back. */
function targetOf({ target, x, z, heading }: Missile, world: World) {
  const car = world.racers.find((r) => r.id === target && isAlive(r))?.car;
  const ahead = car &&
    (car.x - x) * Math.sin(heading) + (car.z - z) * Math.cos(heading);
  return ahead && ahead > 0 ? car : undefined;
}

export function stepMissiles(world: World, effects: Effect[]) {
  const exploding = world.missiles.filter((m) => stepMissile(m, world));
  world.missiles = world.missiles.filter((m) => !exploding.includes(m));
  for (const m of exploding) {
    effects.push(explode(world, m));
    setOffMines(world, m, MINE_BLAST_DISTANCE, effects);
  }
}

/** Advance a missile by one tick. Returns whether it goes off. */
function stepMissile(missile: Missile, world: World) {
  const blind = missile.blind > 0;
  if (blind) missile.blind--;
  const car = blind ? undefined : targetOf(missile, world);
  const step = missileSpeed() * DT;
  // When blinded, fly straight on, and level.
  if (!blind) steer(missile, step, world, car);

  const dx = Math.sin(missile.heading) * step;
  const dz = Math.cos(missile.heading) * step;
  const wall = wallAlong(world.walls, missile.x, missile.z, dx, dz, missile.y);
  const before = heightNear(missile.x, missile.z);
  missile.x += dx * Math.min(1, wall);
  missile.z += dz * Math.min(1, wall);
  // Go up and down with the road. Where that's suddenly another part of it,
  // not all at once.
  const climb = heightNear(missile.x, missile.z) - before;
  missile.y += Math.max(-step, Math.min(step, climb));
  return wall <= 1 || --missile.fuse <= 0 ||
    // They can fly over the sea, but only after someone.
    (!car && !isDrivable(missile.x, missile.z)) ||
    touchesFragile(world, missile, PROJECTILE_RADIUS) ||
    world.racers.some(({ car }) => !hasFallen(car) && touchesCar(missile, car));
}

/** With rock in the way, go round by the road. */
const isHidden = ({ walls }: World, { x, y, z }: Missile, car: Car) =>
  isOn("mountain") && wallAlong(walls, x, z, car.x - x, car.z - z, y) <= 1;

function steer(
  missile: Missile,
  step: number,
  world: World,
  car?: Car,
) {
  // Without a target, follow the track, and come down to crash.
  const seen = car ? aimFor(missile, car) : null;
  sinkTo(missile, seen ? seen.y : MUZZLE_HEIGHT);
  const aim = (car && !isHidden(world, missile, car) ? seen : null) ??
    centreline(progressAt(missile.x, missile.z) + LOOK_AHEAD);
  const turn = Math.atan2(aim.x - missile.x, aim.z - missile.z) -
    missile.heading;
  const error = Math.atan2(Math.sin(turn), Math.cos(turn));
  const most = step / TURNING_CIRCLE;
  missile.heading += Math.max(-most, Math.min(most, error));
}

function sinkTo(missile: Missile, height: number) {
  const lowest = heightNear(missile.x, missile.z) + height;
  missile.y = Math.min(
    missile.y,
    Math.max(lowest, missile.y - SINK_SPEED * DT),
  );
}

/** How fast a car moves the way a missile is flying. */
const paceOf = ({ heading }: Missile, { vx, vz }: Car) =>
  vx * Math.sin(heading) + vz * Math.cos(heading);
