/**
 * Keeps the best bots on the road. They drive their own car a moment ahead, just
 * as the game will. If what they're about to do leaves them no way to stay on,
 * they get out of it now, while they still can.
 */
import { rightOf } from "../shared/guide.ts";
import {
  hasFallen,
  type Input,
  isAirborne,
  isFlipped,
  stepCar,
} from "../shared/sim.ts";
import { besideTrack, heightAbove, roadEdges } from "../shared/track.ts";
import {
  CATCH_UP_BOOST,
  fromLeader,
  MAX_BEHIND,
  MAX_HEALTH,
  type Racer,
  type World,
} from "../shared/world.ts";
import { besideLine, lineAt } from "./line.ts";

/** How long they go on as planned, before they'd have to get out of it. */
const PLAN_TICKS = 4;
/** And how far ahead they look after that. */
const LOOK_TICKS = 60;
/** At most about this many ticks are played through at a time, to keep up. */
const MOST_TICKS = 110;
/** They only look again after this many ticks, as it's a lot of work. */
const CHECK_EVERY = 3;
/** For the same reason, they imagine changing the controls only this often. */
const HOLD_TICKS = 3;

/** This far below the road, a car isn't getting back on. */
const LOST_DEPTH = 0.35;
/** Any nearer to an edge than this, a nudge would do it. */
const LEAST_ROOM = 1.2;
/** All is well once it goes the right way, this far from the edges. */
const SETTLED_TICKS = 6;
const SETTLED_ROOM = 2.5;
const SETTLED_ANGLE = 0.12;
/** The road may get narrower within this many seconds. */
const NARROW_SECONDS = [0, 0.4, 0.8, 1.2];
/** In the end it mustn't be about to slide off either, this much later. */
const DRIFT_SECONDS = 0.35;
/** Losing this much speed in a tick, in m/s, means that it hit something. */
const CRASH = 2.5;
/** Once they're getting out of trouble, they keep at it for this many ticks. */
const KEEP_TICKS = 6;
/** Slower than this, it can stop in time. */
const SLOW = 3;

/** Where to steer for: this many metres ahead, and this many seconds. */
const LOOK_METRES = 5;
const LOOK_SECONDS = 0.35;
const STEER_PULL = 3;
const STEER_DAMP = 0.8;
/** Backwards, cars spin more easily. */
const BACKWARDS_PULL = 6;
const BACKWARDS_DAMP = 1.4;

type Car = Racer["car"];
type Which = Parameters<typeof lineAt>[1];
/** What to do with the controls, for as long as it takes. */
type Way = (car: Car, which: Which, shift: number) => Input;

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (v: number) => Math.max(-1, Math.min(1, v));
const speedOf = ({ vx, vz }: Car) => Math.hypot(vx, vz);
const forwardOf = ({ vx, vz, heading }: Car) =>
  vx * Math.sin(heading) + vz * Math.cos(heading);

const press = (throttle: number, steer: number, handbrake = false): Input => ({
  ...{ throttle: clamp(throttle), steer: clamp(steer), handbrake },
  ...{ fire: false, aim: null },
});

/** Along the line, whichever end goes first, and this fast. */
function follow(speedFrom: (limit: number, forward: number) => number): Way {
  return (car, which, shift) => {
    const { progress } = besideTrack(car.x, car.z);
    const speed = speedOf(car);
    const forward = forwardOf(car);
    const way = forward < -1 ? -1 : 1;
    const facing = way < 0 ? car.heading + Math.PI : car.heading;
    const ahead = progress + LOOK_METRES + speed * LOOK_SECONDS;
    const to = besideLine(ahead, which, shift);
    const { bend, limit } = lineAt(progress, which);
    const error = wrap(Math.atan2(to.x - car.x, to.z - car.z) - facing);
    const [pull, damp] = way < 0
      ? [BACKWARDS_PULL, BACKWARDS_DAMP]
      : [STEER_PULL, STEER_DAMP];
    return press(
      way * (speedFrom(limit, way * forward) - way * forward),
      way * (error * pull - (car.yawRate - bend * speed) * damp),
    );
  };
}
/** Until it stands still. */
const stop = (steer: number, handbrake = false): Way => (car) =>
  press(-forwardOf(car), steer, handbrake);
const go = (throttle: number, steer: number): Way => () =>
  press(throttle, steer);

/** From what loses the least time to what's only for emergencies. */
const WAYS_OUT: Way[] = [
  follow((limit) => limit),
  follow((limit, forward) => Math.min(limit, forward * 0.7)),
  follow(() => 0),
  stop(0),
  stop(1),
  stop(-1),
  go(1, 1),
  go(1, -1),
  go(1, 0),
  go(-1, 0),
  stop(1, true),
  stop(-1, true),
];

const isLost = (car: Car) => heightAbove(car) < -LOST_DEPTH || hasFallen(car);

