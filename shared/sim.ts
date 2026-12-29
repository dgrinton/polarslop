/**
 * Car physics, shared by client and server. No rendering, clocks or
 * randomness in here: the same state and input must give the same result.
 *
 * Axes: y is up. Heading 0 faces +z and increases to the left.
 */
import {
  ALL_WALLS,
  gridSlot,
  isDrivable,
  isStanding,
  nearestOnWall,
  nearestRoad,
  type Standing,
  STRAIGHT_HALF,
  WALL_HEIGHT,
  WALLS,
} from "./track.ts";

export const DT = 1 / 60;

const ACCEL = 28;
const BRAKE = 10; // weak: it's ice
const REVERSE_ACCEL = 10;
const DRAG = 0.6; // top speed = ACCEL / DRAG
const GRIP = 1.5; // how fast sideways sliding dies out
const TURN_RATE = 1.5;
const TURN_RESPONSE = 5;
// The handbrake digs in: the car swings round fast and sheds speed whichever
// way it is sliding. It is the only way to turn round at speed.
const HANDBRAKE_TURN_RATE = 1.5;
const HANDBRAKE_SCRUB = 0.8;
// On oil there is no grip, little drive, and the controls barely respond.
const OILED_DRIVE = 0.3;
const OILED_TURN_RESPONSE = 0.5;
// A badly damaged car turns less, and answers the wheel late. These are the
// parts of each that are lost at worst.
const DAMAGED_TURN_LOSS = 0.5;
const DAMAGED_RESPONSE_LOSS = 0.8;
// It also wobbles: this far either way at worst (in radians), and this fast (in
// radians per second).
const WOBBLE = 0.24;
const WOBBLE_RATE = 7;
export const GRAVITY = 25;
const LANDING_BOUNCE = 0.25;
const MIN_BOUNCE_SPEED = 6;
const WALL_BOUNCE = 0.4;
export const CAR_RADIUS = 1.4;
// Cars hit each other as two circles, one over each axle.
export const BUMPER_OFFSET = 0.85;
export const BUMPER_RADIUS = 0.95;
export const CAR_HEIGHT = 1.2;
const CAR_BOUNCE = 1.5;

const EDGE_TIP_RATE = 1.8; // how fast a car topples over the edge

const BLAST_RADIUS = 6;
const BLAST_UP = 15;
const BLAST_OUT = 14;

/** Fallen cars stop here, out of sight below the sea. */
export const SUNK_Y = -20;

/** The speed a car reaches by the end of a straight, from a standing start. */
export const TOP_SPEED = (() => {
  let speed = 0;
  for (let driven = 0; driven < 2 * STRAIGHT_HALF; driven += speed * DT) {
    speed = (speed + ACCEL * DT) * Math.exp(-DRAG * DT);
  }
  return speed;
})();

/**
 * Where a knocked-out player is aiming: how far right of and above the nearest
 * car on the screen, in half screen heights.
 */
export interface Aim {
  car: number;
  right: number;
  up: number;
}

export interface Input {
  throttle: number; // -1 (brake/reverse) to 1
  steer: number; // -1 (right) to 1 (left)
  handbrake: boolean;
  fire: boolean;
  /** Only for players who have been knocked out. */
  aim: Aim | null;
}

export const IDLE: Readonly<Input> = {
  throttle: 0,
  steer: 0,
  handbrake: false,
  fire: false,
  aim: null,
};

export interface Car {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  yawRate: number;
  /** How far through its wobble a damaged car is, in radians. */
  wobble: number;
  /** Tumble angles: cosmetic, and always level again on touchdown. */
  pitch: number;
  roll: number;
  pitchRate: number;
  rollRate: number;
}

export function spawnCar(id = 0, start?: number): Car {
  const slot = gridSlot(id, start);
  return {
    x: slot.x,
    y: 0,
    z: slot.z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: slot.heading,
    yawRate: 0,
    wobble: 0,
    pitch: 0,
    roll: 0,
    pitchRate: 0,
    rollRate: 0,
  };
}

