/** Sparks and smoke from the fuses of cars and snakes that are bombs. */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { bodyAt, SNAKE_LENGTH } from "../shared/snake.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { isAlive } from "../shared/world.ts";
import { tipOf } from "./fuse.ts";
import { Pacer, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { addSpark } from "./sparks.ts";

type Spot = { x: number; y: number; z: number };

/** Per second. */
const SPARKS = 40;
const PUFFS = 8;
/** They keep up with the car by this much of its speed. */
const DRAGGED_ALONG = 0.6;
const GREY = new THREE.Color(0x8a8d92);

const sparks = new Pacer();
const puffs = new Pacer();

/** What comes off the end of one, that moves along at some speed. */
function fizz(id: number, at: Spot, vx: number, vz: number, dt: number) {
  for (let due = sparks.due(id, SPARKS * dt); due > 0; due--) {
    addSpark(at, {
      x: vx + spread(4),
      y: 1 + Math.random() * 3,
      z: vz + spread(4),
    }, 0.2 + Math.random() * 0.35);
  }
  for (let due = puffs.due(id, PUFFS * dt); due > 0; due--) {
    const size = 0.2 + Math.random() * 0.2;
    smoke.add({ ...at, vx, vz, size, color: GREY });
  }
}

export function emitFuses(game: Prediction | null, alpha: number, dt: number) {
  for (const racer of game?.racers ?? []) {
    const { id, fuse, car } = racer;
    if (fuse === 0 || !isAlive(racer)) continue;
    const at = spotOn(game!.pose(id, alpha), tipOf(fuse));
    fizz(id, at, car.vx * DRAGGED_ALONG, car.vz * DRAGGED_ALONG, dt);
  }
  // A snake's tail is its fuse.
  for (const snake of game?.world.snakes ?? []) {
    if (snake.fuse === 0) continue;
    const { x, z } = bodyAt(snake, SNAKE_LENGTH);
    // Not the same as any car's.
    fizz(MAX_PLAYERS + snake.id, { x, y: 0.3, z }, 0, 0, dt);
  }
}
