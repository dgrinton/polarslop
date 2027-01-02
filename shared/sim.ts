/**
 * Car physics, shared by client and server. No rendering, clocks or
 * randomness in here: the same state and input must give the same result.
 *
 * Axes: y is up. Heading 0 faces +z and increases to the left.
 */
import { VALLEY } from "./mountain.ts";
import {
  axesOf,
  AXLE,
  type Body,
  CENTRE_HEIGHT,
  cross,
  dot,
  footing,
  GRAVITY,
  type Ground,
  INERTIA,
  normalized,
  plus,
  setSpin,
  type Sized,
  spinOf,
  stepBody,
  twist,
  uprightness,
  type Vec,
} from "./body.ts";
import { type Grip, MATERIALS } from "./materials.ts";
import {
  ALL_WALLS,
  ARCH_HEIGHT,
  boulderNear,
  depthOut,
  gridSlot,
  hasSea,
  heightAbove,
  heightNear,
  isNearRockFace,
  isOn,
  isStanding,
  nearestOn,
  POSTS,
  rockNear,
  SEA_LEVEL,
  type Standing,
  WALL_BOXES,
  WALL_THINGS,
} from "./track.ts";
import {
  floatingAt,
  groundAt,
  groundBelow,
  solidsNear,
  STEP,
  wayOff,
} from "./wharf.ts";

export { GRAVITY } from "./body.ts";

export const DT = 1 / 60;

const BRAKE = 20;
const DRAG = 0.1; // how quickly cars coast to a stop
/**
 * As fast as the engine takes a car, either way. It fades as it gets there, so
 * that this doesn't depend on drag. The higher FADE, the later it does.
 */
const FADE = 4;
/** That speed, and how hard the engine pushes, forwards or in reverse. */
const USUAL_GEARS = { top: 55.5, pull: 15 };
/** Long ones: faster in the end, at about 260 km/h, but slower to get there. */
const SPEEDWAY_GEARS = { top: 270 / 3.6, pull: 12 };
const gears = () => isOn("speedway") ? SPEEDWAY_GEARS : USUAL_GEARS;
// How well the tyres grip depends on what's under them: see materials.ts.
/** How much of the grip used by the engine and brakes is lost to cornering. */
const SHARING = 0.8;
/** Wheelspin never takes more than this part of it. */
const MOST_SHARED = 0.8;
/**
 * Wheelspin: when the engine asks the rear tyres for more than they have left,
 * they break loose and hardly hold the car sideways. It takes cornering as well
 * as power, so pulling away in a straight line is never slower for it. It
 * starts where the engine uses this part of the rear grip, and is at its worst
 * at the other.
 */
const SPIN_FROM = 0.6;
const SPIN_FULL = 0.9;
/** The part of the rear grip it takes then, and of the engine's push. */
const SPIN_SHARED = 0.92;
const SPIN_LOSS = 0.25;
/** The part of YAW_DAMPING that's gone meanwhile. */
const SPIN_FREE = 0.5;
/** How fast it builds up, and stops after lifting off. */
const SPIN_UP = 6;
const SPIN_DOWN = 9;
/** Wheels can't race as much at speed: from SPIN_SPEED on, this part is left. */
const SPIN_SPEED = 40;
const SPIN_FAST = 0.1;
/** Countersteering takes this part of it away. */
const SPIN_CAUGHT = 0.8;
/** Slower than this, letting go of the wheel or countersteering calms the car. */
const CALM_SPEED = 25;
/** It fades out over this many m/s, up to there. */
const CALM_FADE = 10;
/**
 * Then the engine takes no more than this part of the rear grip, and there's
 * this much more YAW_DAMPING.
 */
const CALM_SHARED = 0.4;
const CALM_DAMPING = 1;
/** At any speed, it also undoes this part of the weight transfer. */
const CALM_SHIFT = 1;
/** And this part of ENGINE_BRAKE. */
const CALM_ENGINE = 0.4;
/** The rear has to slide sideways this fast for steering to counter it. */
const COUNTER_SPEED = 0.5;
/** Brakes can use this part of the grip before the wheels would lock. */
const BRAKE_GRIP = 0.95;
/** The front wheels turn this far, in radians, but less at speed. */
const MAX_STEER = 0.55;
/** Turning into a slide, they go this far. */
const MAX_CATCH = 0.9;
/**
 * Steering into a slide turns them further still: as far as it takes to pull the
 * front back in line, up to this angle.
 */