/** Below road level: gone over the edge, with no way back. */
export function isOut(car: Car) {
  return car.y < 0;
}

export function isAirborne(car: Car) {
  return car.y !== 0 || car.vy > 0;
}

/** Push two overlapping cars apart and bounce them off each other. */
export function collide(a: Car, b: Car) {
  if (isOut(a) || isOut(b) || Math.abs(a.y - b.y) > CAR_HEIGHT) return;
  const reach = 2 * (BUMPER_OFFSET + BUMPER_RADIUS);
  if (Math.hypot(b.x - a.x, b.z - a.z) >= reach) return;

  // Find the closest pair of bumpers.
  let gap = Infinity, nx = 1, nz = 0;
  for (const i of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
    for (const j of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
      const dx = b.x + Math.sin(b.heading) * j - a.x - Math.sin(a.heading) * i;
      const dz = b.z + Math.cos(b.heading) * j - a.z - Math.cos(a.heading) * i;
      const dist = Math.hypot(dx, dz);
      if (dist >= gap) continue;
      gap = dist;
      if (dist > 0) [nx, nz] = [dx / dist, dz / dist];
    }
  }
  const overlap = 2 * BUMPER_RADIUS - gap;
  if (overlap <= 0) return;

  a.x -= nx * overlap / 2;
  a.z -= nz * overlap / 2;
  b.x += nx * overlap / 2;
  b.z += nz * overlap / 2;
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return;
  const impulse = closing * (1 + CAR_BOUNCE) / 2;
  a.vx -= nx * impulse;
  a.vz -= nz * impulse;
  b.vx += nx * impulse;
  b.vz += nz * impulse;
}

/**
 * Advance one car by one tick, in place. Boost multiplies engine power, and so
 * top speed too. Damage, from 0 to 1, makes it wobble and
 * hard to steer.
 */
export function stepCar(
  car: Car,
  input: Input,
  oiled = false,
  boost = 1,
  walls = ALL_WALLS,
  damage = 0,
) {
  if (!isAirborne(car) && !isDrivable(car.x, car.z)) tipOverEdge(car);
  else if (isAirborne(car)) fly(car);
  else drive(car, input, oiled, boost, damage);

  car.heading += car.yawRate * DT;
  car.x += car.vx * DT;
  car.z += car.vz * DT;
  hitWalls(car, walls);
}

function drive(
  car: Car,
  input: Input,
  oiled: boolean,
  boost: number,
  damage: number,
) {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  // Split velocity into forward and sideways (left) parts.
  let forward = car.vx * fx + car.vz * fz;
  let side = car.vx * fz - car.vz * fx;

  const { steer } = input;
  const throttle = input.throttle * (oiled ? OILED_DRIVE : 1);
  const handbrake = input.handbrake && !oiled;
  if (throttle > 0) {
    forward += throttle * ACCEL * boost * DT;
  } else if (throttle < 0) {
    forward += throttle * (forward > 0 ? BRAKE : REVERSE_ACCEL) * DT;
  }
  const scrub = handbrake ? HANDBRAKE_SCRUB : 0;
  forward *= Math.exp(-(DRAG + scrub) * DT);
  side *= Math.exp(-((oiled ? 0 : GRIP) + scrub) * DT);

  car.vx = fx * forward + fz * side;
  car.vz = fz * forward - fx * side;

  // No turning on the spot. Speed in any direction counts, so the car keeps
  // rotating mid-slide; steering only flips when deliberately reversing.
  const authority = Math.min(1, Math.hypot(forward, side) / 8) *
    (forward < 0 && throttle < 0 ? -1 : 1);
  const wanted = steer * authority *
    (handbrake ? HANDBRAKE_TURN_RATE : TURN_RATE) *
    (1 - DAMAGED_TURN_LOSS * damage);
  const response = oiled
    ? OILED_TURN_RESPONSE
    : TURN_RESPONSE * (1 - DAMAGED_RESPONSE_LOSS * damage);
  car.yawRate += (wanted - car.yawRate) * (1 - Math.exp(-response * DT));

  if (damage === 0) return;
  car.wobble += WOBBLE_RATE * DT;
  // Two rhythms together, so that it's hard to steer against. This turns the
  // car as much one way as the other, so on average it still goes straight.
  const sway = (Math.cos(car.wobble) + 0.6 * Math.cos(car.wobble * 0.6)) / 2;
  car.heading += sway * WOBBLE * WOBBLE_RATE * damage * Math.abs(authority) *
    DT;
}

