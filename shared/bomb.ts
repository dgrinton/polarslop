/**
 * The box nobody wants: it turns the car that took it into a bomb. Touching
 * another car passes that on, along with whatever is left of the fuse. The same
 * rules as in sim.ts apply: no clocks and no randomness.
 */
import {
  explode,
  MINE_BLAST_DISTANCE,
  nextShotId,
  setOffMines,
} from "./weapons.ts";
import { type Effect, isAlive, type Racer, type World } from "./world.ts";

/** How long the fuse burns, whoever has it by then. */
export const FUSE_TICKS = 10 * 60;
/** Whoever just passed it on can't get it straight back for this long. */
export const PASSED_TICKS = 60;

/** Turn a car into a bomb, unless it already is one. */
export function lightFuse(racer: Racer) {
  if (racer.fuse === 0) racer.fuse = FUSE_TICKS;
}

/** Call when two cars touch. */
export function passBomb(a: Racer, b: Racer) {
  if (!isAlive(a) || !isAlive(b)) return;
  const [from, to] = a.fuse > 0 ? [a, b] : [b, a];
  if (from.fuse === 0 || to.fuse > 0 || to.passed > 0) return;
  to.fuse = from.fuse;
  from.fuse = 0;
  from.passed = PASSED_TICKS;
}

/** Burn the fuses down, and blow up cars that ran out of time. */
export function stepBombs(world: World, effects: Effect[]) {
  for (const r of world.racers) {
    if (r.passed > 0) r.passed--;
    if (!isAlive(r)) r.fuse = 0;
    if (r.fuse === 0 || world.locked > 0) continue;
    if (--r.fuse > 0) continue;
    const { x, y, z } = r.car;
    effects.push(explode(world, { id: nextShotId(r), x, y, z }));
    setOffMines(world, { x, y, z }, MINE_BLAST_DISTANCE, effects);
  }
}