const MAX_COUNTER = 1.3;
/**
 * At speed, full lock slides the front tyres at this many times peakSlip. The
 * higher it is, the more a car that's steered too hard ploughs straight on.
 */
const LOCK_SLIP = 1.05;
/** How fast the wheels follow the controls. */
const STEER_RESPONSE = 9;
/** Left alone, they turn this much of the way into a slide, which helps. */
const CASTER = 1.2;
/** At full lock the other way, they lose this part of that. */
const NO_HELP = 1;
/** This isn't real, but makes slides easier to catch. */
const YAW_DAMPING = 2.5;
/** Catching one takes some skill, though: steering into it loses this part. */
const CATCH_LOSS = 0.2;
/**
 * And the further sideways a car is, the more it spins freely: this part is gone
 * in a big slide. The higher, the sooner it's too late to catch one.
 */
const SLIDE_LOSS = 0.7;
/** Between these angles, in radians. */
const SMALL_SLIDE = 0.3;
const BIG_SLIDE = 0.9;
/**
 * Flat out, cars are nervous: from FAST_SPEED on, only this part of CASTER is
 * left. The rest fades over the FAST_FADE m/s before that. The lower it is, the
 * less it takes to spin on a straight.
 */
const FAST_SPEED = 50;
const FAST_FADE = 20;
const FAST_CASTER = 0.8;
/** The part of the braking that the front wheels do. */
const FRONT_BRAKES = 0.5;
/** How hard the engine slows the rear wheels when it's not being used. */
const ENGINE_BRAKE = 5;
// The handbrake locks the rear wheels. They slide, so they no longer keep the
// car straight, but only slow it down.
// On oil the tyres hardly grip. The engine loses some of its power, the brakes
// most of theirs, and the handbrake does nothing.
const OILED_GRIP = 0.2; // the part that's left
const OILED_ENGINE = 0.7; // the same
const OILED_BRAKE = 0.3; // the same
// A damaged car's wheels turn as far as any other's, but late: this part of
// their response is lost at worst.
const DAMAGED_RESPONSE_LOSS = 0.8;
// They also wobble: this far either way at worst (in radians), and this fast (in
// radians per second).
const WOBBLE = 0.1;
const WOBBLE_RATE = 7;
/**
 * Tyres push at ground level, which leans the car over. This is how far below
 * its centre they act as if they were: less than really, or it would roll over
 * in every corner.
 */
const LEAN = 0.3;
const WALL_BOUNCE = 0.2;
/** Scraping along a wall slows cars by this part of how hard they're pressed to it. */
const WALL_FRICTION = 0.4;
export const CAR_RADIUS = 1.4;
// Cars hit each other as two circles, one over each axle.
export const BUMPER_OFFSET = 0.85;
export const BUMPER_RADIUS = 0.95;
export const CAR_HEIGHT = 1.2;
/**
 * How fast cars part, compared to how fast they met. From about 0.8, spinning
 * them as well would add energy.
 */
const CAR_BOUNCE = 0.8;

/**
 * How low cars hit each other, relative to their centres: exaggerated, to roll
 * a car that is hit from the side. Nose to tail, it makes no difference.
 */
const HIT_HEIGHT = -1;
/** Only hits harder than this spin or roll a car: rubbing along is harmless. */
const SOFT_HIT = 18;
/**
 * But pushing a car that's going sideways turns it, at whichever end it's pushed:
 * this much, compared to what a real push would do.
 */
const PUSH_TURN = 1;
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

/** Fallen cars stop here, out of sight below the sea... */
export const SUNK_Y = SEA_LEVEL - 8;

/** ...or the mountain. */
const BURIED_Y = VALLEY - 10;

/** How hard the engine pushes, at some speed in the direction it's pushing. */
function enginePower(speed: number, boost: number, { top, pull } = gears()) {
  const part = Math.max(0, speed / (top * boost)) ** FADE;
  // At the maximum, it's just enough to make up for the drag.
  const least = DRAG * top;
  return boost * Math.max(0, pull + (least - pull) * part);
}

/** How far a car drives to reach what counts as its top speed, in metres. */
const RUN_UP = 400;
/** The speed it has by then, from a standing start. */
function speedAfterRunUp(gears: typeof USUAL_GEARS) {
  let speed = 0;
  for (let driven = 0; driven < RUN_UP; driven += speed * DT) {
    speed = (speed + enginePower(speed, 1, gears) * DT) * Math.exp(-DRAG * DT);
  }
  return speed;
}
/** On every track but the speedway. */
export const TOP_SPEED = speedAfterRunUp(USUAL_GEARS);
const SPEEDWAY_SPEED = speedAfterRunUp(SPEEDWAY_GEARS);
/** On this one. */
export const topSpeed = () => isOn("speedway") ? SPEEDWAY_SPEED : TOP_SPEED;

