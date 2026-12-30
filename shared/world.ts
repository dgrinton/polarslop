/**
 * The state of a game and how it advances. Runs on the server, and on clients
 * to predict what the server will say, so the same rules apply as in sim.ts:
 * no clocks and no randomness.
 */
import {
  type Car,
  collide,
  hasFallen,
  IDLE,
  type Input,
  isOut,
  stepCar,
} from "./sim.ts";
import { stepMissiles, stepTargeting } from "./missiles.ts";
import { isDrivable, LAP_LENGTH, progressAt, type Standing } from "./track.ts";
import {
  fireWeapon,
  stepMines,
  stepShells,
  stepSlicks,
  type Weapon,
} from "./weapons.ts";

export const MAX_HEALTH = 100;
/**
 * Weapons can't take a car below this: they only make it wobbly and hard to steer. Zero
 * is for cars that are out for some other reason.
 */
export const MIN_HEALTH = 1;
/** Rounds start with a count of 3, 2, 1, each shown for half a second. */
export const COUNT_TICKS = 30;
export const COUNTDOWN_TICKS = 3 * COUNT_TICKS;
/**
 * Accelerate just as the 2 appears, and hold on until the start, for extra
 * engine power. This is how far off you can be, and what you get.
 */
export const BOOST_WINDOW_TICKS = 10;
export const BOOST_TICKS = 60;
const BOOST_POWER = 0.3;
/**
 * The camera shows cars up to this many metres of lap behind the leader, and
 * any that are this close in a straight line.
 */
export const MAX_IN_VIEW = 35;
/** Off screen, they have until this far back to recover before they're out. */
export const MAX_BEHIND = 75;
/** Extra engine power for a car that far behind; less when closer. */
const CATCH_UP_BOOST = 0.1;
/** Nobody covers this much of a lap in one tick without cutting across. */
const SHORTCUT = 10;

/** A car and whoever is driving it. The id also decides its colour. */
export interface Racer {
  id: number;
  name: string;
  isBot: boolean;
  /** From 0, or null if everyone is on their own. */
  team: number | null;
  car: Car;
  input: Input;
  /** The lower, the harder it is to steer. 0 when out of the round. */
  health: number;
  weapon: Weapon | null;
  ammo: number;
  /** Ticks until the weapon can fire. */
  reload: number;
  /** Shots fired ever, for giving them ids. */
  shots: number;
  /** Ticks left of sliding around on oil. */
  oiled: number;
  /** Ticks left of dropping their own oil. */
  spilling: number;
  /** Ticks left of being blinded by a flashbang. */
  blind: number;
  /** Metres driven along the lap since the start line of the first lap. */
  distance: number;
  /** When knocked out: the car being aimed at, and for how many ticks. */
  target: number | null;
  lock: number;
  /** Ticks until their missile launches, once fired. Held at 1 for turns. */
  launching: number;
  /** World.locked when they began accelerating in the countdown, or 0. */
  revving: number;
  /** Ticks left of the boost for a well-timed start. */
  boost: number;
  /** The server's tick when their car was last put on the grid. */
  spawned: number;
  /** In this game, from all its rounds. Can be negative. */
  points: number;
  /** The part of those that came from the last round. */
  gained: number;
}

