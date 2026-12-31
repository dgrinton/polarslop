/**
 * Fave: a giant stick man that comes as a weapon. It sits on the roof of
 * whoever picked it up until they fire. Then it crouches, roars, and jumps at
 * the leader, coming down on them. The same rules as in sim.ts apply: no clocks
 * and no randomness.
 */
import { spotOn } from "./body.ts";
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
import { hurt, knockbackOf, nextShotId } from "./weapons.ts";
import { type Effect, isAlive, type Racer, type World } from "./world.ts";

/** About three cars tall. */
export const FAVE_HEIGHT = 3 * CAR_HEIGHT;
/** Where it sits on a car, for spotOn: on the roof, towards the back. */
export const SEAT = { y: 1.3, z: -0.45 };
/** Once fired, it crouches on the roof for this long before it jumps. */
export const CROUCH_TICKS = 30;
/** It stands where it came down for this long, and then it's gone. */
export const REST_TICKS = 60;
/** How high it jumps, in metres. */
export const JUMP_HEIGHT = 10;
/**
 * In the air it keeps aiming at where its prey will be when it comes down, and
 * can change course this hard, in m/s². Not in the last moments, though: a late
 * swerve gets away.
 */
const STEER = 24;
export const LAST_LOOK = 0.9; // seconds
/** It never flies faster than this, flat out, however fast its prey goes. */
const MAX_LEAP_SPEED = 1.5 * TOP_SPEED;
/** With nobody to jump at, it jumps this far ahead of the car. */
const AHEAD = 20;
/** Only cars this close to where it comes down are stomped on. */
export const STOMP_RADIUS = 3.5;
/** Right underneath, it does this much damage. Less further out. */
const STOMP_DAMAGE = 55;
/** Cars bounce off its legs, this far around where it stands. */
export const LEG_REACH = 1.2;
const LEG_BOUNCE = 0.3;

export interface Fave {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  /** Whose roof it's crouching on, until it jumps. */
  rider: number | null;
  /** Ticks left of crouching before the jump. */
  crouch: number;
  /** Ticks left of standing after it. */
  rest: number;
  isJumping: boolean;
  /** Who it's jumping on, while it is. */
  target: number | null;
  /** For the effect when it comes down. */
  stompId: number;
}

/** Seconds in the air, from the ground to the top and back. */
const FLIGHT = 2 * Math.sqrt(2 * JUMP_HEIGHT / GRAVITY);
/** For prey that's far off, it jumps higher, to stay up for up to this long. */
const MAX_FLIGHT = 3; // seconds
/** The furthest it can get in one jump, more or less. */
export const LEAP_REACH = MAX_LEAP_SPEED * MAX_FLIGHT;

/** Where it sits on a car. */
export const seatOf = (car: Car) => spotOn(car, SEAT);

/** Who it jumps at: whoever is in the lead, other than its rider. */
export function preyOf(world: World, rider: Racer | null) {
  const others = world.racers.filter((r) => r !== rider && isAlive(r));
  if (others.length === 0) return null;
  return others.reduce((a, b) => b.distance > a.distance ? b : a);
}

/** Fire it: it gets ready to jump, with a bellow, and the weapon is used up. */
export function launchFave(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const { x, y, z } = seatOf(car);
  const fave: Fave = {
    id: nextShotId(racer),
    x,
    y,
    z,
    vx: car.vx,
    vy: car.vy,
    vz: car.vz,
    heading: car.heading,
    rider: racer.id,
    crouch: CROUCH_TICKS,
    rest: 0,
    isJumping: false,
    target: null,
    stompId: nextShotId(racer),
  };
  world.faves.push(fave);
  effects.push({ kind: "roar", id: fave.id, x, y, z });
}

/** Seconds until it's back on the ground, from where it is in the air. */
export const timeToLand = ({ y, vy }: Fave) =>
  (vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * Math.max(0, y))) / GRAVITY;

/** Where it'll come down, if nothing changes. */
export function landingOf(fave: Fave) {
  const seconds = timeToLand(fave);
  return { x: fave.x + fave.vx * seconds, z: fave.z + fave.vz * seconds };
}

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

/**
 * How long to stay in the air to reach a car, if it keeps going as it is.
 * Longer for one that's far off, as it can only fly so fast.
 */
function flightTo(fave: Fave, car: Car) {
  let seconds = FLIGHT;
  // Where the car gets to depends on how long it's given, so go round a few
  // times to settle it.
  for (let i = 0; i < 4; i++) {
    const dx = car.x + car.vx * seconds - fave.x;
    const dz = car.z + car.vz * seconds - fave.z;
    const needed = Math.hypot(dx, dz) / MAX_LEAP_SPEED;
    seconds = Math.min(MAX_FLIGHT, Math.max(FLIGHT, needed));
  }
  return seconds;
}

/** Jump off the roof at the prey, or straight ahead if there's nobody. */
function leap(world: World, fave: Fave, rider: Racer | null) {
  const prey = preyOf(world, rider);
  if (prey) {
    // Up for as long as it takes, and across to meet them.
    fave.vy = GRAVITY * flightTo(fave, prey.car) / 2;
    fave.vx = fave.vz = 0;
    aimAt(fave, prey.car, timeToLand(fave), Infinity);
    fave.target = prey.id;
  } else {
    fave.vy = Math.max(0, fave.vy) + Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
    const seconds = timeToLand(fave);
    fave.vx += Math.sin(fave.heading) * AHEAD / seconds;
    fave.vz += Math.cos(fave.heading) * AHEAD / seconds;
  }
  fave.rider = null;
  fave.isJumping = true;
}

/** Ride along on the roof, crouching, until it's time. */
function ride(world: World, fave: Fave) {
  const rider = world.racers.find((r) => r.id === fave.rider) ?? null;
  if (rider) {
    const { car } = rider;
    Object.assign(fave, seatOf(car));
    fave.vx = car.vx;
    fave.vy = car.vy;
    fave.vz = car.vz;
    fave.heading = car.heading;
  }
  if (--fave.crouch <= 0) leap(world, fave, rider);
}

/** Throw and hurt every car under it, as it comes down. */
function stomp(world: World, fave: Fave, effects: Effect[]) {
  const { x, z } = fave;
  for (const r of world.racers) {
    const strength = applyExplosion(
      r.car,
      x,
      0,
      z,
      knockbackOf(world),
      STOMP_RADIUS,
    );
    hurt(world, r, strength * STOMP_DAMAGE);
  }
  effects.push({ kind: "stomp", id: fave.stompId, x, y: 0, z });
}

function fly(world: World, fave: Fave, effects: Effect[]) {
  // Keep after the prey, wherever they turn, until the last moment.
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

/** Advance every Fave that's about by a tick. Those that have rested go. */
export function stepFaves(world: World, effects: Effect[]) {
  for (const fave of world.faves) {
    if (fave.rider !== null) ride(world, fave);
    else if (fave.isJumping) fly(world, fave, effects);
    else {
      for (const r of world.racers) bounceOffLegs(fave, r.car);
      fave.rest--;
    }
  }
  world.faves = world.faves.filter((f) =>
    f.rider !== null || f.isJumping || f.rest > 0
  );
}
