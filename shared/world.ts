/**
 * The state of a game and how it advances. Runs on the server, and on clients
 * to predict what the server will say, so the same rules apply as in sim.ts:
 * no clocks and no randomness.
 */
import { type Car, collide, IDLE, type Input, isOut, stepCar } from "./sim.ts";
import {
  fireWeapon,
  stepMines,
  stepShells,
  stepSlicks,
  type Weapon,
} from "./weapons.ts";

export const MAX_HEALTH = 100;

/** A car and whoever is driving it. The id is also the grid slot, from 0. */
export interface Racer {
  id: number;
  car: Car;
  input: Input;
  health: number;
  weapon: Weapon | null;
  ammo: number;
  /** Ticks until the weapon can fire. */
  reload: number;
  /** Shots fired ever, for giving them ids. */
  shots: number;
  /** Ticks left of sliding around on oil. */
  oiled: number;
  /** Ticks left of being blinded by a flashbang. */
  blind: number;
  /** Rounds won. */
  wins: number;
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
}

/** Something to show that has no lasting state. */
export type Effect =
  & { id: number; x: number; y: number; z: number }
  & (
    | { kind: "boom" }
    | { kind: "bullet"; toX: number; toZ: number }
    | { kind: "shotgun"; heading: number }
  );

/** R lets the server attach its own data to each racer. */
export interface World<R extends Racer = Racer> {
  racers: R[];
  shells: Shell[];
  slicks: Slick[];
  mines: Mine[];
  /** Ticks left of the countdown, during which nobody can drive or shoot. */
  locked: number;
}

/** Still in the round: neither wrecked nor over the edge. */
export function isAlive({ car, health }: Racer) {
  return health > 0 && !isOut(car);
}

/** Advance everything by one tick, in place. Returns new effects. */
export function stepWorld(world: World): Effect[] {
  const { racers } = world;
  const effects: Effect[] = [];
  if (world.locked > 0) world.locked--;
  for (const r of racers) {
    if (r.oiled > 0) r.oiled--;
    if (r.blind > 0) r.blind--;
    // Wrecks still slide and get blown about, but nobody is driving.
    const input = world.locked > 0 || !isAlive(r) ? IDLE : r.input;
    stepCar(r.car, input, r.oiled > 0);
    if (r.reload > 0) r.reload--;
    else if (input.fire) fireWeapon(world, r, effects);
  }
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      collide(racers[i].car, racers[j].car);
    }
  }
  stepSlicks(world);
  stepMines(world, effects);
  stepShells(world, effects);
  return effects;
}
