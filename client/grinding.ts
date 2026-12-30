/** Sparks from cars that grind along each other, the walls or the ground. */
import { contactsOf } from "./contacts.ts";
import { spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { addSpark } from "./sparks.ts";

/** Slower than this, nothing sparks. */
const MIN_SPEED = 3;
/** Sparks for every metre of rubbing, but no more than so many per second. */
const PER_METRE = 5;
const MOST_PER_SECOND = 110;
/** And at once when things first touch, for each metre per second. */
const PER_HIT = 1.5;
const MOST_PER_HIT = 35;
/** Touching again within this many seconds isn't a new hit. */
const HIT_PAUSE = 0.2;
/** They fly along with up to this much of the car's speed. */
const DRAGGED_ALONG = 0.7;
/** In metres per second, any way and upwards: enough to clear a car. */
const SCATTER = 6;
const UPWARDS = 7;

/** When things last touched, and the part of a spark they still owe. */
const touching = new Map<string, { at: number; owed: number }>();
let clock = 0;

export function emitGrinding(game: Prediction, alpha: number, dt: number) {
  clock += dt;
  const cars = game.racers.map(({ id, car: { vx, vz } }) => ({
    id,
    vx,
    vz,
    ...game.pose(id, alpha),
  }));
  for (const c of contactsOf(cars, game.world.walls)) {
    if (c.speed < MIN_SPEED) continue;
    const last = touching.get(c.key);
    const isHit = !last || clock - last.at > HIT_PAUSE;
    let due = (last?.owed ?? 0) +
      Math.min(MOST_PER_SECOND, c.speed * PER_METRE) * dt;
    if (isHit) due += Math.min(MOST_PER_HIT, c.speed * PER_HIT);
    const count = Math.floor(due);
    touching.set(c.key, { at: clock, owed: due - count });
    for (let i = 0; i < count; i++) {
      const dragged = DRAGGED_ALONG * Math.random();
      addSpark(c, {
        x: c.vx * dragged + spread(SCATTER),
        y: Math.random() * UPWARDS,
        z: c.vz * dragged + spread(SCATTER),
      }, 0.3 + Math.random() * 0.5);
    }
  }
  for (const [key, { at }] of touching) {
    if (clock - at > HIT_PAUSE) touching.delete(key);
  }
}
