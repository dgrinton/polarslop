/**
 * A simple driver for testing: laps the track, picks up a weapon when it has
 * none, and fires at random. Oblivious to other cars, until it's knocked out:
 * then it fires missiles at whoever is left.
 */
import { hasMissile, LOCK_TICKS } from "../shared/missiles.ts";
import { brakingDistance, DT, IDLE, type Input } from "../shared/sim.ts";
import {
  centreline,
  distanceToHairpin,
  isOverRoad,
  LAP_LENGTH,
  progressAt,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "../shared/track.ts";
import { BLIND_FADE_TICKS } from "../shared/weapons.ts";
import {
  BOOST_WINDOW_TICKS,
  COUNT_TICKS,
  isAlive,
  type Racer,
  type World,
} from "../shared/world.ts";
import type { Pickup } from "./pickups.ts";

const HAIRPIN_SPEED = 18;
/** Finish slowing down this many metres before the hairpin. */
const BRAKING_MARGIN = 5;
/** While pointing well away from where it should be going. */
const TURNING_SPEED = 4;
const TURNING_ERROR = 0.6;
/** Swing round with the handbrake when this far off course at speed. */
const HANDBRAKE_ERROR = 0.25;
const HANDBRAKE_SPEED = 8;
const STUCK_SPEED = 1;
const STUCK_TICKS = 60;
const REVERSE_TICKS = 45;
/** Gently, or it would back off the road. */
const REVERSE_THROTTLE = 0.36;
/** With no road this far ahead of the car, there's no room to turn. */
const ROOM_TO_TURN = 3.5;
/** How far ahead to spot a pickup. */
const PICKUP_SIGHT = 30;
/** Chance per tick of pulling the trigger, and how long to hold it. */
const FIRE_CHANCE = 1 / 90;
const MIN_FIRE_TICKS = 15;
const MAX_FIRE_TICKS = 90;

/** Pause before aiming, after being knocked out and after each missile. */
const MIN_REST_TICKS = 60;
const MAX_REST_TICKS = 240;
/** How far from a car its reticle starts, in half screen heights. */
const AIM_FROM = 0.8;
/** How fast it closes in, per second, and how much it shakes. */
const AIM_SPEED = 2;
const AIM_SHAKE = 0.05;

/** How often it times its start well enough for a boost. */
const GOOD_START_CHANCE = 0.8;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export class Bot {
  #stuck = 0;
  #reversing = 0;
  #firing = 0;
  /** Only while knocked out. */
  #aim:
    | { rest: number; target: number | null; angle: number; far: number }
    | null = null;

  /** When in the countdown it will accelerate. */
  #startAt: number | null = null;

  constructor(readonly random: () => number) {}

  drive(racer: Racer, pickups: Pickup[], world: World): Input {
    if (!isAlive(racer)) return this.#haunt(racer, world);
    this.#aim = null;
    if (world.locked > 0) return this.#start(world.locked);
    this.#startAt = null;
    if (racer.blind > BLIND_FADE_TICKS) return { ...IDLE };
    const fire = this.#trigger(racer);
    const { car } = racer;
    const speed = Math.hypot(car.vx, car.vz);
    const progress = progressAt(car.x, car.z);
    const target = this.#wantedPickup(racer, pickups, progress) ??
      centreline(progress + 4 + speed * 0.4);
    const turn = Math.atan2(target.x - car.x, target.z - car.z) - car.heading;
    const error = Math.atan2(Math.sin(turn), Math.cos(turn));
    const turning = Math.abs(error) > TURNING_ERROR;

    this.#stuck = speed < STUCK_SPEED ? this.#stuck + 1 : 0;
    const noRoom = !isOverRoad(
      car.x + Math.sin(car.heading) * ROOM_TO_TURN,
      car.z + Math.cos(car.heading) * ROOM_TO_TURN,
    );
    // Back up when stuck, or for a three-point turn.
    if (this.#stuck > STUCK_TICKS || (turning && noRoom)) {
      this.#stuck = 0;
      this.#reversing = REVERSE_TICKS;
    }
    if (this.#reversing > 0) {
      this.#reversing--;
      // Steering is mirrored in reverse, so this swings the nose to the target.
      const steer = -clamp(error * 3);
      const forward = car.vx * Math.sin(car.heading) +
        car.vz * Math.cos(car.heading);
      const throttle = forward > 0 ? -1 : -REVERSE_THROTTLE;
      return { throttle, steer, handbrake: false, fire, aim: null };
    }

    // Flat out, until it's time to brake for the hairpin.
    const room = distanceToHairpin(progress) - BRAKING_MARGIN;
    const braking = speed > HAIRPIN_SPEED &&
      brakingDistance(speed, HAIRPIN_SPEED) > room;
    const limit = turning
      ? TURNING_SPEED
      : braking || room < 0
      ? HAIRPIN_SPEED
      : Infinity;
    return {
      // Forward speed, so that rolling backwards calls for more throttle.
      throttle: clamp(
        limit - car.vx * Math.sin(car.heading) - car.vz * Math.cos(car.heading),
      ),
      steer: clamp(error * 3),
      handbrake: turning || braking ||
        (Math.abs(error) > HANDBRAKE_ERROR && speed > HANDBRAKE_SPEED),
      fire,
      aim: null,
    };
  }

  /** Wait for the countdown, and perhaps earn a boost. */
  #start(locked: number): Input {
    if (this.#startAt === null) {
      const good = this.random() < GOOD_START_CHANCE;
      // Comfortably inside the window, or well after it.
      const off = (this.random() * 2 - 1) * (BOOST_WINDOW_TICKS - 3);
      this.#startAt = (good ? 2 : 1) * COUNT_TICKS + off;
    }
    return { ...IDLE, throttle: locked <= this.#startAt ? 1 : 0 };
  }

  /** Aim at someone who's still in, and fire once locked on. */
  #haunt(racer: Racer, world: World): Input {
    this.#aim ??= this.#rest();
    if (racer.launching > 0 || hasMissile(world, racer)) {
      this.#aim = this.#rest();
      return { ...IDLE };
    }
    const aim = this.#aim;
    if (aim.rest > 0) {
      aim.rest--;
      return { ...IDLE };
    }
    const targets = world.racers.filter(isAlive);
    if (targets.length === 0) return { ...IDLE };
    if (!targets.some((t) => t.id === aim.target)) {
      aim.target = targets[Math.floor(this.random() * targets.length)].id;
      aim.angle = this.random() * Math.PI * 2;
      aim.far = AIM_FROM;
    }
    aim.far *= Math.exp(-AIM_SPEED * DT);
    // Drift round while closing in, and never hold quite still.
    aim.angle += DT;
    const far = aim.far + AIM_SHAKE;
    return {
      ...IDLE,
      fire: racer.lock === LOCK_TICKS,
      aim: {
        car: aim.target!,
        right: Math.cos(aim.angle) * far,
        up: Math.sin(aim.angle) * far,
      },
    };
  }

  #rest() {
    const rest = MIN_REST_TICKS +
      this.random() * (MAX_REST_TICKS - MIN_REST_TICKS);
    return { rest, target: null, angle: 0, far: 0 };
  }

  #trigger({ weapon }: Racer) {
    if (!weapon) this.#firing = 0;
    else if (this.#firing > 0) this.#firing--;
    else if (this.random() < FIRE_CHANCE) {
      this.#firing = Math.round(
        MIN_FIRE_TICKS + this.random() * (MAX_FIRE_TICKS - MIN_FIRE_TICKS),
      );
    }
    return this.#firing > 0;
  }

  /**
   * The closest pickup ahead, if one is needed and the road leads there. Not
   * those in the side lanes: it can't turn off and back on without falling.
   */
  #wantedPickup({ weapon, car }: Racer, pickups: Pickup[], progress: number) {
    if (weapon) return null;
    let best = null, nearest = PICKUP_SIGHT;
    for (const p of pickups) {
      if (Math.abs(p.x) > TURN_RADIUS + TRACK_HALF_WIDTH) continue;
      const gap = progressAt(p.x, p.z) - progress;
      if ((gap + LAP_LENGTH) % LAP_LENGTH > PICKUP_SIGHT || gap === 0) continue;
      const distance = Math.hypot(p.x - car.x, p.z - car.z);
      const clear = [0.2, 0.4, 0.6, 0.8].every((t) =>
        isOverRoad(car.x + (p.x - car.x) * t, car.z + (p.z - car.z) * t)
      );
      if (clear && distance < nearest) [best, nearest] = [p, distance];
    }
    return best;
  }
}
