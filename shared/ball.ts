/**
 * A big iron ball that a car drops behind it, going just as fast. It has no aim
 * and does no damage: it rolls, gets in the way and knocks cars about, until it
 * goes over the edge. The same rules as in sim.ts apply: no clocks and no
 * randomness.
 */
import { CAR_LENGTH, dot, GRAVITY, touching, type Vec } from "./body.ts";
import {
  BUMPER_RADIUS,
  bumpersOf,
  type Car,
  CAR_HEIGHT,
  CAR_RADIUS,
  DT,
  hasFallen,
  hitWalls,
  joltCar,
  type Mover,
} from "./sim.ts";
import {
  hasSea,
  heightAbove,
  heightNear,
  nearestRoad,
  SEA_LEVEL,
  surfaceAt,
  wallAlong,
} from "./track.ts";
import { groundAt, groundBelow } from "./wharf.ts";
import { nextShotId } from "./weapons.ts";
import type { Racer, World } from "./world.ts";

export const BALL_RADIUS = 1.6;
/** How many cars it weighs as much as. */
const BALL_MASS = 4;
/** The part of the speed that's left after hitting a car, or the ground. */
const BOUNCE = 0.3;
const GROUND_BOUNCE = 0.2;
/** It doesn't bounce off the ground at all when it lands slower than this. */
const MIN_BOUNCE_SPEED = 3;
/** Room between it and the car that drops it. */
const GAP = 0.4;
/** With more than this many about, the oldest one goes. */
export const MAX_BALLS = 8;
/** It's gone once it's all the way under water, or most of the way down. */
const GONE_Y = SEA_LEVEL - 2 * BALL_RADIUS;
const GONE_DOWN = -40;

/** x, y and z are where it touches the ground. */
export interface Ball extends Mover {
  id: number;
  vy: number;
}

/** Where it would be dropped, or null if there's a wall in the way. */
function dropSpot({ walls }: World, car: Car) {
  const away = CAR_LENGTH / 2 * car.size + GAP + BALL_RADIUS;
  const dx = -Math.sin(car.heading);
  const dz = -Math.cos(car.heading);
  const far = away + BALL_RADIUS;
  if (wallAlong(walls, car.x, car.z, dx * far, dz * far, car.y) <= 1) {
    return null;
  }
  const x = car.x + dx * away;
  const z = car.z + dz * away;
  return { x, y: heightNear(x, z) + heightAbove(car), z };
}

export const canDropBall = (world: World, car: Car) =>
  dropSpot(world, car) !== null;

export function dropBall(world: World, racer: Racer) {
  const { car } = racer;
  const spot = dropSpot(world, car);
  if (!spot) return;
  const { vx, vy, vz } = car;
  // As big as a car of this size, as far as walls are concerned.
  const size = BALL_RADIUS / CAR_RADIUS;
  world.balls.push({ id: nextShotId(racer), ...spot, vx, vy, vz, size });
  if (world.balls.length > MAX_BALLS) world.balls.shift();
}

/** Past the edge of the road, it tips over that rather than sinking into it. */
function tipOver(ball: Ball) {
  const edge = nearestRoad(ball.x, ball.z);
  if (edge.distance === 0 || edge.distance >= BALL_RADIUS) return;
  const top = surfaceAt(edge.x, edge.z)?.y ?? heightNear(edge.x, edge.z);
  const up = ball.y + BALL_RADIUS - top;
  const away = Math.hypot(edge.distance, up);
  // Once its middle is below the road, it only has to get clear of the side.
  const [flat, rise, reach] = up > 0
    ? [edge.distance / away, up / away, away]
    : [1, 0, edge.distance];
  const depth = BALL_RADIUS - reach;
  if (depth <= 0) return;
  const nx = (ball.x - edge.x) / edge.distance * flat;
  const nz = (ball.z - edge.z) / edge.distance * flat;
  ball.x += nx * depth;
  ball.y += rise * depth;
  ball.z += nz * depth;
  const into = -(ball.vx * nx + ball.vy * rise + ball.vz * nz);
  if (into <= 0) return;
  ball.vx += nx * into;
  ball.vy += rise * into;
  ball.vz += nz * into;
}

