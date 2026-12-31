/**
 * Fave: a giant stick man who runs after whoever is in the lead, and jumps on
 * them. The same rules as in sim.ts apply: no clocks and no randomness. The
 * server decides when it turns up, and where it wanders (Fave.aside): see
 * game.ts.
 */
import {
  applyExplosion,
  type Car,
  CAR_HEIGHT,
  CAR_RADIUS,
  DT,
  GRAVITY,
  hasFallen,
  TOP_SPEED,
} from "./sim.ts";
import { centreline } from "./track.ts";
import { hurt, knockbackOf } from "./weapons.ts";
import { type Effect, leaderOf, type Racer, type World } from "./world.ts";

/** About three cars tall. */
export const FAVE_HEIGHT = 3 * CAR_HEIGHT;
/** How fast it runs, in m/s: slower than a car flat out... */
export const RUN_SPEED = 0.7 * TOP_SPEED;
/** ...but up to this much faster when it's been left this far behind. */
const CATCH_UP = 0.8;
const FAR_BEHIND = 80;
/** How quickly it gets going and stops, in m/s². */
const ACCEL = 45;
/** It jumps once the leader is this close. */
export const JUMP_RANGE = 24;
/** It crouches for this long first, and rests for this long after landing. */
export const CROUCH_TICKS = 15;
export const REST_TICKS = 50;
/** How high it jumps, in metres. */
export const JUMP_HEIGHT = 9;
/**
 * In the air it keeps aiming at where the leader will be when it comes down,
 * and can change course this hard, in m/s², until this close to landing.
 */
const STEER = 40;
const LAST_LOOK = 0.1; // seconds
/** It never flies faster than this, flat out, however fast the leader goes. */
const MAX_LEAP_SPEED = 1.5 * TOP_SPEED;
/** It comes down like a shell: this is the damage right underneath. */
const STOMP_DAMAGE = 70;
/** Cars bounce off its legs, this far around where it stands. */
export const LEG_REACH = 1.2;
const LEG_BOUNCE = 0.3;
/** It starts each round this far behind the start line, behind the grid. */
export const BEHIND_GRID = 40;
/** It's drawn like a shot, so it needs an id that no shot has. */
export const FAVE_ID = -1;
/**
 * Its roars and stomps have ids counting down from here, two a jump, so they
 * never share an id with a shot either.
 */
const FIRST_EFFECT_ID = -2;

export interface Fave {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  /** Where it runs to, from the leader. The server changes this now and then. */
  aside: { x: number; z: number };
  /** Metres run, for its stride. */
  walked: number;
  /** Ticks left of crouching before a jump. */
  crouch: number;
  /** Ticks left of resting after one. */
  rest: number;
  isJumping: boolean;
  /** Who it's jumping on, while it is. */
  target: number | null;
  /** Landings so far, for the ids of its roars and stomps. */
  stomps: number;
}

/** Standing behind the grid of a start line, facing along the track. */
export function spawnFave(start: number): Fave {
  const at = centreline(start - BEHIND_GRID);
  const ahead = centreline(start - BEHIND_GRID + 1);
  return {
    id: FAVE_ID,
    x: at.x,
    y: 0,
    z: at.z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: Math.atan2(ahead.x - at.x, ahead.z - at.z),
    aside: { x: 0, z: 0 },
    walked: 0,
    crouch: 0,
    rest: 0,
    isJumping: false,
    target: null,
    stomps: 0,
  };
}

/** Speed up or slow down towards some velocity, by at most ACCEL. */
function runAt(fave: Fave, vx: number, vz: number) {
  const dx = vx - fave.vx;
  const dz = vz - fave.vz;
  const change = Math.hypot(dx, dz);
  const part = Math.min(1, ACCEL * DT / Math.max(change, 1e-9));
  fave.vx += dx * part;
  fave.vz += dz * part;
  const speed = Math.hypot(fave.vx, fave.vz);
  fave.x += fave.vx * DT;
  fave.z += fave.vz * DT;
  fave.walked += speed * DT;
  if (speed > 0.5) fave.heading = Math.atan2(fave.vx, fave.vz);
}

/** Run towards the leader, or rather beside them: see Fave.aside. */
function chase(fave: Fave, car: Car) {
  const dx = car.x + fave.aside.x - fave.x;
  const dz = car.z + fave.aside.z - fave.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.5) return runAt(fave, 0, 0);
  const behind = Math.hypot(car.x - fave.x, car.z - fave.z);
  const speed = RUN_SPEED * (1 + CATCH_UP * Math.min(1, behind / FAR_BEHIND));
  runAt(fave, dx / distance * speed, dz / distance * speed);
}

/** Seconds until it's back on the ground, from where it is in the air. */
const timeToLand = ({ y, vy }: Fave) =>
  (vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * Math.max(0, y))) / GRAVITY;

