/** Sparks and smoke from the fuses of cars that are bombs. */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { isAlive } from "../shared/world.ts";
import { tipOf } from "./fuse.ts";
import { Pacer, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { addSpark } from "./sparks.ts";

/** Per second. */
const SPARKS = 40;
const PUFFS = 8;
/** They keep up with the car by this much of its speed. */
const DRAGGED_ALONG = 0.6;
const GREY = new THREE.Color(0x8a8d92);

const sparks = new Pacer();
const puffs = new Pacer();

export function emitFuses(game: Prediction | null, alpha: number, dt: number) {
  for (const racer of game?.racers ?? []) {
    const { id, fuse, car } = racer;
    if (fuse === 0 || !isAlive(racer)) continue;
    const at = spotOn(game!.pose(id, alpha), tipOf(fuse));
    const vx = car.vx * DRAGGED_ALONG;
    const vz = car.vz * DRAGGED_ALONG;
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
}