function roll(ball: Ball, { walls }: World) {
  ball.vy -= GRAVITY * DT;
  ball.x += ball.vx * DT;
  ball.y += ball.vy * DT;
  ball.z += ball.vz * DT;
  const isGone = hasFallen(ball);
  if (isGone && hasSea()) return tipOver(ball);
  const at: Vec = [ball.x, ball.y, ball.z];
  const ground = (x: number, z: number, y: number) =>
    isGone ? groundBelow(x, z, y) : groundAt(x, z, walls);
  const touch = touching(ground, at);
  if (touch) {
    const { depth, normal } = touch;
    const into = -dot([ball.vx, ball.vy, ball.vz], normal);
    const bounce = into > MIN_BOUNCE_SPEED ? GROUND_BOUNCE : 0;
    const push = Math.max(0, into) * (1 + bounce);
    ball.x += normal[0] * depth;
    ball.y += normal[1] * depth;
    ball.z += normal[2] * depth;
    ball.vx += normal[0] * push;
    ball.vy += normal[1] * push;
    ball.vz += normal[2] * push;
  } else tipOver(ball);
  hitWalls(ball, walls);
}

/** Push a car and a ball apart, and bounce them off each other. */
function hitCar(ball: Ball, car: Car) {
  if (hasFallen(car) || hasFallen(ball)) return;
  if (car.y > ball.y + 2 * BALL_RADIUS) return;
  if (ball.y > car.y + CAR_HEIGHT * car.size) return;
  let gap = Infinity, nx = 1, nz = 0, bumper = 0;
  for (const o of bumpersOf(car)) {
    const dx = ball.x - car.x - Math.sin(car.heading) * o;
    const dz = ball.z - car.z - Math.cos(car.heading) * o;
    const distance = Math.hypot(dx, dz);
    if (distance >= gap) continue;
    [gap, bumper] = [distance, o];
    if (distance > 0) [nx, nz] = [dx / distance, dz / distance];
  }
  const overlap = BALL_RADIUS + BUMPER_RADIUS * car.size - gap;
  if (overlap <= 0) return;
  const share = BALL_MASS / (1 + BALL_MASS);
  car.x -= nx * overlap * share;
  car.z -= nz * overlap * share;
  ball.x += nx * overlap * (1 - share);
  ball.z += nz * overlap * (1 - share);
  const closing = (car.vx - ball.vx) * nx + (car.vz - ball.vz) * nz;
  if (closing <= 0) return;
  const change = closing * (1 + BOUNCE) * share;
  car.vx -= nx * change;
  car.vz -= nz * change;
  ball.vx += nx * change / BALL_MASS;
  ball.vz += nz * change / BALL_MASS;
  joltCar(car, bumper, nx, nz, change);
}

/** Two of them, which weigh the same. */
function hitBall(a: Ball, b: Ball) {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const flat = Math.hypot(dx, dz);
  const overlap = 2 * BALL_RADIUS - Math.hypot(flat, dy);
  if (overlap <= 0) return;
  const [nx, nz] = flat > 0 ? [dx / flat, dz / flat] : [1, 0];
  a.x -= nx * overlap / 2;
  a.z -= nz * overlap / 2;
  b.x += nx * overlap / 2;
  b.z += nz * overlap / 2;
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return;
  const change = closing * (1 + BOUNCE) / 2;
  a.vx -= nx * change;
  a.vz -= nz * change;
  b.vx += nx * change;
  b.vz += nz * change;
}

/** Advance every ball by a tick. Those that sank are gone. */
export function stepBalls(world: World) {
  const { balls, racers } = world;
  for (const ball of balls) roll(ball, world);
  balls.forEach((ball, i) => {
    for (const other of balls.slice(i + 1)) hitBall(ball, other);
    // Those who have just blinked go through it, as they do through cars.
    for (const r of racers) if (r.blinking === 0) hitCar(ball, r.car);
  });
  const gone = hasSea() ? GONE_Y : GONE_DOWN;
  world.balls = balls.filter((b) => heightAbove(b) > gone);
}
