/**
 * Where the camera that everyone shares wants to be. client/camera.ts draws from
 * there, and missiles.ts launches from just behind it.
 */
import { centreline, heightNear, nearestRoad } from "./track.ts";
import {
  isAlive,
  leaderOf,
  MAX_IN_VIEW,
  type Racer,
  type World,
} from "./world.ts";

/** How far the camera is tilted down, in radians. */
export const PITCH = 0.62;
/** From top to bottom, in degrees. */
export const FIELD_OF_VIEW = 65;
const MIN_DISTANCE = 16;
/**
 * Keep cars within this much of the screen. There is less room to spare at
 * the bottom, which brings the camera closer to the front of the group.
 */
const MARGIN = 0.8;
const BOTTOM_MARGIN = 0.9;
/** Which part of the group to turn with: 0 is the last car, 1 the first. */
const TURN_WITH = 0.65;
/** Look at the track's direction over this distance, to round off corners. */
const LOOK_SPAN = 24;
/**
 * Cars further than this from any road are as good as gone, so they're ignored,
 * even in the air, as long as there are others to follow. Jumping from a side lane takes them up to 6 m away.
 */
export const MAX_OFF_TRACK = 10;

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** The camera never gets closer than this to any point. */
export const CLEARANCE = 12;

/** Tangents of the angles from the middle of the view to its edges. */
export interface Lens {
  /** To either side. */
  across: number;
  up: number;
  down: number;
}

/**
 * The closest position from which a camera sees all the points, facing along
 * a heading and tilted down by a pitch. It stays at least minDistance back
 * from the middle of the group.
 */
export function frame(
  points: Point[],
  heading: number,
  pitch: number,
  lens: Lens,
  minDistance: number,
): Point {
  const sh = Math.sin(heading), ch = Math.cos(heading);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  // The camera's axes: across (to its left), up, and forward.
  const across = { x: ch, y: 0, z: -sh };
  const up = { x: sh * sp, y: cp, z: ch * sp };
  const forward = { x: sh * cp, y: -sp, z: ch * cp };
  const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
  const depths = points.map((p) => dot(p, forward));

  /** Fit one axis, given the view's slope towards each end of it. */
  function fit(axis: Point, highSlope: number, lowSlope: number) {
    let high = -Infinity, low = -Infinity;
    points.forEach((p, i) => {
      const at = dot(p, axis);
      high = Math.max(high, at - highSlope * depths[i]);
      low = Math.max(low, -at - lowSlope * depths[i]);
    });
    return {
      depth: -(high + low) / (highSlope + lowSlope),
      /** Where to stand along the axis, from some depth: midway if roomy. */
      at: (depth: number) =>
        (high + highSlope * depth - low - lowSlope * depth) / 2,
    };
  }
  const a = fit(across, lens.across, lens.across);
  const u = fit(up, lens.up, lens.down);
  const middle = (Math.min(...depths) + Math.max(...depths)) / 2;
  const depth = Math.min(
    a.depth,
    u.depth,
    middle - minDistance,
    Math.min(...depths) - CLEARANCE,
  );
  const atAcross = a.at(depth);
  const atUp = u.at(depth);

  return {
    x: across.x * atAcross + up.x * atUp + forward.x * depth,
    y: across.y * atAcross + up.y * atUp + forward.y * depth,
    z: across.z * atAcross + up.z * atUp + forward.z * depth,
  };
}

/**
 * Those still in the round, other than any that are flying off for good. If
 * they all are, it's worth watching how far they get.
 */
export function followed<R extends Racer>({ racers }: World<R>) {
  const alive = racers.filter(isAlive);
  const near = alive.filter(({ car }) =>
    nearestRoad(car.x, car.z).distance <= MAX_OFF_TRACK
  );
  return near.length > 0 ? near : alive;
}

/** The nearest place to a car that's within view of the leader. */
function keepUp({ x, y, z }: Point, first: Point) {
  // Don't follow them down when they fall.
  y = Math.max(heightNear(x, z), y);
  const away = Math.hypot(x - first.x, z - first.z);
  const part = Math.min(1, MAX_IN_VIEW / Math.max(away, 1e-6));
  return {
    x: first.x + (x - first.x) * part,
    y,
    z: first.z + (z - first.z) * part,
  };
}

/**
 * Cars have to fit on a screen of this shape, as width over height. So everyone
 * with a wider one is just as close, and sees more to the sides.
 */
export const FIT_ASPECT = 4 / 3;

/** Where to be to see these cars, on a screen this many times as wide as high. */
export function follow(
  cars: Point[],
  first: Point,
  heading: number,
  aspect: number,
) {
  const edge = Math.tan(FIELD_OF_VIEW * Math.PI / 360);
  const lens = {
    across: edge * Math.min(aspect, FIT_ASPECT) * MARGIN,
    up: edge * MARGIN,
    down: edge * BOTTOM_MARGIN,
  };
  const poses = cars.map((car) => keepUp(car, first));
  return { at: frame(poses, heading, PITCH, lens, MIN_DISTANCE), poses };
}

/** The way to face, along the track, to follow these. There must be some. */
export function viewHeading(racers: Racer[]) {
  const distances = racers.map((r) => r.distance);
  const first = Math.max(...distances);
  const last = Math.max(Math.min(...distances), first - MAX_IN_VIEW);
  const middle = last + (first - last) * TURN_WITH;
  const from = centreline(middle - LOOK_SPAN / 2);
  const to = centreline(middle + LOOK_SPAN / 2);
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/** Where the camera is and which way it faces, or null with nobody to follow. */
export function viewOf(world: World) {
  const racers = followed(world);
  const leader = leaderOf({ ...world, racers });
  if (!leader) return null;
  const heading = viewHeading(racers);
  const cars = racers.map((r) => r.car);
  return { ...follow(cars, leader.car, heading, FIT_ASPECT).at, heading };
}