/** How far it is from the nearest edge, also of the road just ahead. */
function roomOf(car: Car, seconds = [0]) {
  const { progress, aside } = besideTrack(car.x, car.z);
  const speed = speedOf(car);
  return Math.min(...seconds.map((t) => {
    const { left, right } = roadEdges(progress + speed * t);
    return Math.min(aside + left, right - aside);
  }));
}

/** Just driving along, with nothing to worry about. */
function isSettled(car: Car) {
  if (isAirborne(car)) return false;
  if (speedOf(car) < SLOW) return roomOf(car) > LEAST_ROOM;
  const { heading, limit } = lineAt(besideTrack(car.x, car.z).progress);
  const side = rightOf(heading);
  const along = car.vx * Math.sin(heading) + car.vz * Math.cos(heading);
  const across = car.vx * side.x + car.vz * side.z;
  return along < limit && Math.abs(across) < 1 + along * SETTLED_ANGLE &&
    Math.abs(wrap(car.heading - heading)) < 2 * SETTLED_ANGLE &&
    roomOf(car, NARROW_SECONDS) > SETTLED_ROOM;
}

export class Lookout {
  /** What it's doing to get out of trouble, if it is. */
  #way: Way | null = null;
  #wait: number;
  /** For how long it has been doing that. */
  #since = 0;
  /** The one that would have worked last time, and the next to try after it. */
  #likely = WAYS_OUT[0];
  #next = 0;

  constructor(random: () => number) {
    // So that they don't all do their thinking at once.
    this.#wait = Math.floor(random() * CHECK_EVERY);
  }

  /** What to do instead, or the same if that's fine. */
  check(
    plan: Input,
    racer: Racer,
    world: World,
    which: Which,
    /** How far to the right of the line it is for now. */
    shift: number,
  ): Input {
    const { car } = racer;
    if (isLost(car) || isFlipped(car) || isAirborne(car)) return plan;
    if (this.#wait-- > 0) {
      return this.#way
        ? { ...this.#way(car, which, shift), fire: plan.fire }
        : plan;
    }
    this.#wait = CHECK_EVERY - 1;
    if (isSettled(car)) {
      this.#way = null;
      return plan;
    }

    const power = 1 +
      CATCH_UP_BOOST * Math.min(1, fromLeader(world, racer) / MAX_BEHIND);
    const damage = 1 - racer.health / MAX_HEALTH;
    const step = (c: Car, input: Input, tick: number) =>
      stepCar(c, input, racer.oiled > tick, power, world.walls, damage);
    let played = 0;
    /** For how long it stays on the road like that, or if it does, the least room. */
    const judge = (from: Car, way: Way, began: number) => {
      const c = { ...from };
      // Those who start out nearer to an edge only have to get away from it.
      const enough = Math.min(LEAST_ROOM, roomOf(c) - 0.2);
      let least = Infinity;
      let hasCrashed = false;
      for (let i = 0; i < LOOK_TICKS; i += HOLD_TICKS) {
        const input = way(c, which, shift);
        for (let k = 0; k < HOLD_TICKS; k++) {
          const speed = speedOf(c);
          step(c, input, began + i + k);
          hasCrashed ||= speed - speedOf(c) > CRASH;
        }
        played += HOLD_TICKS;
        if (isLost(c)) return i;
        // Bad, but better than falling off.
        if (hasCrashed) return LOOK_TICKS + i;
        if (!isAirborne(c)) least = Math.min(least, roomOf(c));
        if (i >= SETTLED_TICKS && least > enough && isSettled(c)) {
          return Infinity;
        }
      }
      const then = {
        ...c,
        ...{ x: c.x + c.vx * DRIFT_SECONDS, z: c.z + c.vz * DRIFT_SECONDS },
      };
      const isOn = Math.min(roomOf(c), roomOf(then)) > LEAST_ROOM;
      return isOn && least > enough
        ? Infinity
        : 2 * LOOK_TICKS + Math.min(least, roomOf(then));
    };

    this.#since += CHECK_EVERY;
    if (!this.#way || this.#since > KEEP_TICKS) {
      const then = { ...car };
      for (let i = 0; i < PLAN_TICKS; i++) step(then, plan, i);
      if (
        !isLost(then) && judge(then, this.#likely, PLAN_TICKS) === Infinity
      ) {
        this.#way = null;
        return plan;
      }
    }
    // Whatever keeps it on for the longest, and no dithering between them.
    let best = this.#way ?? this.#likely;
    let most = judge(car, best, 0);
    while (most < Infinity && played < MOST_TICKS) {
      const way = WAYS_OUT[this.#next++ % WAYS_OUT.length];
      const good = judge(car, way, 0);
      if (good > most) [best, most] = [way, good];
    }
    this.#likely = most === Infinity ? best : WAYS_OUT[0];
    if (best !== this.#way) this.#since = 0;
    this.#way = best;
    return { ...best(car, which, shift), fire: plan.fire };
  }
}
