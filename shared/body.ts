/**
 * Cars as solid bodies in 3D: which way up they are, how they spin, and what
 * holds them off the road. Driving is in sim.ts. The same rules apply here: no
 * clocks and no randomness.
 *
 * Orientation is stored as heading, then pitch (positive is nose down), then
 * roll (positive lifts the left side). Spin is stored about the vertical, and
 * the level axes to the left of and along the heading. A car weighs 1.
 */

import { type Grip, type MaterialName, MATERIALS } from "./materials.ts";

export type Vec = [x: number, y: number, z: number];

export interface Orientation {
  heading: number;
  pitch: number;
  roll: number;
}

/** How big a car is: 1 is the usual. Every length here is for that. */
export interface Sized {
  size: number;
}

export interface Body extends Orientation, Sized {
  x: number;
  /** Of the road under the car, if it were standing there. 0 when it is. */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yawRate: number;
  pitchRate: number;
  rollRate: number;
}

/** The road at some place: its height, and the direction away from it. */
export interface Surface {
  y: number;
  normal: Vec;
  material: MaterialName;
  /** If it's raised, the way out through its side, and how far that is. */
  side?: Side;
  /** If it has a solid outer edge, the way out through that, when it's near. */
  edge?: (x: number, y: number, z: number) => Side | null;
  /** How far under the top things still get pushed up, instead of out. */
  lip?: number;
}
interface Side {
  depth: number;
  normal: Vec;
}
/**
 * Null where there is nothing to stand on. It also gets how high the thing is
 * that asks, for where there's something above something else.
 */
export type Ground = (x: number, z: number, y: number) => Surface | null;

export const GRAVITY = 25;
/** Height of the centre of mass, when standing still. */
export const CENTRE_HEIGHT = 0.6;

/** How hard it is to spin the car about its left, up and forward axes. */
export const INERTIA: Vec = [1.1, 1.2, 0.45];

/** How far in front of and behind the centre the axles are. */
export const AXLE = 1.1;
const WHEELS: Vec[] = [
  [-0.85, 0, -AXLE],
  [0.85, 0, -AXLE],
  [-0.85, 0, AXLE],
  [0.85, 0, AXLE],
];
/** From the front of the body to the back. */
export const CAR_LENGTH = 3.4;
/** From the outside of the wheels on one side to the other. */
export const CAR_WIDTH = 2.05;
/** How far the springs give under the weight of the car. */
const SAG = 0.1;
const SPRING = GRAVITY / WHEELS.length / SAG;
const DAMPING = 4;
/** Leaning further than this (the cosine), the wheels are no use. */
const WHEELS_UP = 0.35;

/**
 * Where anything but the bottom of a wheel can touch the ground. This has to
 * match how cars are drawn in car_parts.ts, or they sink into the road.
 */
export const HULL: readonly Vec[] = [
  ...box(0.85, [-0.25, 0.25], [-CAR_LENGTH / 2, CAR_LENGTH / 2]), // body
  ...box(0.65, [0.7], [-1.05, 0.45]), // roof
  ...box(0.9, [0.65], [-1.8]), // spoiler
  ...box(CAR_WIDTH / 2, [-0.4, 0.1], [-1.1, 1.1]), // outsides of the wheels
  [0, -0.25, -1.2],
  [0, -0.25, 0],
  [0, -0.25, 1.2],
];
const HULL_FRICTION = 0.3; // it's ice
const HULL_BOUNCE = 0.25;
const MIN_BOUNCE_SPEED = 2;
/** The part of any overlap with the ground that is undone per step. */
const PUSH_OUT = 0.2;
/** Anything deeper than this has gone past the edge, and is under the road. */
const MAX_DEPTH = 0.8;
/**
 * How fast things get pushed out of the ground, at most. A car that tips over the
 * edge of the road, or slides back over it, can be far in already, and shouldn't
 * be flung away.
 */
const MAX_PUSH_OUT = 2;
/**
 * This near to the edge of the road, cars that tip over it rest on it as if it
 * were rounded, leaning out by this much. Or they can hang there for good, where
 * a bank leans them back in. Any that are more upright can still get back.
 */