/**
 * The part of its weight that the front gains, and the rear loses, when slowing
 * down this hard. So lifting off or braking tucks the nose in, and lets the rear
 * slide. Really, power would move it back again, but these cars have so much
 * that they'd never slide.
 */
const weightShift = (slowing: number, { weightTransfer }: Grip) =>
  weightTransfer * Math.max(0, slowing) * CENTRE_HEIGHT / (AXLE * GRAVITY);

/** Metres it takes to slow down with both the brakes and the handbrake. */
export function brakingDistance(
  from: number,
  to: number,
  on: Grip = MATERIALS.ice,
) {
  if (from <= to) return 0;
  // Drag grows with speed, and the brakes always slow it by as much.
  // Going straight, no weight moves: see CALM_SHIFT.
  const { grip, slidingGrip, rearGrip } = on;
  const brakes = Math.min(BRAKE * FRONT_BRAKES, grip / 2 * BRAKE_GRIP) +
    grip / 2 * rearGrip * slidingGrip;
  const slowing = (speed: number) => DRAG * speed + brakes;
  return (from - to) / DRAG -
    brakes / DRAG ** 2 * Math.log(slowing(from) / slowing(to));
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
  /** Which way its front wheels are turned, from -1 (right) to 1 (left). */
  steering: number;
  /** How far through its wobble a damaged car is, in radians. */
  wobble: number;
  /** How far its rear wheels have broken loose, from 0 to 1. */
  wheelspin: number;
}

export function spawnCar(id = 0, start?: number, size = 1): Car {
  return carAt(gridSlot(id, start, size), size);
}

/** One that stands still there. */
export function carAt(slot: ReturnType<typeof gridSlot>, size = 1): Car {
  return {
    size,
    x: slot.x,
    y: slot.y,
    z: slot.z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: slot.heading,
    yawRate: 0,
    steering: 0,
    wobble: 0,
    wheelspin: 0,
    pitch: slot.pitch,
    roll: 0,
    pitchRate: 0,
    rollRate: 0,
  };
}

/** How hard cars are pushed off boats and icebergs. */
const PUSH_OFF = 12;

/** Below road level: gone over the edge, with no way back. */
export function hasFallen(car: Pick<Car, "x" | "y" | "z">) {
  return heightAbove(car) < -FALLEN_DEPTH;
}

/** In the sea, or that far down the mountain: out of the round. */
export function isOut(car: Car) {
  return heightAbove(car) < -depthOut(car.x, car.z);
}

export function isAirborne(car: Car) {
  return hasFallen(car) ||
    car.y - (groundAt(car.x, car.z, ALL_WALLS)?.y ?? heightNear(car.x, car.z)) >
      AIRBORNE_HEIGHT * car.size;
}

/** On its side or roof, or about to be. */
export function isFlipped(car: Car) {
  return uprightness(car) < FLIPPED;
}

/** Come to rest, or sliding along, where the wheels are no use. */
export function isStranded(car: Car) {
  return isFlipped(car) && !isAirborne(car);
}

/** How far along the car its bumpers are, from the middle. */
export const bumpersOf = ({ size }: Sized) => [
  -BUMPER_OFFSET * size,
  BUMPER_OFFSET * size,
];

/** Close enough in height to touch. */
export const sameHeight = (
  a: Pick<Car, "y" | "size">,
  b: Pick<Car, "y" | "size">,
) => Math.abs(a.y - b.y) <= CAR_HEIGHT * (a.size + b.size) / 2;

/**
 * Where two cars overlap, if they do: how deep, the direction from a to b, and
 * which of their bumpers it is.
 */
export function overlapOf(a: Car, b: Car) {
  if (hasFallen(a) || hasFallen(b) || !sameHeight(a, b)) return null;
  const sizes = a.size + b.size;
  const reach = (BUMPER_OFFSET + BUMPER_RADIUS) * sizes;
  if (Math.hypot(b.x - a.x, b.z - a.z) >= reach) return null;

  // Find the closest pair of bumpers.
  let gap = Infinity, nx = 1, nz = 0, onA = 0, onB = 0;
  for (const i of bumpersOf(a)) {
    for (const j of bumpersOf(b)) {
      const dx = b.x + Math.sin(b.heading) * j - a.x - Math.sin(a.heading) * i;
      const dz = b.z + Math.cos(b.heading) * j - a.z - Math.cos(a.heading) * i;
      const dist = Math.hypot(dx, dz);
      if (dist >= gap) continue;
      [gap, onA, onB] = [dist, i, j];
      if (dist > 0) [nx, nz] = [dx / dist, dz / dist];
    }
  }
  const overlap = BUMPER_RADIUS * sizes - gap;
  return overlap > 0 ? { overlap, nx, nz, onA, onB } : null;
}

