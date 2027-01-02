/**
 * The quadcopter: strapped to the roof, it works by itself to turn a car the
 * right way up and down the track, and to keep it from going over the edge.
 */
import {
  axesOf,
  cross,
  GRAVITY,
  normalized,
  plus,
  setSpin,
  spinOf,
  type Vec,
} from "./body.ts";
import { type Car, DT, hasFallen, isAirborne } from "./sim.ts";
import {
  headingAt,
  heightAbove,
  heightNear,
  isDrivable,
  isJumping,
  nearestRoad,
  progressAt,
  shoulderAt,
  type Standing,
  surfaceAt,
  wallAlong,
} from "./track.ts";
import { groundAt } from "./wharf.ts";
import { isAlive, type Racer, type World } from "./world.ts";

/** It turns a car that leans over by this much, or less if it's in the air. */
const MAX_LEAN = 0.6; // radians
const MAX_AIR_LEAN = 0.2;
/** Spinning faster than this in the air, it doesn't wait for that. */
const MAX_AIR_SPIN = 1.5; // radians per second
/** It turns a car round that faces this far from the way down the track... */
const MAX_ASTRAY = 1.75; // radians
/** ...and then, or after it has tumbled, until it's this close to it. */
const ASTRAY_LEFT = 0.2;
/** With its nose up or down more than this (the sine), it faces neither way. */
const UPENDED = 0.9;
/**
 * It lets the car tumble for this long before it turns it back. Not once it's
 * past the edge, nor again before the car has settled.
 */
export const REACT_TICKS = 35;
/** How fast it turns the car for how far there is to go, and at most. */
const TURN_PULL = 5;
const MAX_TURN = 6;
/** Turning round is quicker, to be done before a launched car lands. */
const MAX_ROUND = 9;
/** How quickly it changes the spin, in radians per second, per second. */
const TWIST = 30;
/** Lying on its roof or side, a car needs lifting to have room to turn. */
const LIFT_LEAN = 1;
const ROOM_TO_TURN = 1.2;
/** To turn round it only has to get the wheels off the ground, as they grip. */
const ROOM_TO_ROUND = 0.4;

/** It looks this far ahead for the edge, in seconds, in this many steps. */
const LOOK_AHEAD = 0.4;
const LOOKS = 5;
/** And this many metres further, to stop with a little room to spare. */
const ROOM_LEFT = 1;
/** How hard it pushes sideways and upwards, in m/s². */
const PUSH = 28;
const LIFT = GRAVITY + 22;
/** Leaning this much, with an edge this close, a car hangs over it. */
const HANGING_LEAN = 0.2; // radians
const HANGING_REACH = 1.4;
/** How fast it brings back a car that's already past the edge. */
const RETURN_SPEED = 7;
/** It holds cars up over nothing until they rise this fast. */
const RISE_SPEED = 2;

/**
 * Just idling also uses up some battery this often, in ticks. Otherwise those who never need
 * it would be stuck with it, and couldn't pick up anything else.
 */
export const IDLE_TICKS = 6;

/** A launched car lands with at least this much road around its middle. */
const FOOTING = 2.2;
/** Firing it uses up the whole battery, to throw the car this high. */
export const LAUNCH_HEIGHT = 2.7; // metres, which is about two cars

/** What the rotors do in a tick. Each is null while it isn't needed. */
export interface Flight {
  /** A change of spin. */
  turn: Vec | null;
  /** A change of speed. */
  push: Vec | null;
}

function heightOf({ x, y, z }: Car, walls: Standing) {
  const ground = groundAt(x, z, walls);
  return ground ? y - ground.y : Infinity;
}

/** Whether there's anything to stand on, other than the slope past the edge. */
const isHeldUp = ({ x, z }: { x: number; z: number }, walls: Standing) =>
  groundAt(x, z, walls) !== null && !shoulderAt(x, z);

const leanOf = (up: Vec) => Math.acos(Math.max(-1, Math.min(1, up[1])));

/** Whether a car leans or tumbles too much. */
function isTipping(car: Car, height: number) {
  const spin = spinOf(car);
  const lean = leanOf(axesOf(car)[1]);
  const isUp = height > 0.5 * car.size;
  return lean >= (isUp ? MAX_AIR_LEAN : MAX_LEAN) ||
    isUp && Math.hypot(spin[0], spin[2]) > MAX_AIR_SPIN;
}

