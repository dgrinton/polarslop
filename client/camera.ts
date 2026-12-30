/**
 * The camera everyone shares: behind the group, turning with the track, and
 * just far enough back to fit the cars. It doesn't wait for stragglers, though.
 */
import type { Car } from "../shared/sim.ts";
import { centreline } from "../shared/track.ts";
import {
  isAlive,
  isNearLeader,
  MAX_IN_VIEW,
  type Racer,
} from "../shared/world.ts";
import { clearUntil } from "./kit.ts";
import { frame, type Point } from "./framing.ts";
import type { Place } from "./synth.ts";
import type { Prediction } from "./prediction.ts";
import { camera, moveSun } from "./scene.ts";

const PITCH = 0.62;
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
const TURN_SPEED = 3;
/** How fast to settle after a car joins or leaves the group. */
const SETTLE_SPEED = 2.5;
/** Further than this, cut to the new view instead of gliding. */
const CUT_DISTANCE = 120;

/** Scenery is cleared out of the way up to this far in front of the cars. */
const CAR_ROOM = 2.5;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

let heading: number | null = null;
let position: Point | null = null;
/** Shown minus wanted position, on its way to zero. */
let error: Point = { x: 0, y: 0, z: 0 };
let group = "";

/** Behind the start screen: circle slowly over the middle of the track. */
export function showAround(seconds: number) {
  const angle = seconds * 0.05;
  camera.position.set(Math.sin(angle) * 60, 28, Math.cos(angle) * 60);
  camera.lookAt(0, 0, 0);
  moveSun(0, 0);
}

/** Start afresh, for a new connection. */
export function resetCamera() {
  heading = position = null;
  group = "";
}

/** Where a car would be if it weren't further back than the view reaches. */
function keepUp({ x, y, z }: Point, { distance }: Racer, furthest: number) {
  // Don't follow them down when they fall.
  y = Math.max(0, y);
  if (distance >= furthest) return { x, y, z };
  const real = centreline(distance);
  const moved = centreline(furthest);
  return { x: x + moved.x - real.x, y, z: z + moved.z - real.z };
}

export function updateCamera(game: Prediction, alpha: number, dt: number) {
  const cars = game.racers.filter(isAlive);
  // With nobody left, hold still.
  if (cars.length === 0) return;

  const distances = cars.map((r) => r.distance);
  const first = Math.max(...distances);
  const last = Math.max(Math.min(...distances), first - MAX_IN_VIEW);
  const middle = last + (first - last) * TURN_WITH;
  const from = centreline(middle - LOOK_SPAN / 2);
  const to = centreline(middle + LOOK_SPAN / 2);
  const wanted = Math.atan2(to.x - from.x, to.z - from.z);
  heading ??= wanted;
  heading += wrapAngle(wanted - heading) * (1 - Math.exp(-TURN_SPEED * dt));

  const edge = Math.tan(camera.fov * Math.PI / 360);
  const lens = {
    across: edge * camera.aspect * MARGIN,
    up: edge * MARGIN,
    down: edge * BOTTOM_MARGIN,
  };
  const near = cars.map((r) => isNearLeader(game.world, r));
  const poses = cars.map((r, i) =>
    keepUp(
      game.pose(r.id, alpha),
      r,
      near[i] ? -Infinity : first - MAX_IN_VIEW,
    )
  );
  const target = frame(poses, heading, PITCH, lens, MIN_DISTANCE);

  // The view fits a changed group at once, so blend from the old one.
  // That includes cars that are a lap behind coming in and out of view.
  const now = cars.map((r, i) =>
    near[i] && r.distance < first - MAX_IN_VIEW ? `${r.id} near` : r.id
  ).join();
  const jumped = [...game.teleported].length > 0;
  if (position && (now !== group || jumped)) {
    error = {
      x: position.x - target.x,
      y: position.y - target.y,
      z: position.z - target.z,
    };
    if (Math.hypot(error.x, error.y, error.z) > CUT_DISTANCE) {
      error = { x: 0, y: 0, z: 0 };
      heading = wanted;
    }
  }
  group = now;
  const keep = Math.exp(-SETTLE_SPEED * dt);
  error = { x: error.x * keep, y: error.y * keep, z: error.z * keep };
  position = {
    x: target.x + error.x,
    y: target.y + error.y,
    z: target.z + error.z,
  };

  const { x, y, z } = position;
  camera.position.set(x, y, z);
  camera.lookAt(
    x + Math.sin(heading) * Math.cos(PITCH),
    y - Math.sin(PITCH),
    z + Math.cos(heading) * Math.cos(PITCH),
  );
  // Scenery in front of the nearest car would hide it.
  clearUntil.value = Math.min(
    ...poses.map((p) => project(p)?.depth ?? 0),
  ) - CAR_ROOM;
  const xs = poses.map((p) => p.x);
  const zs = poses.map((p) => p.z);
  moveSun(
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  );
}

/** A point as the camera sees it. Right and up are in half screen heights. */
function project({ x, y, z }: Point, minDepth = 0) {
  if (heading === null || !position) return null;
  const dx = x - position.x;
  const dy = y - position.y;
  const dz = z - position.z;
  const flat = dx * Math.sin(heading) + dz * Math.cos(heading);
  const depth = flat * Math.cos(PITCH) - dy * Math.sin(PITCH);
  const scale = Math.tan(camera.fov * Math.PI / 360) *
    Math.max(depth, minDepth);
  return {
    right: (dz * Math.sin(heading) - dx * Math.cos(heading)) / scale,
    up: (flat * Math.sin(PITCH) + dy * Math.cos(PITCH)) / scale,
    depth,
  };
}

/** Where a point is on the screen, or null if it's out of view. */
export function onScreen(point: Point) {
  const at = project(point);
  return at && at.depth > 0 && Math.abs(at.up) < 1 &&
      Math.abs(at.right) < camera.aspect
    ? at
    : null;
}

/**
 * If a car is out of view: how far across the screen it would be, from 0 to 1,
 * and which way it faces, clockwise from straight ahead. Otherwise null.
 */
export function offScreen(car: Point & Pick<Car, "heading">) {
  const at = project(car, MIN_DISTANCE);
  if (heading === null || !at || onScreen(car)) return null;
  const across = 0.5 + at.right / camera.aspect / 2;
  return {
    across: Math.max(0.05, Math.min(0.95, across)),
    facing: heading - car.heading,
  };
}

/** Sounds are at full volume up to this far from the camera. */
const FULL_VOLUME_DISTANCE = 18;
/** Pans a little wider than the true angle, for effect. */
const PAN_WIDTH = 1.4;

/** How something sounds from the camera. It may be behind us. */
export function heardFrom(point: Point): Place {
  if (heading === null || !position) return { pan: 0, volume: 0 };
  const dx = point.x - position.x;
  const dz = point.z - position.z;
  const distance = Math.hypot(dx, point.y - position.y, dz);
  const right = dz * Math.sin(heading) - dx * Math.cos(heading);
  const pan = PAN_WIDTH * right / Math.max(1, distance);
  return {
    pan: Math.max(-1, Math.min(1, pan)),
    volume: Math.min(1, FULL_VOLUME_DISTANCE / distance),
  };
}
