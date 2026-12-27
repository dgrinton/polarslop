/** Smoke from damaged cars: the closer to wrecked, the thicker and darker. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_HEALTH } from "../shared/world.ts";
import { Pacer, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";

/** Puffs per second from a car that's all but wrecked... */
const MAX_RATE = 32;
/** ...and from one that is. */
const WRECK_RATE = 9;
/** Smoke starts with this much of the car's speed, so trails don't thin out. */
const DRAGGED_ALONG = 0.8;
/** Where on the car it comes from: the bonnet. */
const FORWARDS = 1.1;
const UP = 0.9;
/** Cars further down than this have gone into the sea. */
const DROWNED = -8;

const LIGHT = new THREE.Color(0xb4b8bc);
const DARK = new THREE.Color(0x25262a);

const pacer = new Pacer();

export function emitDamageSmoke(game: Prediction, alpha: number, dt: number) {
  for (const { id, health, car } of game.racers) {
    const { x, y, z, heading } = game.pose(id, alpha);
    const damage = 1 - Math.max(0, health) / MAX_HEALTH;
    if (damage === 0 || y < DROWNED) {
      pacer.forget(id);
      continue;
    }
    const rate = health > 0 ? damage * MAX_RATE : WRECK_RATE;
    for (let due = pacer.due(id, rate * dt); due > 0; due--) {
      smoke.add({
        x: x + Math.sin(heading) * FORWARDS + spread(0.7),
        y: y + UP,
        z: z + Math.cos(heading) * FORWARDS + spread(0.7),
        vx: car.vx * DRAGGED_ALONG + spread(1.2),
        vz: car.vz * DRAGGED_ALONG + spread(1.2),
        size: 0.75 + Math.random() * 0.5,
        color: LIGHT.clone().lerp(DARK, damage),
      });
    }
  }
}
