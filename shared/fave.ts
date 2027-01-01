/**
 * Fave: a giant stick man that comes as a weapon. It sits on the roof of
 * whoever picked it up until they fire. Then it crouches, roars, and jumps at
 * the leader, coming down on them. The same rules as in sim.ts apply: no clocks
 * and no randomness.
 */
import { blastFragile } from "./fragile.ts";
import { spotOn } from "./body.ts";
import {
  applyExplosion,
  bumpersOf,
  type Car,
  CAR_HEIGHT,
  CAR_RADIUS,
  DT,
  GRAVITY,
  hasFallen,
  type Mover,
  TOP_SPEED,
} from "./sim.ts";
import { heightAbove, heightNear, SEA_LEVEL, surfaceAt } from "./track.ts";
import { hurt, knockbackOf, nextShotId, widthOf } from "./weapons.ts";
import { type Effect, isAlive, type Racer, type World } from "./world.ts";

/** About three cars tall. */
export const FAVE_HEIGHT = 3 * CAR_HEIGHT;
/** Where it sits on a car, for spotOn: on the roof, towards the back. */
export const SEAT = { y: 1.3, z: -0.45 };
/** Once fired, it crouches on the roof for this long before it jumps. */
export const CROUCH_TICKS = 30;
/**
 * It stands where it came down for this long, also into the next round, unless
 * something takes it down.
 */
export const STANDING_TICKS = 60 * 60;
/** With more than this many about, the oldest one goes. */
export const MAX_FAVES = 8;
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
/** How hard it throws them, compared to an explosion. */
const STOMP_KNOCKBACK = 0.5;
/** Cars bounce off its legs. It's only as wide as its feet: half of that. */
export const LEG_REACH = 0.45;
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
  /** Or falling into the sea, if it missed the road. */
  isJumping: boolean;
  /** Who it's jumping on, while it is. */
  target: number | null;
  /** For the effect when it comes down. */
  stompId: number;
  /** The same for when it goes to pieces, which happens once it's hit. */
  breakId: number;
  isHit: boolean;
  /** Ticks left of standing, once it has come down. */
  ticks: number;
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
    isJumping: false,
    target: null,
    stompId: nextShotId(racer),
    breakId: nextShotId(racer),
    isHit: false,
    ticks: STANDING_TICKS,
  };
  world.faves.push(fave);
  if (world.faves.length > MAX_FAVES) world.faves.shift();
  effects.push({ kind: "roar", id: fave.id, x, y, z });
}

/** Seconds until it's back on the ground, from where it is in the air. */
export function timeToLand({ x, y, z, vx, vy, vz }: Fave) {
  let seconds = 0;
  // On a slope, it depends on where that is, so go round a few times.
  for (let i = 0; i < 3; i++) {
    const up = y - heightNear(x + vx * seconds, z + vz * seconds);
    seconds = (vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * Math.max(0, up))) /
      GRAVITY;
  }
  return seconds;
}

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
  const { x, y, z } = fave;
  // There's only room for one. It isn't standing itself, until just after.
  blastFragile(world, fave, STOMP_RADIUS);
  for (const r of world.racers) {
    const strength = applyExplosion(
      r.car,
      x,
      y,
      z,
      knockbackOf(world) * STOMP_KNOCKBACK,
      STOMP_RADIUS,
    );
    hurt(world, r, strength * STOMP_DAMAGE);
  }
  effects.push({ kind: "stomp", id: fave.stompId, x, y, z });
}

function fly(world: World, fave: Fave, effects: Effect[]) {
  // Keep after the prey, wherever they turn, until the last moment.
  const target = world.racers.find((r) => r.id === fave.target);
  const left = timeToLand(fave);
  if (target && !hasFallen(target.car) && left > LAST_LOOK) {
    aimAt(fave, target.car, left, STEER * DT);
  }
  const before = heightAbove(fave);
  fave.vy -= GRAVITY * DT;
  fave.x += fave.vx * DT;
  fave.y += fave.vy * DT;
  fave.z += fave.vz * DT;
  const top = surfaceAt(fave.x, fave.z)?.y;
  if (fave.vy >= 0 || fave.y > (top ?? heightNear(fave.x, fave.z))) return;
  // Past the edge there's nothing to stand on, and then it's too late.
  if (top === undefined || before < 0) {
    fave.target = null;
    return;
  }
  fave.y = top;
  fave.vx = fave.vy = fave.vz = 0;
  stomp(world, fave, effects);
  fave.isJumping = false;
  fave.target = null;
}

/**
 * Push something round out from between its legs, and bounce it off. Cars are
 * two of those, this far ahead of their middle.
 */
function bounceOffLegs(
  fave: Fave,
  mover: Mover,
  radius: number,
  ahead = { x: 0, z: 0 },
) {
  if (hasFallen(mover) || mover.y > fave.y + FAVE_HEIGHT) return;
  const dx = mover.x + ahead.x - fave.x;
  const dz = mover.z + ahead.z - fave.z;
  const distance = Math.hypot(dx, dz);
  const reach = radius + LEG_REACH;
  if (distance >= reach) return;
  // Right on top of it, any way out will do.
  const [nx, nz] = distance > 1e-6
    ? [dx / distance, dz / distance]
    : [Math.sin(fave.heading), Math.cos(fave.heading)];
  mover.x += nx * (reach - distance);
  mover.z += nz * (reach - distance);
  const into = -(mover.vx * nx + mover.vz * nz);
  if (into <= 0) return;
  mover.vx += nx * into * (1 + LEG_BOUNCE);
  mover.vz += nz * into * (1 + LEG_BOUNCE);
}

function bounceCar(fave: Fave, car: Car) {
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  for (const o of bumpersOf(car)) {
    bounceOffLegs(fave, car, widthOf(car), { x: sin * o, z: cos * o });
  }
}

/** Whether it came down on the road, and now stands there. */
export const isStandingStill = ({ rider, isJumping }: Fave) =>
  rider === null && !isJumping;

/** Those a shot this high above the road can hit: any takes it down. */
export const standingAt = ({ faves }: World, height: number) =>
  faves.filter((f) =>
    isStandingStill(f) && height >= heightAbove(f) &&
    height <= heightAbove(f) + FAVE_HEIGHT
  );

/** Take down those that a blast reaches. */
export function blastFaves(
  { faves }: World,
  { x, y, z }: { x: number; y: number; z: number },
  distance: number,
) {
  for (const f of faves.filter(isStandingStill)) {
    const above = Math.max(f.y - y, 0, y - f.y - FAVE_HEIGHT);
    if (Math.hypot(f.x - x, above, f.z - z) < distance) f.isHit = true;
  }
}

/**
 * Advance every Fave that's about by a tick. Those that sank or were hit are
 * gone.
 */
export function stepFaves(world: World, effects: Effect[]) {
  for (const fave of world.faves) {
    if (fave.rider !== null) ride(world, fave);
    else if (fave.isJumping) fly(world, fave, effects);
    else {
      // Like oil, it waits for the countdown.
      if (world.locked === 0) fave.ticks--;
      for (const r of world.racers) bounceCar(fave, r.car);
      for (const b of world.balls) bounceOffLegs(fave, b, CAR_RADIUS * b.size);
    }
  }
  for (const { isHit, breakId, x, y, z } of world.faves) {
    if (isHit) effects.push({ kind: "break", id: breakId, x, y, z });
  }
  world.faves = world.faves.filter((f) =>
    !f.isHit && f.ticks > 0 && heightAbove(f) > SEA_LEVEL - FAVE_HEIGHT
  );
}
