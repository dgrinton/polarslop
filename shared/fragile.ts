/**
 * What a single hit takes down: Faves standing on the road.
 * The same rules as in sim.ts apply: no clocks and no randomness.
 */
import { blastFaves, type Fave, LEG_REACH, standingAt } from "./fave.ts";
import type { World } from "./world.ts";

interface Place {
  x: number;
  y: number;
  z: number;
}

/** A round part of one. */
export interface Part {
  x: number;
  z: number;
  radius: number;
  of: Fave;
}

/** Everything that a shot at this height could hit. */
export const fragileAt = (world: World, height: number): Part[] =>
  standingAt(world, height)
    .map((of) => ({ x: of.x, z: of.z, radius: LEG_REACH, of }));

/** Whether something this wide runs into any of them. */
export const touchesFragile = (
  world: World,
  { x, y, z }: Place,
  radius: number,
) =>
  fragileAt(world, y).some((p) =>
    Math.hypot(p.x - x, p.z - z) < p.radius + radius
  );

/** Take down those that a blast reaches. */
export function blastFragile(world: World, at: Place, distance: number) {
  blastFaves(world, at, distance);
}