/**
 * Spin a car round, or tip it over, after a hit on one of its bumpers that
 * changed its speed by this much. (nx, nz) points at what it hit.
 */
export function joltCar(
  car: Car,
  bumper: number,
  nx: number,
  nz: number,
  change: number,
) {
  const jolt = Math.max(0, change - SOFT_HIT);
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const radius = BUMPER_RADIUS * car.size;
  const fromSide = (nx * cos - nz * sin) ** 2;
  twist(
    car,
    [
      sin * bumper + nx * radius,
      HIT_HEIGHT * car.size * fromSide,
      cos * bumper + nz * radius,
    ],
    [-nx * jolt, 0, -nz * jolt],
  );
}

/**
 * How fast to turn a car that's going sideways, when another pushes it less hard
 * than it takes to jolt it. The bumper is the one of the other that touches it.
 */
function turnFrom(
  car: Car,
  other: Car,
  bumper: number,
  nx: number,
  nz: number,
  change: number,
) {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const speed = Math.hypot(car.vx, car.vz);
  const sideways = Math.abs(car.vx * cos - car.vz * sin) / Math.max(1, speed);
  // Where along the car it's pushed, from the middle.
  const x = other.x + Math.sin(other.heading) * bumper - car.x;
  const z = other.z + Math.cos(other.heading) * bumper - car.z;
  const most = BUMPER_OFFSET * car.size;
  const at = Math.max(-most, Math.min(most, x * sin + z * cos));
  // Fading out towards those that jolt it instead.
  const soft = Math.min(change, Math.max(0, SOFT_HIT - change));
  return PUSH_TURN * sideways ** 2 * soft * at * (nz * sin - nx * cos) /
    (INERTIA[1] * car.size ** 2);
}

/** Turn both, with no more energy than this, which they lost when they hit. */
function turnPushed(
  a: Car,
  b: Car,
  turnA: number,
  turnB: number,
  lost: number,
) {
  const inertia = [a, b].map(({ size }) => INERTIA[1] * size ** 2);
  const half = (inertia[0] * turnA ** 2 + inertia[1] * turnB ** 2) / 2;
  if (half === 0) return;
  const already = inertia[0] * a.yawRate * turnA +
    inertia[1] * b.yawRate * turnB;
  const most = (Math.sqrt(already ** 2 + 4 * half * lost) - already) /
    (2 * half);
  const part = Math.max(0, Math.min(1, most));
  a.yawRate += turnA * part;
  b.yawRate += turnB * part;
}

/**
 * Push two overlapping cars apart and bounce them off each other. Returns
 * whether they touched.
 */
export function collide(a: Car, b: Car) {
  const found = overlapOf(a, b);
  if (!found) return false;
  const { overlap, nx, nz, onA, onB } = found;

  a.x -= nx * overlap / 2;
  a.z -= nz * overlap / 2;
  b.x += nx * overlap / 2;
  b.z += nz * overlap / 2;
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return true;
  const impulse = closing * (1 + CAR_BOUNCE) / 2;
  a.vx -= nx * impulse;
  a.vz -= nz * impulse;
  b.vx += nx * impulse;
  b.vz += nz * impulse;
  joltCar(a, onA, nx, nz, impulse);
  joltCar(b, onB, -nx, -nz, impulse);
  turnPushed(
    a,
    b,
    turnFrom(a, b, onB, nx, nz, impulse),
    turnFrom(b, a, onA, -nx, -nz, impulse),
    closing ** 2 * (1 - CAR_BOUNCE ** 2) / 4,
  );
  return true;
}

/**
 * Advance one car by one tick, in place. Boost multiplies engine power, and so
 * top speed too. Damage, from 0 to 1, makes it wobble and
 * hard to steer.
 */
/**
 * Cars that ride up the rock beside the mountain road would mostly land on their
 * roofs. So there, and this close to it, they turn back onto their wheels.
 */
const STEADY_MARGIN = 1.25;
/** How hard, in radians per second squared, and how quickly they stop rolling. */
const STEADY_PUSH = 30;
const STEADY_DAMPING = 4;

