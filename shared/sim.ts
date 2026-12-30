/**
 * Car physics, shared by client and server. No rendering, clocks or
 * randomness in here: the same state and input must give the same result.
 *
 * Axes: y is up. Heading 0 faces +z and increases to the left.
 */
import {
  type Body,
  cross,
  dot,
  footing,
  GRAVITY,
  type Ground,
  normalized,
  plus,
  stepBody,
  twist,
  uprightness,
  type Vec,
} from "./body.ts";
import {
  ALL_WALLS,
  ARCH_HEIGHT,
  gridSlot,
  isStanding,
  nearestOn,
  POSTS,
  SEA_LEVEL,
  type Standing,
  STRAIGHT_HALF,
  WALL_BOXES,
  WALL_THINGS,
} from "./track.ts";
import { floatingAt, groundAt, solidsNear, STEP, wayOff } from "./wharf.ts";

export { GRAVITY } from "./body.ts";

export const DT = 1 / 60;

const ACCEL = 15; // forwards or in reverse
const BRAKE = 20;
const DRAG = 0.1; // how quickly cars coast to a stop
/**
 * As fast as the engine takes a car, either way. It fades as it gets there, so
 * that this doesn't depend on drag. The higher FADE, the later it does.
 */
const MAX_SPEED = 55.5;
const FADE = 4;
const GRIP = 1.5; // how fast sideways sliding dies out
const TURN_RATE = 1.5;
const TURN_RESPONSE = 5;
// The handbrake only locks the rear wheels, so it's a weak brake, until the car
// slides sideways. Then it digs in and sheds speed whichever way it's sliding.
// That makes it the best way to turn round at speed.
const HANDBRAKE_TURN_RATE = 1.5;
const HANDBRAKE_SCRUB = 0.2; // straight ahead
const HANDBRAKE_DIG = 0.8; // sideways
const FULL_DIG = 0.5; // from this part of its speed being sideways
// On oil the wheels hardly grip. The nose still turns, though late, but the car
// keeps sliding the way it was going. The engine loses some of its power, the
// brakes most of theirs, and the handbrake does nothing.
const OILED_GRIP = 0.7; // below DRAG, steering would push it the wrong way
const OILED_ENGINE = 0.7; // the part of its power that's left
const OILED_BRAKE = 0.3; // the same
const OILED_TURN_RESPONSE = 1.5;
// A damaged car turns as much as any other, but answers the wheel late: this
// part of its response is lost at worst.
const DAMAGED_RESPONSE_LOSS = 0.8;
// It also wobbles: this far either way at worst (in radians), and this fast (in
// radians per second).
const WOBBLE = 0.24;
const WOBBLE_RATE = 7;
/**
 * Tyres push at ground level, which leans the car over. This is how far below
 * its centre they act as if they were: less than really, or it would roll over
 * in every corner.
 */
const LEAN = 0.3;
const WALL_BOUNCE = 0.2;
export const CAR_RADIUS = 1.4;
// Cars hit each other as two circles, one over each axle.
export const BUMPER_OFFSET = 0.85;
export const BUMPER_RADIUS = 0.95;
export const CAR_HEIGHT = 1.2;
const CAR_BOUNCE = 1.5;

/**
 * How low cars hit each other, relative to their centres: exaggerated, to roll
 * a car that is hit from the side. Nose to tail, it makes no difference.
 */
const HIT_HEIGHT = -1;
/** Only hits harder than this spin or roll a car: rubbing along is harmless. */
const SOFT_HIT = 18;
/** Further below the road than this, there's no way back. */
const FALLEN_DEPTH = 1;
/** Higher than this above the road is in the air. On its roof is not. */
const AIRBORNE_HEIGHT = 0.5;
/** Leaning further than this (the cosine) is flipped: the wheels don't reach. */
const FLIPPED = 0.35;

const BLAST_RADIUS = 6;
const BLAST_UP = 15;
const BLAST_OUT = 14;
const BLAST_SPIN = 5.5; // radians per second
/** For a mortar that goes off under the car that fired it. */
const BACKFIRE_UP = 13;
const BACKFIRE_LUCK = 0.6; // the part by which it may roll too far, or not enough

/** Fallen cars stop here, out of sight below the sea. */
export const SUNK_Y = SEA_LEVEL - 8;

/** How hard the engine pushes, at some speed in the direction it's pushing. */
function enginePower(speed: number, boost: number) {
  const part = Math.max(0, speed / (MAX_SPEED * boost)) ** FADE;
  // At the maximum, it's just enough to make up for the drag.
  const least = DRAG * MAX_SPEED;
  return boost * Math.max(0, ACCEL + (least - ACCEL) * part);
}

/** The speed a car reaches by the end of a straight, from a standing start. */
export const TOP_SPEED = (() => {
  let speed = 0;
  for (let driven = 0; driven < 2 * STRAIGHT_HALF; driven += speed * DT) {
    speed = (speed + enginePower(speed, 1) * DT) * Math.exp(-DRAG * DT);
  }
  return speed;
})();