/** Back on the road for good, rather than bouncing off it. */
const isSettled = (car: Car, height: number) =>
  Math.abs(height) < 0.3 * car.size && Math.abs(car.vy) < 2;

/** How far to the left a car has to turn to face down the track. */
function astrayOf(car: Car) {
  const [, , front] = axesOf(car);
  if (Math.abs(front[1]) > UPENDED) return 0;
  const off = headingAt(progressAt(car.x, car.z)) -
    Math.atan2(front[0], front[2]);
  return Math.atan2(Math.sin(off), Math.cos(off));
}

/** Whether a car faces the wrong way. Once it's being turned, it's stricter. */
const isAstray = ({ car, tipped }: Racer) =>
  Math.abs(astrayOf(car)) > (tipped >= REACT_TICKS ? ASTRAY_LEFT : MAX_ASTRAY);

/** How to turn a car the right way up, and down the track if it has to. */
function planTurn(car: Car, astray: number | null): Vec | null {
  const [, up, front] = axesOf(car);
  const spin = spinOf(car);
  const lean = leanOf(up);
  // Exactly upside down, either way round will do.
  const axis = Math.sin(lean) > 0.05 ? normalized(cross(up, [0, 1, 0])) : front;
  const wanted = Math.min(MAX_TURN, lean * TURN_PULL);
  const round = astray === null
    // That's up to the driver.
    ? spin[1]
    : Math.max(-MAX_ROUND, Math.min(MAX_ROUND, astray * TURN_PULL));
  const change: Vec = [
    axis[0] * wanted - spin[0],
    round - spin[1],
    axis[2] * wanted - spin[2],
  ];
  const size = Math.hypot(...change);
  return size < 1e-3
    ? null
    : plus([0, 0, 0], change, Math.min(1, TWIST * DT / size));
}

/** Where a car is about to leave the road with nothing to stop it, if it is. */
function findEdge(
  { x, y, z, vx, vy, vz }: Car,
  height: number,
  walls: Standing,
) {
  const speed = Math.hypot(vx, vz);
  const above = heightAbove({ x, y, z });
  let seconds = LOOK_AHEAD + ROOM_LEFT / Math.max(1, speed);
  if (height > 0.5) {
    // In the air, all that matters is where it comes down.
    seconds = (vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * Math.max(0, above))) /
      GRAVITY;
    if (isDrivable(x + vx * seconds, z + vz * seconds)) return null;
  }
  for (let i = 0; i <= LOOKS; i++) {
    const t = seconds * i / LOOKS;
    const at = { x: x + vx * t, z: z + vz * t };
    // Ramps are there to be jumped from.
    const ground = surfaceAt(at.x, at.z);
    if (ground && ground.y > heightNear(at.x, at.z)) return null;
    if (isDrivable(at.x, at.z)) continue;
    // So are gaps, for those who are fast enough.
    if (isJumping(at.x, at.z, vx, vz)) return null;
    const isStopped = wallAlong(walls, x, z, at.x - x, at.z - z, y) <= 1;
    return isStopped ? null : at;
  }
  return null;
}

/** Where a car hangs over the edge, with only some of its wheels on the road. */
function findOverhang(car: Car, walls: Standing) {
  const [, up] = axesOf(car);
  if (up[1] > Math.cos(HANGING_LEAN)) return null;
  const reach = HANGING_REACH * car.size;
  for (const [dx, dz] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]]) {
    const at = { x: car.x + dx, z: car.z + dz };
    if (!isHeldUp(at, walls)) return at;
  }
  return null;
}

/**
 * How to bring a launched car down on the road, with all of its wheels. It only
 * has until it lands, so it doesn't wait to see where the edge is.
 */
function planLanding(car: Car, walls: Standing): Vec | null {
  const { x, y, z, vx, vy, vz } = car;
  if (isHeldUp(car, walls) && !isAirborne(car)) return null;
  const drop = Math.max(0, vy ** 2 + 2 * GRAVITY * heightAbove({ x, y, z }));
  const seconds = Math.max(DT, (vy + Math.sqrt(drop)) / GRAVITY);
  const at = { x: x + vx * seconds, z: z + vz * seconds };
  const road = nearestRoad(at.x, at.z);
  // Look for the edge around where it lands, and aim away from it.
  const room = FOOTING * car.size;
  let [dx, dz] = [road.x - at.x, road.z - at.z];
  for (const [ox, oz] of [[room, 0], [-room, 0], [0, room], [0, -room]]) {
    if (isDrivable(road.x + ox, road.z + oz)) continue;
    dx -= ox;
    dz -= oz;
  }
  const distance = Math.hypot(dx, dz);
  if (distance < 0.05) return null;
  const push = Math.min(PUSH * DT, distance / seconds);
  return [dx / distance * push, 0, dz / distance * push];
}