function steady(car: Car) {
  if (!isNearRockFace(car.x, car.z, STEADY_MARGIN)) return;
  const [, up] = axesOf(car);
  const over = cross(up, [0, 1, 0]);
  const [x, yaw, z] = spinOf(car);
  const left = Math.exp(-STEADY_DAMPING * DT);
  setSpin(car, [
    x * left + over[0] * STEADY_PUSH * DT,
    yaw,
    z * left + over[2] * STEADY_PUSH * DT,
  ]);
}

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
  if (fallen) stepBody(car, DT, groundBelow);
  else {
    drive(car, input, oiled, boost, damage, ground);
    stepBody(car, DT, ground);
    steady(car);
  }
  const lowest = hasSea() ? SUNK_Y : BURIED_Y;
  if (car.y < lowest) {
    car.y = lowest;
    car.vx = car.vy = car.vz = 0;
    car.yawRate = car.pitchRate = car.rollRate = 0;
  }
  hitWalls(car, walls);
}

/** The part of its grip a tyre has at this angle, given what's left if it slides. */
function gripAt(slip: number, { peakSlip }: Grip, sliding: number) {
  const part = slip / peakSlip;
  if (part < 1) return part * (2 - part);
  return sliding + (1 - sliding) / (1 + (part - 1) ** 2);
}

/** How much of the car's weight an axle feels when pushed sideways. */
const AXLE_LOAD = 1 / (1 + AXLE ** 2 / INERTIA[1]);

/**
 * How an axle's tyres push the car in a tick, forwards and to the left, given
 * how it's moving, how far its wheels are turned, its grip, and how hard the
 * engine or brakes are pushing.
 */
function tyrePush(
  forward: number,
  side: number,
  angle: number,
  on: Grip,
  grip: number,
  sliding: number,
  engine: number,
  brakes: number,
  mostShared = MOST_SHARED,
  wheelspin = 0,
) {
  const most = grip * BRAKE_GRIP;
  const drive = engine + Math.max(-most, Math.min(most, brakes));
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const along = forward * cos + side * sin;
  const across = side * cos - forward * sin;
  const shared = Math.min(
    mostShared,
    SHARING * Math.abs(drive) / Math.max(grip, 1e-6),
  );
  const used = shared + Math.max(0, SPIN_SHARED - shared) * wheelspin;
  const hold = grip * Math.sqrt(1 - used ** 2) *
    gripAt(Math.atan2(Math.abs(across), Math.abs(along)), on, sliding);
  // No more than it takes to stop it sliding.
  const push = -Math.sign(across) *
    Math.min(hold * DT, Math.abs(across) * AXLE_LOAD);
  return [drive * DT * cos - push * sin, drive * DT * sin + push * cos];
}

/** The same for wheels that are locked: friction, whichever way they slide. */
function lockedPush(
  forward: number,
  side: number,
  { slidingGrip }: Grip,
  grip: number,
) {
  const speed = Math.hypot(forward, side);
  if (speed === 0) return [0, 0];
  const push = Math.min(grip * slidingGrip * DT, speed * AXLE_LOAD) / speed;
  return [-forward * push, -side * push];
}

/** How far the front wheels turn at full lock. */
function lockAt(speed: number, { grip, peakSlip }: Grip) {
  // Enough for the tightest corner that there's grip for.
  const corner = 2 * AXLE * grip / Math.max(1, speed ** 2);
  return Math.min(MAX_STEER, corner + LOCK_SLIP * peakSlip);
}

/** How far the front wheels turn for someone who steers into a slide. */
function counterAngle(
  steering: number,
  side: number,
  forward: number,
  usual: number,
  { peakSlip }: Grip,
) {
  const way = Math.sign(steering);
  // A little further than the way it's going is where they pull the hardest.
  const best = Math.min(
    MAX_COUNTER,
    way * Math.atan2(side, forward) + LOCK_SLIP * peakSlip,
  );
  const more = Math.max(0, best - way * usual);
  return usual + way * more * Math.abs(steering);
}

