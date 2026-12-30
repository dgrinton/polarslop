/** Smoke from damaged cars: the closer to wrecked, the thicker and darker. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_HEALTH } from "../shared/world.ts";
import { spotOn } from "../shared/body.ts";
import { EXHAUSTS } from "./car_model.ts";
import { Pacer, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";

/** Puffs per second from a car that's all but wrecked... */
const MAX_RATE = 32;
/** ...and from one that is. */
const WRECK_RATE = 9;
/** Smoke starts with this much of the car's speed, so trails don't thin out. */
const DRAGGED_ALONG = 0.8;
/** Most of it comes out of the exhausts, and this part from under the front. */
const FROM_FRONT = 0.2;
const FRONT = { y: 0.3, z: 1.4 };
const FRONT_WIDTH = 1.2;
/** Cars further down than this have gone into the sea. */
const DROWNED = -8;

const LIGHT = new THREE.Color(0xb4b8bc);
const DARK = new THREE.Color(0x25262a);

const pacer = new Pacer();

export function emitDamageSmoke(game: Prediction, alpha: number, dt: number) {
  for (const { id, health, car } of game.racers) {
    const pose = game.pose(id, alpha);
    const damage = 1 - Math.max(0, health) / MAX_HEALTH;
    if (damage === 0 || pose.y < DROWNED) {
      pacer.forget(id);
      continue;
    }
    const rate = health > 0 ? damage * MAX_RATE : WRECK_RATE;
    for (let due = pacer.due(id, rate * dt); due > 0; due--) {
      const spot = Math.random() < FROM_FRONT
        ? { x: spread(FRONT_WIDTH), ...FRONT }
        : EXHAUSTS[Math.floor(Math.random() * EXHAUSTS.length)];
      const { x, y, z } = spotOn(pose, spot);
      smoke.add({
        x: x + spread(0.2),
        y,
        z: z + spread(0.2),
        vx: car.vx * DRAGGED_ALONG + spread(1.2),
        vz: car.vz * DRAGGED_ALONG + spread(1.2),
        size: 0.75 + Math.random() * 0.5,
        color: LIGHT.clone().lerp(DARK, damage),
      });
    }
  }
}
