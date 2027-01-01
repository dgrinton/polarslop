/** How much wheels seem to spin, for everything that shows it. */
import { MATERIALS } from "../shared/materials.ts";
import { type Car, isAirborne, isFlipped } from "../shared/sim.ts";
import { surfaceAt } from "../shared/track.ts";
import type { Racer } from "../shared/world.ts";

/** The wheelspin that looks like the most there can be. */
const MOST = 0.6;
/** Less than this doesn't show. */
const SHOWS = 0.12;
/**
 * Pulling away looks like wheelspin up to this speed, in m/s, though it costs
 * no speed. On firm ground it's only this strong.
 */
const LAUNCH_SPEED = 14;
const FIRM_LAUNCH = 0.6;

/** How much a car's back wheels seem to spin, from 0 to 1. */
export function spinOf({ car, input }: { car: Car; input: Racer["input"] }) {
  const ground = surfaceAt(car.x, car.z);
  if (!ground || isAirborne(car) || isFlipped(car)) return 0;
  const ahead = car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading);
  // Not before it moves: cars are held still during the countdown.
  const launch = input.handbrake || ahead < 0.2
    ? 0
    : Math.max(0, input.throttle) * Math.max(0, 1 - ahead / LAUNCH_SPEED) *
      (MATERIALS[ground.material].loose ? 1 : FIRM_LAUNCH);
  const spin = Math.max(launch, Math.min(1, car.wheelspin / MOST));
  return spin < SHOWS ? 0 : spin;
}
