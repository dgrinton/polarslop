/** Smoke from damaged cars: the closer to wrecked, the thicker and darker. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_HEALTH } from "../shared/world.ts";
import type { Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";

/** Puffs per second from a car that's all but wrecked... */
const MAX_RATE = 32;
/** ...and from one that is. */
const WRECK_RATE = 9;
const SECONDS = 1.3;
const RISE = 2.2; // metres per second
/** Smoke starts with this much of the car's speed, so trails don't thin out. */
const DRAGGED_ALONG = 0.8;
/** Then slows down at this rate per second. */
const SLOWING = 0.8;
/** Puffs grow from the first of these radii to the second. */
const START_SIZE = 0.25;
const END_SIZE = 0.95;
/** Where on the car it comes from: the bonnet. */
const FORWARDS = 1.1;
const UP = 0.9;
/** Cars further down than this have gone into the sea. */
const DROWNED = -8;

const LIGHT = new THREE.Color(0xb4b8bc);
const DARK = new THREE.Color(0x25262a);

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  age: number;
  size: number;
  color: THREE.Color;
}
let puffs: Puff[] = [];
/** Parts of a puff each car still owes, by id. */
const owed = new Map<number, number>();

/** Enough for every car to be nearly wrecked at once. */
const MOST = Math.ceil(8 * MAX_RATE * SECONDS);
const cloud = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(1, 1),
  new THREE.MeshLambertMaterial({
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  }),
  MOST,
);
cloud.count = 0;
// Its bounds would only be worked out once, but puffs come and go anywhere.
cloud.frustumCulled = false;
scene.add(cloud);

const spread = (size: number) => (Math.random() - 0.5) * size;

function emit(game: Prediction, alpha: number, dt: number) {
  for (const { id, health, car } of game.racers) {
    const { x, y, z, heading } = game.pose(id, alpha);
    const damage = 1 - Math.max(0, health) / MAX_HEALTH;
    if (damage === 0 || y < DROWNED) {
      owed.delete(id);
      continue;
    }
    const rate = health > 0 ? damage * MAX_RATE : WRECK_RATE;
    let due = (owed.get(id) ?? 0) + rate * dt;
    for (; due >= 1 && puffs.length < MOST; due--) {
      puffs.push({
        x: x + Math.sin(heading) * FORWARDS + spread(0.7),
        y: y + UP,
        z: z + Math.cos(heading) * FORWARDS + spread(0.7),
        vx: car.vx * DRAGGED_ALONG + spread(1.2),
        vz: car.vz * DRAGGED_ALONG + spread(1.2),
        age: 0,
        size: 0.75 + Math.random() * 0.5,
        color: LIGHT.clone().lerp(DARK, damage),
      });
    }
    owed.set(id, due % 1);
  }
}

const matrix = new THREE.Matrix4();

export function updateSmoke(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  const keep = Math.exp(-SLOWING * dt);
  for (const p of puffs) {
    p.age += dt;
    p.vx *= keep;
    p.vz *= keep;
    p.x += p.vx * dt;
    p.y += RISE * dt;
    p.z += p.vz * dt;
  }
  puffs = puffs.filter((p) => p.age < SECONDS);
  if (game) emit(game, alpha, dt);

  cloud.count = puffs.length;
  puffs.forEach((p, i) => {
    const t = p.age / SECONDS;
    // Shrink away at the end, as they can't fade one by one.
    const size = p.size * (START_SIZE + (END_SIZE - START_SIZE) * t) *
      Math.min(1, (1 - t) * 3);
    matrix.makeScale(size, size, size).setPosition(p.x, p.y, p.z);
    cloud.setMatrixAt(i, matrix);
    cloud.setColorAt(i, p.color);
  });
  cloud.instanceMatrix.needsUpdate = true;
  if (cloud.instanceColor) cloud.instanceColor.needsUpdate = true;
}