/** Fired by a mortar. */
export interface Shell {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Launched by a knocked-out player. */
export interface Missile {
  id: number;
  owner: number;
  target: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Ticks left before it goes off by itself. */
  fuse: number;
  /** Ticks left of being blinded by a flashbang, and so not following. */
  blind: number;
}

export interface Mine {
  id: number;
  x: number;
  z: number;
  /** Ticks until it's live. */
  arming: number;
}

export interface Slick {
  id: number;
  x: number;
  z: number;
  /** Ticks left before it disappears. */
  ticks: number;
  /** Set alight by a flamethrower. */
  burning: boolean;
}

/** Something to show that has no lasting state. */
export type Effect =
  & { id: number; x: number; y: number; z: number }
  & (
    | { kind: "boom" }
    | { kind: "bullet"; toX: number; toY: number; toZ: number }
    | { kind: "shotgun"; heading: number; pitch: number; roll: number }
  );

/** R lets the server attach its own data to each racer. */
export interface World<R extends Racer = Racer> {
  racers: R[];
  shells: Shell[];
  slicks: Slick[];
  mines: Mine[];
  missiles: Missile[];
  /** Which walls are standing. Changes every round. */
  walls: Standing;
  /** Ticks left of the countdown, during which nobody can drive or shoot. */
  locked: number;
}

/** Still in the round: neither left behind nor in the sea. */
export function isAlive({ car, health }: Racer) {
  return health > 0 && !isOut(car);
}

/**
 * Whether a car can be seen beside the leader, even if it's most of a lap
 * behind after being thrown across to the other straight.
 */
export function isNearLeader({ racers }: World, { car }: Racer) {
  const alive = racers.filter(isAlive);
  if (alive.length === 0) return true;
  const { car: first } = alive.reduce((a, b) =>
    b.distance > a.distance ? b : a
  );
  return Math.hypot(car.x - first.x, car.z - first.z) <= MAX_IN_VIEW;
}

/** Whether a car is further behind than this, and out of sight. */
export const isLeftBehind = (world: World, racer: Racer, limit: number) =>
  behindLeader(world, racer) > limit && !isNearLeader(world, racer);

/** Metres along the lap between a car and whoever is in front. */
export function behindLeader({ racers }: World, racer: Racer) {
  const alive = racers.filter(isAlive).map((r) => r.distance);
  return Math.max(racer.distance, ...alive) - racer.distance;
}

/**
 * Keep count of how far a car has driven. Matches where it is, until it falls.
 */
function trackDistance(racer: Racer) {
  const { x, z } = racer.car;
  if (hasFallen(racer.car)) return;
  const moved = progressAt(x, z) - racer.distance;
  const step = moved - Math.round(moved / LAP_LENGTH) * LAP_LENGTH;
  // Over the gap it may yet fall, so wait and see where it lands.
  if (Math.abs(step) > SHORTCUT && !isDrivable(x, z)) return;
  // Being thrown across the gap onto a later part of the lap doesn't count as
  // having driven there: it puts the car most of a lap behind instead.
  racer.distance += step > SHORTCUT ? step - LAP_LENGTH : step;
}

/** Whether accelerating at this point of the countdown earns a boost. */
export const isBoostStart = (locked: number) =>
  Math.abs(locked - 2 * COUNT_TICKS) <= BOOST_WINDOW_TICKS;

function countDown(world: World) {
  world.locked--;
  for (const r of world.racers) {
    if (world.locked === 0) {
      r.boost = isBoostStart(r.revving) ? BOOST_TICKS : 0;
      r.revving = 0;
    } else if (r.input.throttle < 0.5) r.revving = 0;
    else if (r.revving === 0) r.revving = world.locked;
  }
}

/** Advance everything by one tick, in place. Returns new effects. */
export function stepWorld(world: World): Effect[] {
  const { racers } = world;
  const effects: Effect[] = [];
  if (world.locked > 0) countDown(world);
  const behind = racers.map((r) => behindLeader(world, r));
  for (const [i, r] of racers.entries()) {
    if (r.oiled > 0) r.oiled--;
    if (r.blind > 0) r.blind--;
    // Wrecks still slide and get blown about, but nobody is driving.
    const input = world.locked > 0 || !isAlive(r) ? IDLE : r.input;
    const power = 1 + CATCH_UP_BOOST * Math.min(1, behind[i] / MAX_BEHIND) +
      (r.boost > 0 ? BOOST_POWER : 0);
    if (r.boost > 0) r.boost--;
    const damage = 1 - r.health / MAX_HEALTH;
    stepCar(r.car, input, r.oiled > 0, power, world.walls, damage);
    if (r.reload > 0) r.reload--;
    else if (input.fire) fireWeapon(world, r, effects);
  }
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      collide(racers[i].car, racers[j].car);
    }
  }
  for (const r of racers) if (isAlive(r)) trackDistance(r);
  stepSlicks(world);
  stepMines(world, effects);
  stepTargeting(world);
  stepMissiles(world, effects);
  stepShells(world, effects);
  return effects;
}