const ROUNDED = 1;
const ROUNDED_LEAN = 0.3;
const TIPPED = 0.92;

/**
 * In radians per second. Any faster, and a corner that catches the ground
 * throws the car sky-high.
 */
export const MAX_SPIN = 10;
/** Bodywork moving slower than this, all told, comes to rest. */
const REST_SPEED = 0.25;

/** A tick is split up, to keep the springs steady. */
const STEPS = 2;

/** Corners at x to both sides, for each y and z. */
function box(x: number, ys: number[], zs: number[]): Vec[] {
  return ys.flatMap((y) => zs.flatMap((z): Vec[] => [[-x, y, z], [x, y, z]]));
}

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** a + b * scale */
export const plus = (a: Vec, b: Vec, scale = 1): Vec => [
  a[0] + b[0] * scale,
  a[1] + b[1] * scale,
  a[2] + b[2] * scale,
];
export const normalized = (a: Vec): Vec => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** The directions of a car's left, top and front. */
export function axesOf({ heading, pitch, roll }: Orientation): [Vec, Vec, Vec] {
  const sh = Math.sin(heading), ch = Math.cos(heading);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sr = Math.sin(roll), cr = Math.cos(roll);
  const turn = (x: number, y: number, z: number): Vec => [
    x * ch + z * sh,
    y,
    z * ch - x * sh,
  ];
  return [turn(cr, cp * sr, sp * sr), turn(-sr, cp * cr, sp * cr), [
    sh * cp,
    -sp,
    ch * cp,
  ]];
}

/**
 * Where a spot on a car is in the world, however the car is tilted. It's given
 * in metres to the left, up and forwards, from the ground under the middle of
 * a car of the usual size that's standing still.
 */
export function spotOn(
  car: { x: number; y: number; z: number } & Orientation & Sized,
  spot: { x?: number; y: number; z: number },
) {
  const [left, up, front] = axesOf(car);
  const [x, y, z] = [0, 1, 2].map((i) =>
    car.size * (left[i] * (spot.x ?? 0) + up[i] * (spot.y - CENTRE_HEIGHT) +
      front[i] * spot.z)
  );
  return { x: car.x + x, y: centreOf(car)[1] + y, z: car.z + z };
}

/** Where its centre of mass is. */
const centreOf = (
  { x, y, z, size }: { x: number; y: number; z: number } & Sized,
): Vec => [x, y + CENTRE_HEIGHT * size, z];

/** 1 when level, 0 on its side, and -1 upside down. */
export const uprightness = ({ pitch, roll }: Orientation) =>
  Math.cos(pitch) * Math.cos(roll);

/** The inverse of axesOf. The heading stays within half a turn of `near`. */
export function orientationOf(
  [left, up, front]: [Vec, Vec, Vec],
  near = 0,
): Orientation {
  const pitch = Math.asin(Math.max(-1, Math.min(1, -front[1])));
  if (Math.abs(front[1]) > 0.99999) {
    // Pointing straight up or down, heading and roll are the same thing.
    const x = left[0] * Math.cos(near) - left[2] * Math.sin(near);
    const z = left[0] * Math.sin(near) + left[2] * Math.cos(near);
    return { heading: near, pitch, roll: Math.atan2(z * Math.sign(pitch), x) };
  }
  const heading = Math.atan2(front[0], front[2]);
  const turns = Math.round((near - heading) / (2 * Math.PI));
  return {
    heading: heading + turns * 2 * Math.PI,
    pitch,
    roll: Math.atan2(left[1], up[1]),
  };
}

/** In radians per second, about each of the world's axes. */
export function spinOf(body: Body): Vec {
  const sh = Math.sin(body.heading), ch = Math.cos(body.heading);
  const { pitchRate: p, rollRate: r } = body;
  return [ch * p + sh * r, body.yawRate, ch * r - sh * p];
}

export function setSpin(body: Body, [x, y, z]: Vec) {
  const sh = Math.sin(body.heading), ch = Math.cos(body.heading);
  body.yawRate = y;
  body.pitchRate = x * ch - z * sh;
  body.rollRate = x * sh + z * ch;
}

