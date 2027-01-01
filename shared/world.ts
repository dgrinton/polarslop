/**
 * The state of a game and how it advances. Runs on the server, and on clients
 * to predict what the server will say, so the same rules apply as in sim.ts:
 * no clocks and no randomness.
 */
import { type Ball, stepBalls } from "./ball.ts";
import { BLINK_DISTANCE, BLINKING_TICKS, makeRoom } from "./blink.ts";
import { passBomb, stepBombs } from "./bomb.ts";
import { type Fave, stepFaves } from "./fave.ts";
import { stepQuadcopter } from "./quadcopter.ts";
import {
  type Car,
  collide,
  hasFallen,
  IDLE,
  type Input,
  isAirborne,
  isOut,
  stepCar,
  thrust,
} from "./sim.ts";
import { type Snake, stepSnakes } from "./snake.ts";
import { stepMissiles, stepTargeting } from "./missiles.ts";
import {
  isDrivable,
  LAP_LENGTH,
  MAX_BEHIND,
  MAX_IN_VIEW,
  progressAt,
  type Standing,
  type TrackName,
  useTrack,
} from "./track.ts";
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
/** Rounds start with a count of 3, 2, 1, each shown for a second. */
export const COUNT_TICKS = 60;
export const COUNTDOWN_TICKS = 3 * COUNT_TICKS;
/**
 * Accelerate just as the countdown reaches GO for extra engine power. This is
 * how far off you can be, before or after, and what you get.
 */
export const BOOST_WINDOW_TICKS = 10;
export const BOOST_TICKS = 60;
/** How hard its flames push the car, in m/s². The engine manages about 15. */
export const BOOST_THRUST = 18;
/** How far cars can be from the leader depends on the track. */
export { MAX_BEHIND, MAX_IN_VIEW };
/** Extra engine power for a car that far away; less when closer. */
export const CATCH_UP_BOOST = 0.5;
/** Nobody covers this much of a lap in one tick without cutting across. */
const SHORTCUT = 10;

/** A car and whoever is driving it. The id also decides its colour. */
export interface Racer {
  id: number;
  name: string;
  isBot: boolean;
  /** Whose computer they're playing on, if they're somebody's guest. */
  owner: number | null;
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
  /** Ticks that their laser has been charging. */
  charge: number;
  /** Shots fired ever, for giving them ids. */
  shots: number;
  /** Ticks left of sliding around on oil. */
  oiled: number;
  /** Ticks left of dropping their own oil. */
  spilling: number;
  /** Ticks that a quadcopter has let the car tip over or face the wrong way. */
  tipped: number;
  /** Ticks left of being blinded by a flashbang. */
  blind: number;
  /** Times they've blinked ever, to tell that from driving there. */
  blinks: number;
  /** Ticks left of going through other cars, after blinking. */
  blinking: number;
  /** Ticks until they blow up, for those who are a bomb. Or else 0. */
  fuse: number;
  /** Ticks left of not getting that back, after passing it on. */
  passed: number;
  /** Metres driven along the lap since the start line of the first lap. */
  distance: number;
  /** When knocked out: the car being aimed at, and for how many ticks. */
  target: number | null;
  lock: number;
  /** Ticks until their missile launches, once fired. */
  launching: number;
  /** Ticks until they can lock on. Only runs down while out, with no missile. */
  cooldown: number;
  /**
   * World.locked when they began accelerating in the countdown. If they hadn't
   * by the start, minus the ticks they have left to do it for a boost. Or 0.
   */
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
  /** Ticks left before whoever spilled it can slip on it too. */
  fresh: number;
  /** Set alight by a flamethrower. */
  burning: boolean;
}

/** Something to show that has no lasting state. */
export type Effect =
  & { id: number; x: number; y: number; z: number }
  & (
    | { kind: "boom" }
    /** Fave jumping, and coming down. */
    | { kind: "roar" }
    | { kind: "stomp" }
    /** And going to pieces. */
    | { kind: "break" }
    /** A snake being killed, and where all of it was. */
    | { kind: "splat"; body: { x: number; y: number; z: number }[] }
    /** The snake leaving, and its head running into a car. */
    | { kind: "hiss" }
    | { kind: "bite" }
    | { kind: "bullet" | "laser"; toX: number; toY: number; toZ: number }
    /** From one place to another, by a car of this size, at this speed. */
    | {
      kind: "blink";
      toX: number;
      toY: number;
      toZ: number;
      vx: number;
      vz: number;
      heading: number;
      pitch: number;
      roll: number;
      size: number;
    }
    | { kind: "shotgun"; heading: number; pitch: number; roll: number }
  );

/** What the host can change, as percentages of the usual. */
export interface Rules {
  damage: number;
  /** How hard they throw cars about. */
  knockback: number;
  /** Of the cars. */
  size: number;
}
export const USUAL_RULES: Rules = { damage: 100, knockback: 100, size: 100 };
type Limits = [least: number, most: number];
export const RULE_LIMITS: Record<keyof Rules, Limits> = {
  damage: [0, 300],
  knockback: [0, 300],
  // Much bigger ones would overlap on the grid.
  size: [50, 200],
};

/** Someone without a car, who watches the bots and fires missiles at them. */
export type Watcher = Pick<
  Racer,
  "id" | "input" | "shots" | "target" | "lock" | "launching" | "cooldown"
>;