/**
 * Head for where a car will be in some seconds, if it keeps going as it is:
 * the speed to fly at to get there in time, no faster than it can.
 */
function aimAt(fave: Fave, car: Car, seconds: number, speedChange: number) {
  const dx = car.x + car.vx * seconds - fave.x;
  const dz = car.z + car.vz * seconds - fave.z;
  let vx = dx / seconds;
  let vz = dz / seconds;
  const speed = Math.hypot(vx, vz);
  if (speed > MAX_LEAP_SPEED) {
    vx *= MAX_LEAP_SPEED / speed;
    vz *= MAX_LEAP_SPEED / speed;
  }
  const changeX = vx - fave.vx;
  const changeZ = vz - fave.vz;
  const change = Math.hypot(changeX, changeZ);
  const part = Math.min(1, speedChange / Math.max(change, 1e-9));
  fave.vx += changeX * part;
  fave.vz += changeZ * part;
  if (Math.hypot(fave.vx, fave.vz) > 0.5) {
    fave.heading = Math.atan2(fave.vx, fave.vz);
  }
}

/** Jump at where the leader will be when it comes down, with a bellow. */
function leap(fave: Fave, { id, car }: Racer, effects: Effect[]) {
  fave.vy = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
  fave.vx = fave.vz = 0;
  aimAt(fave, car, timeToLand(fave), Infinity);
  fave.target = id;
  fave.isJumping = true;
  const { x, y, z } = fave;
  effects.push({
    kind: "roar",
    id: FIRST_EFFECT_ID - 2 * fave.stomps,
    x,
    y,
    z,
  });
}

/** Throw and hurt every car near where it came down. */
function stomp(world: World, fave: Fave, effects: Effect[]) {
  const { x, z } = fave;
  for (const r of world.racers) {
    const strength = applyExplosion(r.car, x, 0, z, knockbackOf(world));
    hurt(world, r, strength * STOMP_DAMAGE);
  }
  effects.push({
    kind: "stomp",
    id: FIRST_EFFECT_ID - 2 * fave.stomps++ - 1,
    x,
    y: 0,
    z,
  });
}

function fly(world: World, fave: Fave, effects: Effect[]) {
  // Keep after the target, wherever they turn, until the last moment.
  const target = world.racers.find((r) => r.id === fave.target);
  const left = timeToLand(fave);
  if (target && !hasFallen(target.car) && left > LAST_LOOK) {
    aimAt(fave, target.car, left, STEER * DT);
  }
  fave.vy -= GRAVITY * DT;
  fave.x += fave.vx * DT;
  fave.y += fave.vy * DT;
  fave.z += fave.vz * DT;
  if (fave.y > 0 || fave.vy >= 0) return;
  fave.y = 0;
  fave.vx = fave.vy = fave.vz = 0;
  fave.isJumping = false;
  fave.target = null;
  fave.rest = REST_TICKS;
  stomp(world, fave, effects);
}

/** Push a car out from between its legs, and bounce it off them. */
function bounceOffLegs(fave: Fave, car: Car) {
  if (hasFallen(car) || car.y > FAVE_HEIGHT) return;
  const dx = car.x - fave.x;
  const dz = car.z - fave.z;
  const distance = Math.hypot(dx, dz);
  const reach = CAR_RADIUS * car.size + LEG_REACH;
  if (distance >= reach) return;
  // Right on top of it, any way out will do.
  const [nx, nz] = distance > 1e-6
    ? [dx / distance, dz / distance]
    : [Math.sin(fave.heading), Math.cos(fave.heading)];
  car.x += nx * (reach - distance);
  car.z += nz * (reach - distance);
  const into = -(car.vx * nx + car.vz * nz);
  if (into <= 0) return;
  car.vx += nx * into * (1 + LEG_BOUNCE);
  car.vz += nz * into * (1 + LEG_BOUNCE);
}

/** Advance Fave by a tick, if it's about. */
export function stepFave(world: World, effects: Effect[]) {
  const { fave } = world;
  if (!fave) return;
  if (fave.isJumping) return fly(world, fave, effects);
  for (const r of world.racers) bounceOffLegs(fave, r.car);
  if (fave.rest > 0) {
    fave.rest--;
    return runAt(fave, 0, 0);
  }
  const leader = leaderOf(world);
  if (!leader || world.locked > 0) return runAt(fave, 0, 0);
  const { car } = leader;
  if (fave.crouch > 0) {
    if (--fave.crouch === 0) leap(fave, leader, effects);
    return;
  }
  const away = Math.hypot(car.x - fave.x, car.z - fave.z);
  if (away < JUMP_RANGE && !hasFallen(car)) {
    fave.crouch = CROUCH_TICKS;
    fave.vx = fave.vz = 0;
    fave.heading = Math.atan2(car.x - fave.x, car.z - fave.z);
    return;
  }
  chase(fave, car);
}