/**
 * The change in spin from a twist: heavier about some axes than others, and for
 * bigger cars.
 */
function resist(axes: Vec[], twist: Vec, size: number): Vec {
  let result: Vec = [0, 0, 0];
  axes.forEach((axis, i) => {
    result = plus(result, axis, dot(axis, twist) / (INERTIA[i] * size ** 2));
  });
  return result;
}

/** Push a car at a point relative to its centre, but only to spin it. */
export function twist(body: Body, at: Vec, push: Vec) {
  setSpin(
    body,
    plus(spinOf(body), resist(axesOf(body), cross(at, push), body.size)),
  );
}

/** The point of a wheel that meets the road, with its spring at full stretch. */
const wheelBottom = (axes: Vec[], [x, , z]: Vec, size: number) =>
  fromCentre(axes, [x, -CENTRE_HEIGHT - SAG, z], size);

const fromCentre = ([left, up, front]: Vec[], [x, y, z]: Vec, size: number) =>
  plus(plus(plus([0, 0, 0], left, x * size), up, y * size), front, z * size);

/**
 * How far a point is into the ground, and which way is out, if it is. That's
 * through the side of a ramp, if it's nearer than the top. Things that are too
 * far down to get back up bounce off the edge of the road.
 */
export function touching(ground: Ground, [x, y, z]: Vec) {
  const surface = ground(x, z, y);
  if (!surface) return null;
  const { normal, side, edge, material, lip = MAX_DEPTH } = surface;
  const depth = (surface.y - y) * normal[1];
  if (side && side.depth < depth) {
    return side.depth < MAX_DEPTH ? { ...side, material, isSide: true } : null;
  }
  if (depth <= 0) return null;
  if (depth < lip) {
    const rounded = () => roundedOff(normal, edge?.(x, surface.y, z));
    return { depth, normal, material, isSide: false, rounded };
  }
  const out = edge?.(x, y, z);
  return out && out.depth < MAX_DEPTH
    ? { ...out, material, isSide: true }
    : null;
}

/** Which way is up from the ground there, for bodywork. */
function roundedOff(normal: Vec, out: Side | null | undefined) {
  if (!out || out.depth > ROUNDED) return normal;
  const more = ROUNDED_LEAN - dot(normal, out.normal);
  return normalized(plus(normal, out.normal, more));
}

/**
 * What fraction of the front, rear and all wheels are on the ground, which way is
 * up from it, and what it's like under each axle.
 */
export function footing(body: Body, ground: Ground) {
  const axes = axesOf(body);
  const centre = centreOf(body);
  let normal: Vec = [0, 0, 0];
  const front: Grip[] = [];
  const rear: Grip[] = [];
  if (axes[1][1] > WHEELS_UP) {
    for (const wheel of WHEELS) {
      const at = plus(centre, wheelBottom(axes, wheel, body.size));
      const touch = touching(ground, at);
      if (!touch || touch.isSide) continue;
      (wheel[2] > 0 ? front : rear).push(MATERIALS[touch.material]);
      normal = plus(normal, touch.normal);
    }
  }
  return {
    front: 2 * front.length / WHEELS.length,
    rear: 2 * rear.length / WHEELS.length,
    traction: (front.length + rear.length) / WHEELS.length,
    normal: normalized(normal),
    frontOn: blend(front),
    rearOn: blend(rear),
  };
}

/** For wheels on different materials. */
function blend(materials: Grip[]): Grip {
  const mean = (key: keyof Grip) =>
    materials.reduce((sum, m) => sum + m[key], 0) / materials.length;
  // Off the ground, it makes no difference.
  if (materials.length === 0) return MATERIALS.concrete;
  return {
    grip: mean("grip"),
    peakSlip: mean("peakSlip"),
    slidingGrip: mean("slidingGrip"),
    rearGrip: mean("rearGrip"),
    weightTransfer: mean("weightTransfer"),
  };
}

