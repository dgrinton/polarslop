/** Puffs of smoke and fire, drawn cheaply in their hundreds. */
// @ts-types="@types/three"
import * as THREE from "three";
import { scene } from "./scene.ts";

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Relative to others in the same cloud. */
  size: number;
  color: THREE.Color;
}

interface Options {
  material: THREE.Material;
  /** Further puffs are ignored. */
  most: number;
  seconds: number;
  /** Metres per second, upwards. */
  rise: number;
  /** Puffs go from the first of these radii to the second. */
  sizes: [start: number, end: number];
}

/** How quickly puffs lose their sideways speed, per second. */
const SLOWING = 0.8;
const geometry = new THREE.IcosahedronGeometry(1, 1);
const matrix = new THREE.Matrix4();

class Cloud {
  #puffs: (Puff & { age: number })[] = [];
  readonly #mesh: THREE.InstancedMesh;
  readonly #options: Options;

  constructor(options: Options) {
    this.#options = options;
    this.#mesh = new THREE.InstancedMesh(
      geometry,
      options.material,
      options.most,
    );
    this.#mesh.count = 0;
    // Its bounds would only be worked out once, but puffs come and go anywhere.
    this.#mesh.frustumCulled = false;
    scene.add(this.#mesh);
  }

  add(puff: Puff) {
    if (this.#puffs.length < this.#options.most) {
      this.#puffs.push({ ...puff, age: 0 });
    }
  }

  update(dt: number) {
    const { seconds, rise, sizes: [start, end] } = this.#options;
    const keep = Math.exp(-SLOWING * dt);
    for (const p of this.#puffs) {
      p.age += dt;
      p.vx *= keep;
      p.vz *= keep;
      p.x += p.vx * dt;
      p.y += rise * dt;
      p.z += p.vz * dt;
    }
    this.#puffs = this.#puffs.filter((p) => p.age < seconds);

    const mesh = this.#mesh;
    mesh.count = this.#puffs.length;
    this.#puffs.forEach((p, i) => {
      const t = p.age / seconds;
      // Shrink away at the end, as they can't fade one by one.
      const size = p.size * (start + (end - start) * t) *
        Math.min(1, (1 - t) * 3);
      matrix.makeScale(size, size, size).setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, p.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

export const smoke = new Cloud({
  material: new THREE.MeshLambertMaterial({
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  }),
  most: 600,
  seconds: 1.3,
  rise: 2.2,
  sizes: [0.25, 0.95],
});

export const fire = new Cloud({
  // Unlit, so that it glows.
  material: new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  }),
  most: 600,
  seconds: 0.5,
  rise: 2,
  sizes: [0.5, 0.15],
});

export function updateParticles(dt: number) {
  smoke.update(dt);
  fire.update(dt);
}

/** A random amount either side of zero. */
export const spread = (width: number) => (Math.random() - 0.5) * width;

/** Turns a rate into whole things to do each frame, for each of many ids. */
export class Pacer {
  /** Parts of a thing still owed. */
  readonly #owed = new Map<number, number>();

  due(id: number, amount: number) {
    const total = (this.#owed.get(id) ?? 0) + amount;
    const whole = Math.floor(total);
    this.#owed.set(id, total - whole);
    return whole;
  }

  forget(id: number) {
    this.#owed.delete(id);
  }
}
