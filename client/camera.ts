/**
 * The camera everyone shares: behind the group, turning with the track, and
 * just far enough back to fit the cars. It doesn't wait for stragglers, though.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import type { Car } from "../shared/sim.ts";
import { centreline } from "../shared/track.ts";
import { isAlive, leaderOf, MAX_IN_VIEW } from "../shared/world.ts";
import { clearUntil } from "./kit.ts";
import { frame, Glide, type Point } from "./framing.ts";
import type { Place } from "./synth.ts";
import type { Prediction } from "./prediction.ts";
import { flip } from "./mirror.ts";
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
/** How fast to settle after the group or its leader changes. */
const SETTLE_SPEED = 4;
/** Further than this, cut to the new view instead of gliding. */
const CUT_DISTANCE = 120;

/** Scenery is cleared out of the way up to this far in front of the cars. */
const CAR_ROOM = 2.5;

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

let heading: number | null = null;
let position: Point | null = null;
const glide = new Glide(SETTLE_SPEED);
/** Whoever is in view, and which of them is in the lead. */
interface Group {
  first: number;
  ids: number[];
}
let group: Group | null = null;
/** It has been holding still, with nobody to follow. */
let isHeld = false;

/** Behind the start screen: circle slowly over the middle of the track. */
export function showAround(seconds: number) {
  const angle = seconds * 0.05;
  camera.position.set(Math.sin(angle) * 60, 28, Math.cos(angle) * 60);
  camera.lookAt(0, 0, 0);
  moveSun(0, 0);
}

/** Start afresh, for a new connection. */
export function resetCamera() {
  heading = position = group = null;
  isHeld = false;
  glide.cut();
}

/** The nearest place to a car that's within view of the leader. */
function keepUp({ x, y, z }: Point, first: Point) {
  // Don't follow them down when they fall.
  y = Math.max(0, y);
  const away = Math.hypot(x - first.x, z - first.z);
  const part = Math.min(1, MAX_IN_VIEW / Math.max(away, 1e-6));
  return {
    x: first.x + (x - first.x) * part,
    y,
    z: first.z + (z - first.z) * part,
  };
}

export function updateCamera(game: Prediction, alpha: number, dt: number) {
  const cars = game.racers.filter(isAlive);
  // With nobody left, hold still.
  const leader = leaderOf(game.world);
  if (!leader) {
    isHeld = !!position;
    return;
  }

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
  /** Where to be, to follow these cars. */
  const follow = ({ first, ids }: Group) => {
    const front = game.pose(first, alpha);
    const poses = ids.map((id) => keepUp(game.pose(id, alpha), front));
    const at = frame(poses, heading!, PITCH, lens, MIN_DISTANCE);
    return { at, poses };
  };
  const now = { first: leader.id, ids: cars.map((r) => r.id) };
  let { at: target, poses } = follow(now);

  // The view fits a changed group at once, and those who are far behind move
  // along with whoever is first. So glide over from the old view.
  const jumped = isHeld || game.teleported.size > 0;
  isHeld = false;
  const changed = !!group &&
    (now.first !== group.first || now.ids.join() !== group.ids.join());
  if (position && group && (changed || jumped)) {
    const isHere = (id: number) => game.racers.some((r) => r.id === id);
    if (!jumped && [group.first, ...group.ids].every(isHere)) {
      glide.jump(follow(group).at, target);
    } else {
      // The old view is gone, so go by where the camera was.
      glide.cut();
      glide.jump(position, target);
    }
    const { x, y, z } = glide.offset;
    if (Math.hypot(x, y, z) > CUT_DISTANCE) {
      glide.cut();
      heading = wanted;
      ({ at: target, poses } = follow(now));
    }
  }
  group = now;
  glide.update(dt);
  position = {
    x: target.x + glide.offset.x,
    y: target.y + glide.offset.y,
    z: target.z + glide.offset.z,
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
  ) - CAR_ROOM * leader.car.size;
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
    right: flip(dz * Math.sin(heading) - dx * Math.cos(heading)) / scale,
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
    facing: flip(heading - car.heading),
  };
}

/** Sounds are at full volume up to this far from the camera. */
const FULL_VOLUME_DISTANCE = 18;
/** Pans a little wider than the true angle, for effect. */
const PAN_WIDTH = 1.4;

/** How something sounds this far away, and this far to the right. */
function placeOf(distance: number, right: number): Place {
  const pan = PAN_WIDTH * flip(right) / Math.max(1, distance);
  return {
    pan: Math.max(-1, Math.min(1, pan)),
    volume: Math.min(1, FULL_VOLUME_DISTANCE / distance),
  };
}

/** How something sounds during a game. It may be behind us. */
export function heardFrom(point: Point): Place {
  if (heading === null || !position) return { pan: 0, volume: 0 };
  const dx = point.x - position.x;
  const dz = point.z - position.z;
  const distance = Math.hypot(dx, point.y - position.y, dz);
  return placeOf(
    distance,
    dz * Math.sin(heading) - dx * Math.cos(heading),
  );
}

/** The same behind the menus, where the camera isn't following any cars. */
export function heardInMenus({ x, y, z }: Point) {
  const away = new THREE.Vector3(x, y, z).sub(camera.position);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const distance = away.length();
  return { ...placeOf(distance, away.dot(right)), distance };
}