/** Where bodywork touches the ground, or is no further than this above it. */
export function scrapes(
  body: { x: number; y: number; z: number } & Orientation & Sized,
  ground: Ground,
  reach: number,
): Vec[] {
  const axes = axesOf(body);
  const centre = centreOf(body);
  return HULL.map((point) => plus(centre, fromCentre(axes, point, body.size)))
    .filter(([x, y, z]) => touching(ground, [x, y - reach, z]));
}

/** Move and turn a car for a tick. Held up by the ground, unless it's fallen. */
export function stepBody(body: Body, dt: number, ground: Ground | null) {
  for (let i = 0; i < STEPS; i++) step(body, dt / STEPS, ground);
}

function step(body: Body, dt: number, ground: Ground | null) {
  const axes = axesOf(body);
  const centre = centreOf(body);
  let velocity: Vec = [body.vx, body.vy, body.vz];
  let spin = spinOf(body);
  const tooFast = Math.hypot(...spin) / MAX_SPIN;
  if (tooFast > 1) spin = plus([0, 0, 0], spin, 1 / tooFast);
  const velocityAt = (at: Vec) => plus(velocity, cross(spin, at));
  const push = (at: Vec, impulse: Vec) => {
    velocity = plus(velocity, impulse);
    spin = plus(spin, resist(axes, cross(at, impulse), body.size));
  };

  if (ground && axes[1][1] > WHEELS_UP) {
    // All at once, so that it doesn't matter which is first.
    const pushes: [at: Vec, impulse: Vec][] = [];
    for (const wheel of WHEELS) {
      const at = wheelBottom(axes, wheel, body.size);
      const touch = touching(ground, plus(centre, at));
      if (!touch || touch.isSide) continue;
      const { depth, normal } = touch;
      const force = SPRING / body.size * depth -
        DAMPING * dot(velocityAt(at), normal);
      pushes.push([at, plus([0, 0, 0], normal, Math.max(0, force) * dt)]);
    }
    for (const [at, impulse] of pushes) push(at, impulse);
  }
  velocity[1] -= GRAVITY * dt;
  let scraping = 0;
  for (const point of ground ? HULL : []) {
    const at = fromCentre(axes, point, body.size);
    const touch = touching(ground!, plus(centre, at));
    if (!touch) continue;
    scraping++;
    const { depth } = touch;
    const isTipped = dot(axes[1], touch.normal) < TIPPED;
    const normal = (isTipped && touch.rounded?.()) || touch.normal;
    const moving = velocityAt(at);
    const into = -dot(moving, normal);
    const bounce = into > MIN_BOUNCE_SPEED ? into * HULL_BOUNCE : 0;
    const pushOut = Math.min(MAX_PUSH_OUT, PUSH_OUT * depth / dt);
    const wanted = into + bounce +
      pushOut;
    if (wanted <= 0) continue;
    const ease = (way: Vec) => {
      const lever = cross(at, way);
      return 1 + dot(lever, resist(axes, lever, body.size));
    };
    const strength = wanted / ease(normal);
    push(at, plus([0, 0, 0], normal, strength));
    const sliding = plus(moving, normal, into);
    const speed = Math.hypot(...sliding);
    if (speed < 1e-6) continue;
    const way = normalized(sliding);
    const drag = Math.min(HULL_FRICTION * strength, speed / ease(way));
    push(at, plus([0, 0, 0], way, -drag));
  }

  if (scraping > 2 && Math.hypot(...velocity, ...spin) < REST_SPEED) {
    velocity = [0, 0, 0];
    spin = [0, 0, 0];
  }

  [body.vx, body.vy, body.vz] = velocity;
  body.x += velocity[0] * dt;
  body.y += velocity[1] * dt;
  body.z += velocity[2] * dt;
  turn(body, axes, spin, dt);
}

function turn(body: Body, axes: Vec[], spin: Vec, dt: number) {
  const angle = Math.hypot(...spin) * dt;
  if (angle > 0) {
    const about = normalized(spin);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    const [left, up, front] = axes.map((axis) =>
      plus(
        plus(plus([0, 0, 0], axis, cos), cross(about, axis), sin),
        about,
        dot(about, axis) * (1 - cos),
      )
    );
    Object.assign(body, orientationOf([left, up, front], body.heading));
  }
  setSpin(body, spin);
}