/** How to keep a car on the road, if it's about to go over the edge. */
function planPush(car: Car, height: number, walls: Standing): Vec | null {
  const overhang = height < 1 ? findOverhang(car, walls) : null;
  const edge = overhang ?? findEdge(car, height, walls);
  if (!edge) return null;
  const isOver = !isHeldUp(car, walls);
  // While it's still over the road, back the way that it's leaving.
  const road = nearestRoad(edge.x, edge.z);
  const [bx, , bz] = normalized([road.x - edge.x, 0, road.z - edge.z]);
  const back = car.vx * bx + car.vz * bz;
  const wanted = (isOver || overhang ? RETURN_SPEED : 0) - back;
  const push = Math.max(0, Math.min(PUSH * DT, wanted));
  const needsLift = isOver && heightAbove(car) < 1 && car.vy < RISE_SPEED;
  if (push === 0 && !needsLift) return null;
  return [bx * push, needsLift ? LIFT * DT : 0, bz * push];
}

/**
 * Whether it was fired, and is seeing the car safely back to the ground. That's
 * the only time that anyone has one with an empty battery.
 */
export const isLaunched = ({ weapon, ammo }: Racer) =>
  weapon === "quadcopter" && ammo === 0;

/** Throw the car upwards, wherever it is and whichever way up. */
export function launch(racer: Racer) {
  const { car } = racer;
  const speed = Math.sqrt(2 * GRAVITY * LAUNCH_HEIGHT * car.size);
  car.vy = Math.max(0, car.vy) + speed;
  racer.ammo = 0;
  // No waiting to see whether it tumbles.
  racer.tipped = REACT_TICKS;
}

/** What a quadcopter is doing for a car right now, or null if it's nothing. */
export function planFlight(world: World, racer: Racer): Flight | null {
  const { car } = racer;
  if (
    racer.weapon !== "quadcopter" || world.locked > 0 || !isAlive(racer) ||
    (hasFallen(car) && !isLaunched(racer))
  ) return null;
  const { walls } = world;
  const height = heightOf(car, walls);
  const astray = isAstray(racer) ? astrayOf(car) : null;
  const turn =
    racer.tipped >= REACT_TICKS && (astray !== null || isTipping(car, height))
      ? planTurn(car, astray)
      : null;
  if (isLaunched(racer)) {
    const push = planLanding(car, walls);
    return turn || push ? { turn, push } : null;
  }
  let push = planPush(car, height, walls);
  const [, up] = axesOf(car);
  const room = up[1] < Math.cos(LIFT_LEAN)
    ? ROOM_TO_TURN
    : astray !== null
    ? ROOM_TO_ROUND
    : 0;
  if (turn && room > 0 && height < room * car.size && car.vy < RISE_SPEED) {
    push = [push?.[0] ?? 0, LIFT * DT, push?.[2] ?? 0];
  }
  return turn || push ? { turn, push } : null;
}

/** Turn and push as needed. It takes twice the battery to do both. */
export function stepQuadcopter(world: World, racer: Racer) {
  if (racer.weapon !== "quadcopter" || world.locked > 0 || !isAlive(racer)) {
    return;
  }
  const { car } = racer;
  const height = heightOf(car, world.walls);
  if (height === Infinity) racer.tipped = REACT_TICKS;
  else if (isTipping(car, height) || isAstray(racer)) {
    racer.tipped = Math.min(REACT_TICKS, racer.tipped + 1);
  } else if (racer.tipped < REACT_TICKS || isSettled(car, height)) {
    racer.tipped = 0;
  }
  const { turn, push } = planFlight(world, racer) ?? {};
  if (turn) setSpin(car, plus(spinOf(car), turn));
  if (push) {
    car.vx += push[0];
    car.vy += push[1];
    car.vz += push[2];
  }
  if (isLaunched(racer)) {
    if (!isAirborne(car) && car.vy < 2) racer.weapon = null;
    return;
  }
  racer.ammo -= (turn ? 1 : 0) + (push ? 1 : 0) + 1 / IDLE_TICKS;
  if (racer.ammo <= 0) racer.weapon = null;
}
