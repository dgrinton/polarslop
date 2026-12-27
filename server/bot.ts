/**
 * A simple driver for testing: laps the track, picks up a weapon when it has
 * none, and fires at random. Oblivious to other cars.
 */
import { IDLE, type Input } from "../shared/sim.ts";
import {
  centreline,
  distanceToHairpin,
  isOverRoad,
  LAP_LENGTH,
  progressAt,
} from "../shared/track.ts";
import { BLIND_FADE_TICKS } from "../shared/weapons.ts";
import type { Racer } from "../shared/world.ts";
import type { Pickup } from "./pickups.ts";

const CRUISE_SPEED = 36;
const HAIRPIN_SPEED = 14;
/** While pointing well away from where it should be going. */
const TURNING_SPEED = 4;
const TURNING_ERROR = 0.6;
/** Assumed slowing-down rate on the approach, including drag. */
const BRAKING = 14;
/** Swing round with the handbrake when this far off course at speed. */
const HANDBRAKE_ERROR = 0.25;
const HANDBRAKE_SPEED = 8;
const STUCK_SPEED = 1;
const STUCK_TICKS = 60;
const REVERSE_TICKS = 45;
/** With no road this far ahead of the car, there's no room to turn. */
const ROOM_TO_TURN = 3.5;
/** How far ahead to spot a pickup. */
const PICKUP_SIGHT = 30;
/** Chance per tick of pulling the trigger, and how long to hold it. */
const FIRE_CHANCE = 1 / 90;
const MIN_FIRE_TICKS = 15;
const MAX_FIRE_TICKS = 90;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

export class Bot {
  #stuck = 0;
  #reversing = 0;
  #firing = 0;

  constructor(readonly random: () => number) {}

  drive(racer: Racer, pickups: Pickup[]): Input {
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
      return { throttle: -1, steer, handbrake: false, fire, aim: null };
    }

    const limit = Math.min(
      turning ? TURNING_SPEED : CRUISE_SPEED,
      Math.sqrt(HAIRPIN_SPEED ** 2 + 2 * BRAKING * distanceToHairpin(progress)),
    );
    return {
      // Forward speed, so that rolling backwards calls for more throttle.
      throttle: clamp(
        limit - car.vx * Math.sin(car.heading) - car.vz * Math.cos(car.heading),
      ),
      steer: clamp(error * 3),
      handbrake: turning ||
        (Math.abs(error) > HANDBRAKE_ERROR && speed > HANDBRAKE_SPEED),
      fire,
      aim: null,
    };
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

  /** The closest pickup ahead, if one is needed and the road leads there. */
  #wantedPickup({ weapon, car }: Racer, pickups: Pickup[], progress: number) {
    if (weapon) return null;
    let best = null, nearest = PICKUP_SIGHT;
    for (const p of pickups) {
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