function drive(
  car: Car,
  input: Input,
  oiled: boolean,
  boost: number,
  damage: number,
  ground: Ground,
) {
  const { steer, throttle } = input;
  const response = STEER_RESPONSE * (1 - DAMAGED_RESPONSE_LOSS * damage);
  car.steering += (steer - car.steering) * (1 - Math.exp(-response * DT));

  // Everything here is weaker with fewer wheels down. The front ones steer, the
  // rear ones have the engine, and all of them brake and grip.
  const { front, rear, traction, normal, frontOn, rearOn } = footing(
    car,
    ground,
  );
  if (traction === 0) {
    car.wheelspin = 0;
    return;
  }
  // Split velocity into forward and sideways (left) parts, along the road.
  const heading: Vec = [Math.sin(car.heading), 0, Math.cos(car.heading)];
  const ahead = normalized(plus(heading, normal, -dot(heading, normal)));
  const left = cross(normal, ahead);
  const velocity: Vec = [car.vx, car.vy, car.vz];
  const forward = dot(velocity, ahead);
  const side = dot(velocity, left);
  const speed = Math.hypot(forward, side);
  const time = DT * traction;

  const slide = forward > 0 ? forward * side / Math.max(1, speed ** 2) : 0;
  // No help for those who steer to make it slide further.
  const help = car.steering * slide < 0
    ? 1 - NO_HELP * Math.min(1, Math.abs(car.steering))
    : 1;
  const fast = Math.max(0, Math.min(1, 1 - (FAST_SPEED - speed) / FAST_FADE));
  const caster = CASTER * (1 - (1 - FAST_CASTER) * fast);
  const turning = car.yawRate * AXLE;
  // Countersteering stops it: steering the way that the rear is sliding.
  const isCountering = car.steering * (side - turning) > COUNTER_SPEED;
  const countering = isCountering
    ? 1
    : Math.max(0, 1 - 2 * Math.abs(car.steering));

  const braking = throttle < 0 && forward > 0;
  const brakes = braking ? throttle * BRAKE * (oiled ? OILED_BRAKE : 1) : 0;
  const engine = braking ? 0 : throttle * (oiled ? OILED_ENGINE : 1) *
      enginePower(forward * Math.sign(throttle), boost) -
    ENGINE_BRAKE * (1 - CALM_ENGINE * countering) *
      (1 - Math.abs(throttle)) *
      Math.max(-1, Math.min(1, forward / 5));
  const hold = oiled ? OILED_GRIP : 1;

  const slowness = Math.max(0, Math.min(1, (CALM_SPEED - speed) / CALM_FADE));
  // How much the engine asks of the rear tyres, and how much cornering does.
  const asked = Math.max(0, engine) /
    (rearOn.grip / 2 * rearOn.rearGrip * hold);
  const slip = Math.min(
    1,
    Math.atan2(Math.abs(side - turning), Math.abs(forward)) / rearOn.peakSlip,
  );
  const cornering = slip * (2 - slip);
  const wanted = throttle <= 0 || input.handbrake ? 0 : cornering *
    Math.max(0, Math.min(1, (asked - SPIN_FROM) / (SPIN_FULL - SPIN_FROM))) *
    (1 - (1 - SPIN_FAST) * Math.min(1, speed / SPIN_SPEED)) *
    (isCountering ? 1 - SPIN_CAUGHT : 1);
  const change = wanted - car.wheelspin;
  car.wheelspin += change *
    (1 - Math.exp(-(change > 0 ? SPIN_UP : SPIN_DOWN) * DT));
  const spin = car.wheelspin;
  const calm = slowness * countering;

  const most = (frontOn.grip + rearOn.grip) / 2 * hold;
  // Weight moving forwards starts a slide, but shouldn't stop anyone catching it.
  const shift = (1 - CALM_SHIFT * countering) * weightShift(
    -Math.max(-most, Math.min(most, engine + brakes)) *
      Math.sign(forward),
    rearOn,
  );

  // Two rhythms together, so that it's hard to steer against. They turn the car
  // as much one way as the other, so on average it still goes straight.
  if (damage > 0) car.wobble += WOBBLE_RATE * time;
  const sway = damage * WOBBLE *
    (Math.cos(car.wobble) + 0.6 * Math.cos(car.wobble * 0.6)) / 2;
  const usual = Math.max(
    -MAX_CATCH,
    Math.min(
      MAX_CATCH,
      car.steering * lockAt(speed, frontOn) + caster * help * slide + sway,
    ),
  );
  const angle = isCountering && forward > 0
    ? counterAngle(car.steering, side + turning, forward, usual, frontOn)
    : usual;
  const rearGrip = rearOn.grip / 2 * hold * (1 - shift) * rearOn.rearGrip *
    rear;
  const pushes = [
    tyrePush(
      forward,
      side + turning,
      angle,
      frontOn,
      frontOn.grip / 2 * hold * (1 + shift) * front,
      frontOn.slidingGrip,
      0,
      brakes * FRONT_BRAKES * front,
    ),
    input.handbrake && !oiled
      ? lockedPush(forward, side - turning, rearOn, rearGrip)
      : tyrePush(
        forward,
        side - turning,
        0,
        rearOn,
        rearGrip,
        rearOn.slidingGrip,
        engine * (1 - SPIN_LOSS * spin) * rear,
        brakes * (1 - FRONT_BRAKES) * rear,
        MOST_SHARED + (CALM_SHARED - MOST_SHARED) * calm,
        spin,
      ),
  ];
  const slowing = Math.exp(-DRAG * time) - 1;
  let total = plus(
    plus([0, 0, 0], ahead, forward * slowing),
    left,
    side * slowing,
  );
  pushes.forEach(([along, across], i) => {
    const push = plus(plus([0, 0, 0], ahead, along), left, across);
    total = plus(total, push);
    // As if from further out on big cars, to turn as easily as any other.
    const axle = (i === 0 ? AXLE : -AXLE) * car.size ** 2;
    const lean = -LEAN * car.size;
    twist(car, plus(plus([0, 0, 0], ahead, axle), normal, lean), push);
  });
  [car.vx, car.vy, car.vz] = plus(velocity, total);
  const sideways = Math.atan2(Math.abs(side), Math.abs(forward));
  const sliding = (sideways - SMALL_SLIDE) / (BIG_SLIDE - SMALL_SLIDE);
  car.yawRate *= Math.exp(
    -YAW_DAMPING * (1 - SPIN_FREE * spin + CALM_DAMPING * calm) *
      (isCountering ? 1 - CATCH_LOSS * Math.abs(car.steering) : 1) *
      (1 - SLIDE_LOSS * Math.max(0, Math.min(1, sliding))) *
      (oiled ? OILED_GRIP : 1) * time,
  );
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
  ...isOn("wharf") && y < ARCH_HEIGHT ? POSTS : [],
  ...solidsNear(x, y, z, reach),
];

