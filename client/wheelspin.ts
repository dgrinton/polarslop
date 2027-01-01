/**
 * What spinning wheels throw up: rooster tails from loose ground, and smoke
 * from firm ground. Only for show. See also spin.ts
 * and trails.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { type MaterialName, MATERIALS } from "../shared/materials.ts";
import { surfaceAt } from "../shared/track.ts";
import { isAlive } from "../shared/world.ts";
import { Pacer, powder, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { spinOf } from "./spin.ts";

/** The colour of the bits that fly off loose ground, or of the smoke. */
const THROWN: Record<MaterialName, THREE.Color> = {
  ice: new THREE.Color(0xe3f1f8),
  snow: new THREE.Color(0xf3f8fb),
  asphalt: new THREE.Color(0xc9ced2),
  concrete: new THREE.Color(0xc9ced2),
  rock: new THREE.Color(0xc9ced2),
  grass: new THREE.Color(0x6b5a3c),
};

/** Puffs per second from each car. */
const TAIL_RATE = 260;
const SMOKE_RATE = 55;
/** Rooster tails go this fast at most: backwards, and up. */
const TAIL_BACK = 8;
const TAIL_UP = 8.5;
/** The part of the car's speed that they keep. */
const TAIL_KEEPS = 0.45;
const SMOKE_KEEPS = 0.1;

/** Where the back wheels touch the ground. */
const WHEELS = [-0.85, 0.85].map((x) => ({ x, y: 0.1, z: -1.35 }));

const pacer = new Pacer();

export function emitWheelspin(game: Prediction, alpha: number, dt: number) {
  for (const racer of game.racers) {
    const { id, car } = racer;
    const spin = isAlive(racer) ? spinOf(racer) : 0;
    const material = surfaceAt(car.x, car.z)?.material;
    if (spin === 0 || !material) {
      pacer.forget(id);
      continue;
    }
    const pose = game.pose(id, alpha);
    const { loose } = MATERIALS[material];
    const back = { x: -Math.sin(pose.heading), z: -Math.cos(pose.heading) };
    const rate = spin * (loose ? TAIL_RATE : SMOKE_RATE);
    for (let due = pacer.due(id, rate * dt); due > 0; due--) {
      const wheel = WHEELS[Math.floor(Math.random() * WHEELS.length)];
      const { x, y, z } = spotOn(pose, wheel);
      // All along the arc, but mostly near the top of it.
      const force = loose ? spin * (0.45 + 0.55 * Math.sqrt(Math.random())) : 0;
      const away = loose ? TAIL_BACK * force : 1.5;
      const keeps = loose ? TAIL_KEEPS : SMOKE_KEEPS;
      const loss = loose ? 1.3 : 2;
      (loose ? powder : smoke).add({
        x: x + spread(0.2),
        y,
        z: z + spread(0.2),
        vx: car.vx * keeps + back.x * away + spread(loss),
        vy: TAIL_UP * force,
        vz: car.vz * keeps + back.z * away + spread(loss),
        size: loose
          ? 0.25 + 0.5 * Math.random() ** 2
          : 0.5 + Math.random() * 0.5,
        color: THROWN[material],
      });
    }
  }
}