/** R lets the server attach its own data to each racer. */
export interface World<R extends Racer = Racer> {
  racers: R[];
  shells: Shell[];
  slicks: Slick[];
  mines: Mine[];
  missiles: Missile[];
  /** Any Faves that have been fired, until they've come down and gone. */
  faves: Fave[];
  /** Any snakes on the loose. */
  snakes: Snake[];
  /** Iron balls rolling about. */
  balls: Ball[];
  /** Where it all happens. */
  track: TrackName;
  /** Whether the speedway is frozen over. Other tracks don't change. */
  icy: boolean;
  /** Which walls are standing. Changes every round. */
  walls: Standing;
  rules: Rules;
  /** Those who are out can fire missiles. */
  deathMissiles: boolean;
  /** Only in the demo. */
  watcher?: Watcher;
  /** Ticks left of the countdown, during which nobody can drive or shoot. */
  locked: number;
}

/** Still in the round: neither left behind nor in the sea. */
export function isAlive({ car, health }: Racer) {
  return health > 0 && !isOut(car);
}

/** On the same team. Nobody is when there are no teams. */
export const areFriends = (a: Racer, b: Racer) =>
  a.team !== null && a.team === b.team;

/** Whoever has driven furthest round, of those still in the round. */
export function leaderOf<R extends Racer>({ racers }: World<R>): R | null {
  const alive = racers.filter(isAlive);
  if (alive.length === 0) return null;
  return alive.reduce((a, b) => b.distance > a.distance ? b : a);
}

/**
 * Metres between a car and the leader, in a straight line. Along the lap would
 * be unfair on a car that turned round, and is level with the leader but on the
 * other straight.
 */
export function fromLeader(world: World, { car }: Racer) {
  const first = leaderOf(world)?.car ?? car;
  return Math.hypot(car.x - first.x, car.z - first.z);
}

/**
 * Keep count of how far a car has driven. Matches where it is, until it falls.
 */
function trackDistance(racer: Racer) {
  const { x, z } = racer.car;
  if (hasFallen(racer.car)) return;
  const moved = progressAt(x, z) - racer.distance;
  const step = moved - Math.round(moved / LAP_LENGTH) * LAP_LENGTH;
  // Blinking takes them further, but that's fair.
  const most = SHORTCUT +
    (racer.blinking === BLINKING_TICKS ? BLINK_DISTANCE : 0);
  // Over the gap it may yet fall, so wait and see where it lands.
  if (Math.abs(step) > most && !isDrivable(x, z)) return;
  // Being thrown across the gap onto a later part of the lap doesn't count as
  // having driven there: it puts the car most of a lap behind instead.
  racer.distance += step > most ? step - LAP_LENGTH : step;
}

/**
 * A car that turned round, and met the leader at the other end of the track, is
 * a lap behind. Once the leader has passed it, forget that lap, so that it can
 * take the lead again.
 */
function forgiveLaps(world: World) {
  const first = leaderOf(world);
  if (!first) return;
  for (const r of world.racers) {
    while (isAlive(r) && r.distance <= first.distance - LAP_LENGTH) {
      r.distance += LAP_LENGTH;
    }
  }
}

function countDown(world: World) {
  world.locked--;
  for (const r of world.racers) {
    const isOn = r.input.throttle >= 0.5;
    if (!isOn) r.revving = 0;
    else if (r.revving === 0) r.revving = world.locked;
    if (world.locked > 0) continue;
    r.boost = isOn && r.revving <= BOOST_WINDOW_TICKS ? BOOST_TICKS : 0;
    r.revving = isOn ? 0 : -BOOST_WINDOW_TICKS;
  }
}

/** Just after the start, it's not too late for a boost. */
function startLate(r: Racer) {
  if (r.input.throttle >= 0.5) {
    r.boost = BOOST_TICKS;
    r.revving = 0;
  } else r.revving++;
}

/** Advance everything by one tick, in place. Returns new effects. */
export function stepWorld(world: World): Effect[] {
  useTrack(world.track, world.icy);
  const { racers } = world;
  const effects: Effect[] = [];
  if (world.locked > 0) countDown(world);
  else for (const r of racers) if (r.revving < 0) startLate(r);
  const behind = racers.map((r) => fromLeader(world, r));
  for (const [i, r] of racers.entries()) {
    if (r.oiled > 0) r.oiled--;
    if (r.blind > 0) r.blind--;
    if (r.blinking > 0) r.blinking--;
    // Wrecks still slide and get blown about, but nobody is driving.
    const input = world.locked > 0 || !isAlive(r) ? IDLE : r.input;
    const power = 1 + CATCH_UP_BOOST * Math.min(1, behind[i] / MAX_BEHIND);
    if (r.boost > 0) {
      r.boost--;
      if (isAlive(r)) thrust(r.car, BOOST_THRUST);
    }
    stepQuadcopter(world, r);
    const damage = 1 - r.health / MAX_HEALTH;
    stepCar(r.car, input, r.oiled > 0, power, world.walls, damage);
    // Or they'd roll off a sloping grid.
    if (world.locked > 0 && !isAirborne(r.car)) r.car.vx = r.car.vz = 0;
    if (!input.fire) r.charge = 0;
    if (r.reload > 0) r.reload--;
    else if (input.fire) fireWeapon(world, r, effects);
  }
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const [a, b] = [racers[i], racers[j]];
      if (a.blinking === 0 && b.blinking === 0) {
        if (collide(a.car, b.car)) passBomb(a, b);
      } // Whoever blinked last stays where they are.
      else if (a.blinking >= b.blinking) makeRoom(a.car, b.car);
      else makeRoom(b.car, a.car);
    }
  }
  stepBalls(world);
  stepBombs(world, effects);
  stepFaves(world, effects);
  stepSnakes(world, effects);
  for (const r of racers) if (isAlive(r)) trackDistance(r);
  forgiveLaps(world);
  stepSlicks(world);
  stepMines(world, effects);
  stepTargeting(world);
  stepMissiles(world, effects);
  stepShells(world, effects);
  return effects;
}
