/**
 * What a single hit takes down: Faves standing on the road, and loose snakes.
 * The same rules as in sim.ts apply: no clocks and no randomness.
 */
import { blastFaves, type Fave, LEG_REACH, standingAt } from "./fave.ts";
import {
  bodyAt,
  looseLength,
  type Snake,
  SNAKE_RADIUS,
  thicknessAt,
} from "./snake.ts";
import { heightAbove } from "./track.ts";
import type { World } from "./world.ts";

export interface Place {
  x: number;
  y: number;
  z: number;
}

/** How finely to look for a snake along its body, in metres. */
const STEP = 0.7;

/** A round part of one, which is all of it for a Fave. */
export interface Part {
  x: number;
  z: number;
  radius: number;
  of: Fave | Snake;
}

function partsOf(snake: Snake, step: number) {
  const parts: (Part & { y: number })[] = [];
  for (let behind = 0; behind <= looseLength(snake); behind += step) {
    const { x, y, z } = bodyAt(snake, behind);
    parts.push({ x, y, z, radius: thicknessAt(behind), of: snake });
  }
  return parts;
}

/** Everything that a shot this high above the road could hit. */
export function fragileAt(world: World, height: number, step = STEP): Part[] {
  const faves = standingAt(world, height)
    .map((of) => ({ x: of.x, z: of.z, radius: LEG_REACH, of }));
  if (height < 0 || height > 2 * SNAKE_RADIUS) return faves;
  return [...faves, ...world.snakes.flatMap((s) => partsOf(s, step))];
}

/** Whether something this wide runs into any of them. */
export const touchesFragile = (
  world: World,
  { x, y, z }: Place,
  radius: number,
) =>
  fragileAt(world, heightAbove({ x, y, z })).some((p) =>
    Math.hypot(p.x - x, p.z - z) < p.radius + radius
  );

/** Take down those that a blast reaches. */
export function blastFragile(world: World, at: Place, distance: number) {
  blastFaves(world, at, distance);
  for (const snake of world.snakes) {
    snake.isHit ||= partsOf(snake, STEP).some(({ x, y, z }) =>
      Math.hypot(x - at.x, y + SNAKE_RADIUS - at.y, z - at.z) < distance
    );
  }
}