/** Metres it takes to slow down with both the brakes and the handbrake. */
export function brakingDistance(from: number, to: number) {
  if (from <= to) return 0;
  // Drag grows with speed, and the brakes always slow it by as much.
  const drag = DRAG + HANDBRAKE_SCRUB;
  const slowing = (speed: number) => drag * speed + BRAKE;
  return (from - to) / drag -
    BRAKE / drag ** 2 * Math.log(slowing(from) / slowing(to));
}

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

export interface Car extends Body {
  /** How far through its wobble a damaged car is, in radians. */
  wobble: number;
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

/** How hard cars are pushed off boats and icebergs. */
const PUSH_OFF = 12;

/** Below road level: gone over the edge, with no way back. */
export function hasFallen(car: Pick<Car, "y">) {
  return car.y < -FALLEN_DEPTH;
}

/** In the sea, which is what puts a car out of the round. */
export function isOut(car: Car) {
  return car.y < SEA_LEVEL;
}

export function isAirborne(car: Car) {
  return hasFallen(car) ||
    car.y - (groundAt(car.x, car.z, ALL_WALLS)?.y ?? 0) > AIRBORNE_HEIGHT;
}

/** On its side or roof, or about to be. */
export function isFlipped(car: Car) {
  return uprightness(car) < FLIPPED;
}

/** Come to rest, or sliding along, where the wheels are no use. */
export function isStranded(car: Car) {
  return isFlipped(car) && !isAirborne(car);
}

/** Push two overlapping cars apart and bounce them off each other. */
export function collide(a: Car, b: Car) {
  if (hasFallen(a) || hasFallen(b) || Math.abs(a.y - b.y) > CAR_HEIGHT) return;
  const reach = 2 * (BUMPER_OFFSET + BUMPER_RADIUS);
  if (Math.hypot(b.x - a.x, b.z - a.z) >= reach) return;

  // Find the closest pair of bumpers.
  let gap = Infinity, nx = 1, nz = 0, onA = 0, onB = 0;
  for (const i of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
    for (const j of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
      const dx = b.x + Math.sin(b.heading) * j - a.x - Math.sin(a.heading) * i;
      const dz = b.z + Math.cos(b.heading) * j - a.z - Math.cos(a.heading) * i;
      const dist = Math.hypot(dx, dz);
      if (dist >= gap) continue;
      [gap, onA, onB] = [dist, i, j];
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
  const jolt = Math.max(0, impulse - SOFT_HIT);
  const spin = (car: Car, bumper: number, way: number) => {
    const sin = Math.sin(car.heading);
    const cos = Math.cos(car.heading);
    const fromSide = (nx * cos - nz * sin) ** 2;
    twist(
      car,
      [
        sin * bumper + nx * way * BUMPER_RADIUS,
        HIT_HEIGHT * fromSide,
        cos * bumper + nz * way * BUMPER_RADIUS,
      ],
      [-nx * way * jolt, 0, -nz * way * jolt],
    );
  };
  spin(a, onA, 1);
  spin(b, onB, -1);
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
  ground: Ground = (x, z) => groundAt(x, z, walls),
) {
  const fallen = hasFallen(car);
  // Some icebergs are taller than the road.
  const way = fallen || floatingAt(car.x, car.z) ? wayOff(car.x, car.z) : null;
  if (way) {
    car.vx += way.x * PUSH_OFF * DT;
    car.vz += way.z * PUSH_OFF * DT;
  }
  if (fallen) stepBody(car, DT, floatingAt);
  else {
    drive(car, input, oiled, boost, damage, ground);
    stepBody(car, DT, ground);
  }
  if (car.y < SUNK_Y) {
    car.y = SUNK_Y;
    car.vx = car.vy = car.vz = 0;
    car.yawRate = car.pitchRate = car.rollRate = 0;
  }
  hitWalls(car, walls);
}

function drive(
  car: Car,
  input: Input,
  oiled: boolean,
  boost: number,
  damage: number,
  ground: Ground,
) {
  // Everything here is weaker with fewer wheels down. The front ones steer, the
  // rear ones have the engine, and all of them brake and grip.
  const { front, rear, traction, normal } = footing(car, ground);
  if (traction === 0) return;
  // Split velocity into forward and sideways (left) parts, along the road.
  const heading: Vec = [Math.sin(car.heading), 0, Math.cos(car.heading)];
  const ahead = normalized(plus(heading, normal, -dot(heading, normal)));
  const left = cross(normal, ahead);
  const velocity: Vec = [car.vx, car.vy, car.vz];
  const before = [dot(velocity, ahead), dot(velocity, left)];
  let [forward, side] = before;
  const time = DT * traction;

  const { steer, throttle } = input;
  const handbrake = input.handbrake && !oiled;
  const braking = throttle < 0 && forward > 0;
  forward += throttle *
    (braking
      ? BRAKE * traction * (oiled ? OILED_BRAKE : 1)
      : enginePower(forward * Math.sign(throttle), boost) * rear *
        (oiled ? OILED_ENGINE : 1)) *
    DT;
  const sideways = Math.abs(side) / Math.max(1, Math.hypot(forward, side));
  const dig = Math.min(1, sideways / FULL_DIG);
  const scrub = handbrake
    ? HANDBRAKE_SCRUB + (HANDBRAKE_DIG - HANDBRAKE_SCRUB) * dig
    : 0;
  forward *= Math.exp(-(DRAG + scrub) * time);
  side *= Math.exp(-((oiled ? OILED_GRIP : GRIP) + scrub) * time);

  const push = plus(
    plus([0, 0, 0], ahead, forward - before[0]),
    left,
    side - before[1],
  );
  [car.vx, car.vy, car.vz] = plus(velocity, push);
  twist(car, plus([0, 0, 0], normal, -LEAN), push);

  // No turning on the spot. Speed in any direction counts, so the car keeps
  // rotating mid-slide; steering only flips when deliberately reversing.
  const authority = Math.min(1, Math.hypot(forward, side) / 8) *
    (forward < 0 && throttle < 0 ? -1 : 1);
  // Without the front wheels, the rear ones only stop it turning.
  const wanted = steer * front * authority *
    (handbrake ? HANDBRAKE_TURN_RATE : TURN_RATE);
  const response = oiled
    ? OILED_TURN_RESPONSE
    : TURN_RESPONSE * (1 - DAMAGED_RESPONSE_LOSS * damage);
  car.yawRate += (wanted - car.yawRate) * (1 - Math.exp(-response * time));

  if (damage === 0) return;
  car.wobble += WOBBLE_RATE * time;
  // Two rhythms together, so that it's hard to steer against. This turns the
  // car as much one way as the other, so on average it still goes straight.
  const sway = (Math.cos(car.wobble) + 0.6 * Math.cos(car.wobble * 0.6)) / 2;
  car.heading += sway * WOBBLE * WOBBLE_RATE * damage * Math.abs(authority) *
    time;
}

/** Walls that a car at this height can't fly over. */
const wallsInWay = ({ y }: Pick<Car, "y">, walls: Standing) =>
  WALL_BOXES.filter((_, i) =>
    isStanding(walls, i) && y < WALL_THINGS[i].height - STEP
  );

/** Other solid things that a car might be touching. */
const solidsInWay = (
  { x, y, z }: Pick<Car, "x" | "y" | "z">,
  reach: number,
) => [
  ...y < ARCH_HEIGHT ? POSTS : [],
  ...solidsNear(x, y, z, reach),
];

/** Cars bounce off walls and other solid things, but can fly over them. */
function hitWalls(car: Car, walls: Standing) {
  if (hasFallen(car)) return;
  for (const box of wallsInWay(car, walls)) {
    bounceOff(car, nearestOn(box, car.x, car.z));
  }
  for (const box of solidsInWay(car, CAR_RADIUS)) {
    bounceOff(car, nearestOn(box, car.x, car.z));
  }
}

/** The places where a car is up against something solid, within a margin. */
export function touchedWalls(
  car: Pick<Car, "x" | "y" | "z">,
  walls: Standing,
  margin: number,
) {
  const reach = CAR_RADIUS + margin;
  return [...wallsInWay(car, walls), ...solidsInWay(car, reach)]
    .map((box) => nearestOn(box, car.x, car.z))
    .filter(({ x, z }) => Math.hypot(x - car.x, z - car.z) < reach);
}

/** Given the nearest point of something solid. */
function bounceOff(car: Car, near: { x: number; z: number }) {
  const distance = Math.hypot(near.x - car.x, near.z - car.z);
  if (distance >= CAR_RADIUS || distance === 0) return;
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

/** Throw a car up and away from a blast. Returns the strength felt, 0 to 1. */
export function applyExplosion(car: Car, x: number, y: number, z: number) {
  if (hasFallen(car)) return 0;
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

  topple(car, ax, az, BLAST_SPIN * strength);
  return strength;
}

/**
 * Throw a car that isn't on its wheels into the air, rolling back over. How far
 * it rolls depends on luck, from -1 to 1: neither too little nor too much.
 */
export function backfire(car: Car, luck: number) {
  car.vy = BACKFIRE_UP;
  const seconds = 2 * BACKFIRE_UP / GRAVITY;
  const roll = Math.atan2(Math.sin(car.roll), Math.cos(car.roll));
  car.pitchRate = 0;
  car.rollRate = -roll / seconds * (1 + BACKFIRE_LUCK * luck);
}

/** Set a car tumbling over in some direction, at this many radians a second. */
export function topple(car: Car, ax: number, az: number, rate: number) {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  car.pitchRate += (ax * fx + az * fz) * rate;
  car.rollRate += (az * fx - ax * fz) * rate;
}
