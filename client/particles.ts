/** Puffs of smoke and fire, drawn cheaply in their hundreds. */
// @ts-types="@types/three"
import * as THREE from "three";
import { scene, THROUGH_FOG } from "./scene.ts";

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  /** On top of the cloud's own rise. 0 if left out. */
  vy?: number;
  vz: number;
  /** Relative to others in the same cloud. */
  size: number;
  color: THREE.Color;
}

interface Options {
  material: THREE.Material;
  /** Flat and always facing the camera, for materials from softMaterial(). */
  isSoft?: boolean;
  /** Further puffs are ignored. */
  most: number;
  seconds: number;
  /** Metres per second, upwards. */
  rise: number;
  /** How quickly puffs are pulled down. Not at all if left out. */
  gravity?: number;
  /** Puffs go from the first of these radii to the second. */
  sizes: [start: number, end: number];
}

/** How quickly puffs lose their sideways speed, per second. */
const SLOWING = 0.8;
const geometry = new THREE.IcosahedronGeometry(1, 1);

/** For shaders: smooth noise from 0 to 1, and the same with finer detail. */
export const NOISE = `
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(0.0, 1.0, fract(p));
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y);
  }
  float clouds(vec2 p) {
    return 0.55 * noise(p) + 0.3 * noise(p * 2.3) + 0.15 * noise(p * 5.1);
  }`;

/** Ragged puffs with soft edges, which fade out as they age. */
function softMaterial(opacity: number, isHot: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      /** How far through its time, and a random number that it keeps. */
      attribute vec2 life;
      varying vec2 vAt;
      varying vec2 vLife;
      varying vec3 vColor;
      varying float vClear;
      ${THROUGH_FOG}
      void main() {
        vAt = position.xy;
        vLife = life;
        vColor = instanceColor;
        float size = length(instanceMatrix[0].xyz) * 1.5;
        vec4 seen = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        vClear = throughFog(-seen.z);
        // Nearer than it is, or the road would cut through it.
        seen.xyz *= 1.0 - min(0.5, size * 0.8 / length(seen.xyz));
        seen.xy += position.xy * size;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying vec2 vAt;
      varying vec2 vLife;
      varying vec3 vColor;
      varying float vClear;
      ${NOISE}
      void main() {
        float away = length(vAt);
        if (away > 1.0) discard;
        float turn = vLife.y * 6.283 + (vLife.y - 0.5) * vLife.x * 2.0;
        vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vAt;
        float rough = clouds(at * 1.9 + vLife.y * 40.0 + vLife.x * 0.6);
        float thick = smoothstep(0.0, 0.55,
          1.0 - away - (1.0 - rough) * mix(0.45, 0.8, vLife.x));
        ${
      isHot
        ? `
        // White hot in the middle at first, then red and patchy.
        float heat = thick * (1.0 - vLife.x) * (0.6 + rough);
        vec3 color = mix(vColor * 0.75, vColor, smoothstep(0.1, 0.4, heat));
        color = mix(color, vec3(1.0, 0.93, 0.62), smoothstep(0.45, 1.0, heat));`
        : `
        // Lit from above.
        vec3 color = vColor * (0.72 + 0.34 * vAt.y + 0.5 * (rough - 0.4));`
    }
        float fade = smoothstep(0.0, 0.02, vLife.x) *
          (1.0 - smoothstep(0.45, 1.0, vLife.x));
        gl_FragColor =
          vec4(max(color, 0.0), thick * fade * vClear * float(${opacity}));
        #include <colorspace_fragment>
      }`,
  });
}
const matrix = new THREE.Matrix4();

class Cloud {
  #puffs: (Required<Puff> & { age: number; seed: number })[] = [];
  readonly #mesh: THREE.InstancedMesh;
  readonly #options: Options;
  /** Only for soft ones. */
  readonly #life: THREE.InstancedBufferAttribute | null = null;

  constructor(options: Options) {
    this.#options = options;
    this.#mesh = new THREE.InstancedMesh(
      options.isSoft ? new THREE.PlaneGeometry(2, 2) : geometry,
      options.material,
      options.most,
    );
    if (options.isSoft) {
      this.#life = new THREE.InstancedBufferAttribute(
        new Float32Array(options.most * 2),
        2,
      ).setUsage(THREE.DynamicDrawUsage);
      this.#mesh.geometry.setAttribute("life", this.#life);
      // The shader needs it from the start.
      this.#mesh.setColorAt(0, new THREE.Color());
    }
    this.#mesh.count = 0;
    // Its bounds would only be worked out once, but puffs come and go anywhere.
    this.#mesh.frustumCulled = false;
    scene.add(this.#mesh);
  }

  add(puff: Puff) {
    if (this.#puffs.length < this.#options.most) {
      this.#puffs.push({ vy: 0, ...puff, age: 0, seed: Math.random() });
    }
  }

  update(dt: number) {
    const { seconds, rise, gravity = 0, sizes: [start, end] } = this.#options;
    const keep = Math.exp(-SLOWING * dt);
    for (const p of this.#puffs) {
      p.age += dt;
      p.vx *= keep;
      p.vy -= gravity * dt;
      p.vz *= keep;
      p.x += p.vx * dt;
      p.y += (rise + p.vy) * dt;
      p.z += p.vz * dt;
    }
    this.#puffs = this.#puffs.filter((p) => p.age < seconds);

    const mesh = this.#mesh;
    mesh.count = this.#puffs.length;
    this.#puffs.forEach((p, i) => {
      const t = p.age / seconds;
      // Only soft ones can fade one by one, so the others shrink away.
      const size = p.size * (start + (end - start) * t) *
        (this.#life ? 1 : Math.min(1, (1 - t) * 3));
      this.#life?.setXY(i, t, p.seed);
      matrix.makeScale(size, size, size).setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, p.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (this.#life) this.#life.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

export const smoke = new Cloud({
  material: softMaterial(0.8, false),
  isSoft: true,
  most: 900,
  seconds: 1.5,
  rise: 2,
  sizes: [0.25, 1.15],
});

export const fire = new Cloud({
  material: softMaterial(0.95, true),
  isSoft: true,
  most: 900,
  seconds: 0.55,
  rise: 2,
  sizes: [0.45, 0.7],
});

export const JET_SECONDS = 0.4;
/** Fire shot out of a flamethrower. */
export const jet = new Cloud({
  material: softMaterial(0.9, true),
  isSoft: true,
  most: 700,
  seconds: JET_SECONDS,
  rise: 0.4,
  sizes: [0.22, 1.2],
});

/** Snow, thrown up by cars. */
export const powder = new Cloud({
  material: new THREE.MeshLambertMaterial({
    // Brighter than it would be in the shade.
    emissive: 0x8c97a3,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  }),
  most: 1500,
  seconds: 0.9,
  rise: 0,
  gravity: 9,
  sizes: [0.18, 0.7],
});

/** Water, thrown up by cars that fall in the sea. */
export const spray = new Cloud({
  material: new THREE.MeshLambertMaterial({
    emissive: 0x6f8590,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  }),
  most: 600,
  seconds: 1.7,
  rise: 0,
  gravity: 20,
  sizes: [0.3, 0.6],
});

export function updateParticles(dt: number) {
  spray.update(dt);
  powder.update(dt);
  smoke.update(dt);
  fire.update(dt);
  jet.update(dt);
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