/** Start falling, toppling towards the drop. */
function tipOverEdge(car: Car) {
  const edge = nearestRoad(car.x, car.z);
  const nx = (car.x - edge.x) / edge.distance;
  const nz = (car.z - edge.z) / edge.distance;
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  car.pitchRate = (nx * fx + nz * fz) * EDGE_TIP_RATE;
  car.rollRate = (nz * fx - nx * fz) * EDGE_TIP_RATE;
  fly(car);
}

function fly(car: Car) {
  const wasOut = isOut(car);
  car.vy -= GRAVITY * DT;
  car.y += car.vy * DT;
  car.pitch += car.pitchRate * DT;
  car.roll += car.rollRate * DT;
  if (car.y < SUNK_Y) {
    car.y = SUNK_Y;
    car.vx =
      car.vy =
      car.vz =
      car.yawRate =
        0;
    car.pitchRate = car.rollRate = 0;
  }
  if (car.y > 0 || wasOut || !isDrivable(car.x, car.z)) return;

  car.y = 0;
  car.vy = car.vy < -MIN_BOUNCE_SPEED ? -car.vy * LANDING_BOUNCE : 0;
  car.pitch =
    car.roll =
    car.pitchRate =
    car.rollRate =
      0;
}

/** Cars bounce off walls, but can fly over them. */
function hitWalls(car: Car, walls: Standing) {
  if (isOut(car) || car.y > WALL_HEIGHT) return;
  for (const [i, wall] of WALLS.entries()) {
    if (!isStanding(walls, i)) continue;
    const near = nearestOnWall(wall, car.x, car.z);
    const distance = Math.hypot(near.x - car.x, near.z - car.z);
    if (distance >= CAR_RADIUS || distance === 0) continue;
    const nx = (near.x - car.x) / distance;
    const nz = (near.z - car.z) / distance;
    car.x -= nx * (CAR_RADIUS - distance);
    car.z -= nz * (CAR_RADIUS - distance);
    const into = car.vx * nx + car.vz * nz;
    if (into > 0) {
      car.vx -= nx * into * (1 + WALL_BOUNCE);
      car.vz -= nz * into * (1 + WALL_BOUNCE);
    }
  }
}

/** Throw a car up and away from a blast. Returns the strength felt, 0 to 1. */
export function applyExplosion(car: Car, x: number, y: number, z: number) {
  if (isOut(car)) return 0;
  const dx = car.x - x;
  const dz = car.z - z;
  const dist = Math.hypot(dx, car.y - y, dz);
  if (dist >= BLAST_RADIUS) return 0;
  const strength = 1 - dist / BLAST_RADIUS;

  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  // Directly underneath there is no "away", so throw the car backwards.
  const flat = Math.hypot(dx, dz);
  const ax = flat > 0.01 ? dx / flat : -fx;
  const az = flat > 0.01 ? dz / flat : -fz;

  car.vx += ax * BLAST_OUT * strength;
  car.vz += az * BLAST_OUT * strength;
  car.vy = Math.max(car.vy, 0) + BLAST_UP * strength;

  // Pick whole flips, then the spin rates that finish them at touchdown.
  const airTime = (car.vy + Math.sqrt(car.vy * car.vy + 2 * GRAVITY * car.y)) /
    GRAVITY;
  const pitchFlips = Math.round((ax * fx + az * fz) * strength);
  const rollFlips = Math.round((az * fx - ax * fz) * strength);
  car.pitchRate = (pitchFlips * 2 * Math.PI - car.pitch) / airTime;
  car.rollRate = (rollFlips * 2 * Math.PI - car.roll) / airTime;
  return strength;
}