/** As much of a car as walls care about. */
export type Mover = Pick<
  Car,
  "x" | "y" | "z" | "vx" | "vy" | "vz" | "size"
>;

/** Cars bounce off walls and other solid things, but can fly over them. */
export function hitWalls(car: Mover, walls: Standing) {
  if (hasFallen(car)) {
    const boulder = boulderNear(car.x, car.y, car.z, CAR_RADIUS * car.size);
    if (boulder) bounceOut(car, boulder);
    return;
  }
  for (const box of wallsInWay(car, walls)) {
    bounceOff(car, nearestOn(box, car.x, car.z));
  }
  for (const box of solidsInWay(car, CAR_RADIUS * car.size)) {
    bounceOff(car, nearestOn(box, car.x, car.z));
  }
  const rock = rockNear(car.x, car.y, car.z, CAR_RADIUS * car.size);
  if (rock) bounceOut(car, rock);
}

/** The places where a car is up against something solid, within a margin. */
export function touchedWalls(
  car: Pick<Car, "x" | "y" | "z" | "size">,
  walls: Standing,
  margin: number,
) {
  const reach = CAR_RADIUS * car.size + margin;
  const rock = rockNear(car.x, car.y, car.z, reach);
  return [
    ...[...wallsInWay(car, walls), ...solidsInWay(car, reach)]
      .map((box) => nearestOn(box, car.x, car.z)),
    ...rock ? [{ x: rock.x, z: rock.z }] : [],
  ]
    .filter(({ x, z }) => Math.hypot(x - car.x, z - car.z) < reach);
}

/** Slower than this, cars bounce off the blade of the snow plough. */
const BLADE_SPEED = 4;
/**
 * The wheels on that side ride up the half of it by the road, as on the side of a
 * ramp. So cars are tipped up on the other two: this much of their speed goes up,
 * but no more than that.
 */
const TIP_UP = 0.1;
const MOST_TIP = 2.6;
/** How far from the middle that is. */
const TIP_SIDE = 0.85;
/**
 * Which way the half of it by the drop throws them: this much away from it and
 * up, for 1 along it. They keep this part of their speed.
 */
const SCOOP_OUT = 0.25;
const SCOOP_UP = 0.8;
const SCOOP_KEEPS = 0.95;

/** Balls don't tip over. */
const isCar = (mover: Mover): mover is Car => "rollRate" in mover;

/** Off the rock, and out of it for a car that was shoved in. */
function bounceOut(
  car: Mover,
  rock: NonNullable<ReturnType<typeof rockNear>>,
) {
  const { outX, outZ, distance } = rock;
  const deep = CAR_RADIUS * car.size - distance;
  car.x += outX * deep;
  car.z += outZ * deep;
  const into = -(car.vx * outX + car.vz * outZ);
  if (into <= 0) return;
  const blade = "blade" in rock && into > BLADE_SPEED ? rock.blade : undefined;
  // The blade of the snow plough is smooth, so cars slide along it.
  const bounce = blade ? 0 : WALL_BOUNCE;
  const speed = Math.hypot(car.vx, car.vz);
  car.vx += outX * into * (1 + bounce);
  car.vz += outZ * into * (1 + bounce);
  if (!blade) scrapeAlong(car, outX, outZ, into);
  if (blade === "slide") {
    const up = Math.min(MOST_TIP, TIP_UP * speed);
    car.vy += up;
    const side = TIP_SIDE * car.size;
    if (isCar(car)) twist(car, [-outX * side, 0, -outZ * side], [0, up, 0]);
  }
  if (blade !== "scoop") return;
  // This half of it is curved: it turns them outwards, and up into the air.
  const along = Math.hypot(car.vx, car.vz);
  if (along === 0) return;
  const [wayX, wayZ] = [
    car.vx / along + outX * SCOOP_OUT,
    car.vz / along + outZ * SCOOP_OUT,
  ];
  const kept = speed * SCOOP_KEEPS / Math.hypot(wayX, wayZ, SCOOP_UP);
  car.vx = wayX * kept;
  car.vz = wayZ * kept;
  car.vy = Math.max(car.vy, SCOOP_UP * kept);
}

/** Given the nearest point of something solid. */
function bounceOff(car: Mover, near: { x: number; z: number }) {
  const distance = Math.hypot(near.x - car.x, near.z - car.z);
  const radius = CAR_RADIUS * car.size;
  if (distance >= radius || distance === 0) return;
  const nx = (near.x - car.x) / distance;
  const nz = (near.z - car.z) / distance;
  car.x -= nx * (radius - distance);
  car.z -= nz * (radius - distance);
  const into = car.vx * nx + car.vz * nz;
  if (into > 0) {
    car.vx -= nx * into * (1 + WALL_BOUNCE);
    car.vz -= nz * into * (1 + WALL_BOUNCE);
    scrapeAlong(car, nx, nz, into);
  }
}

/** Slows a car along a wall, given which way that is and how fast it went into it. */
function scrapeAlong(car: Mover, nx: number, nz: number, into: number) {
  // Balls roll along it, and blasts should still throw cars over it.
  if (!isCar(car) || isAirborne(car)) return;
  const along = car.vx * -nz + car.vz * nx;
  const lost = Math.sign(along) *
    Math.min(Math.abs(along), WALL_FRICTION * into * (1 + WALL_BOUNCE));
  car.vx += nz * lost;
  car.vz -= nx * lost;
}

/**
 * Push a car the way it's pointing for a tick, like a rocket. That has nothing to
 * do with its tyres, so it works just as well on oil, sideways or in the air.
 */
export function thrust(car: Car, acceleration: number) {
  const [, , front] = axesOf(car);
  [car.vx, car.vy, car.vz] = plus(
    [car.vx, car.vy, car.vz],
    front,
    acceleration * DT,
  );
}

/**
 * Throw a car up and away from a blast, this many times as hard as usual, and
 * felt this far away. Returns the strength felt, 0 to 1, which doesn't depend
 * on the knockback.
 */
export function applyExplosion(
  car: Car,
  x: number,
  y: number,
  z: number,
  knockback = 1,
  radius = BLAST_RADIUS,
) {
  if (hasFallen(car)) return 0;
  const dx = car.x - x;
  const dz = car.z - z;
  // It counts from the outside, so that direct hits are as bad for any car.
  const outside = CAR_RADIUS * (car.size - 1);
  const dist = Math.max(0, Math.hypot(dx, car.y - y, dz) - outside);
  if (dist >= radius) return 0;
  const strength = 1 - dist / radius;
  if (knockback === 0) return strength;
  const push = strength * knockback;

  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  // Directly underneath there is no "away", so throw the car backwards.
  const flat = Math.hypot(dx, dz);
  const ax = flat > 0.01 ? dx / flat : -fx;
  const az = flat > 0.01 ? dz / flat : -fz;

  car.vx += ax * BLAST_OUT * push;
  car.vz += az * BLAST_OUT * push;
  car.vy = Math.max(car.vy, 0) + BLAST_UP * push;

  topple(car, ax, az, BLAST_SPIN * push);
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
