/** Puffs of smoke and fire, drawn cheaply in their hundreds. */
// @ts-types="@types/three"
import * as THREE from "three";
import { onLeave } from "./leftovers.ts";
import { dimmed, shade } from "./night.ts";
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

/** How much of the noise is in the picture below, before it repeats. */
const CLOUDS_PERIOD = 8;

/**
 * The same kind of noise as clouds() above, but worked out once. Puffs overlap
 * a lot, so doing it for each of their pixels slows everything down.
 */
function cloudsPicture() {
  const size = 256;
  const detail = [{ scale: 1, share: 0.55 }, { scale: 2, share: 0.3 }, {
    scale: 5,
    share: 0.15,
  }].map(({ scale, share }) => {
    const cells = CLOUDS_PERIOD * scale;
    const values = Float32Array.from({ length: cells ** 2 }, Math.random);
    return { cells, share, values };
  });
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const at = (x: number, y: number) =>
    detail.reduce((sum, { cells, share, values }) => {
      const across = x / size * cells;
      const down = y / size * cells;
      const i = Math.floor(across);
      const j = Math.floor(down);
      // The far edges carry on from the near ones.
      const value = (di: number, dj: number) =>
        values[(i + di) % cells + (j + dj) % cells * cells];
      const u = smooth(across - i);
      const top = value(0, 0) + (value(1, 0) - value(0, 0)) * u;
      const bottom = value(0, 1) + (value(1, 1) - value(0, 1)) * u;
      return sum + share * (top + (bottom - top) * smooth(down - j));
    }, 0);
  const picture = new THREE.DataTexture(
    Uint8Array.from(
      { length: size ** 2 },
      (_, i) => at(i % size, Math.floor(i / size)) * 255,
    ),
    size,
    size,
    THREE.RedFormat,
  );
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.magFilter = THREE.LinearFilter;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.generateMipmaps = true;
  picture.needsUpdate = true;
  return picture;
}
const cloudy = { value: cloudsPicture() };

/** Ragged puffs with soft edges, which fade out as they age. */
function softMaterial(opacity: number, isHot: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { cloudy, shade },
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
      uniform sampler2D cloudy;
      uniform float shade;
      void main() {
        float away = length(vAt);
        if (away > 1.0) discard;
        float turn = vLife.y * 6.283 + (vLife.y - 0.5) * vLife.x * 2.0;
        vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * vAt;
        vec2 spot = at * 1.9 + vLife.y * 40.0 + vLife.x * 0.6;
        float rough = texture2D(cloudy, spot / float(${CLOUDS_PERIOD})).r;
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
        vec3 color = shade * vColor * (0.72 + 0.34 * vAt.y + 0.5 * (rough - 0.4));`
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
    }
    // The shader needs it from the start.
    this.#mesh.setColorAt(0, new THREE.Color());
    this.#mesh.count = 0;
    // Its bounds would only be worked out once, but puffs come and go anywhere.
    this.#mesh.frustumCulled = false;
    scene.add(this.#mesh);
    onLeave(() => this.#puffs = []);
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

/** Smoke that rises high above wrecks. */
export const plume = new Cloud({
  material: softMaterial(0.6, false),
  isSoft: true,
  most: 300,
  seconds: 5,
  rise: 1.9,
  sizes: [0.5, 2.6],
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

/** Air blown by the rotors of quadcopters. */
export const gust = new Cloud({
  material: softMaterial(0.3, false),
  isSoft: true,
  most: 700,
  seconds: 0.28,
  rise: 0,
  sizes: [0.16, 0.75],
});

/** What snow and water glow by, compared to by day. */
const AT_NIGHT = 0.12;
/** Snow, thrown up by cars. */
export const powder = new Cloud({
  material: dimmed(
    new THREE.MeshLambertMaterial({
      // Brighter than it would be in the shade.
      emissive: 0x8c97a3,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    "emissive",
    AT_NIGHT,
  ),
  most: 3000,
  seconds: 0.9,
  rise: 0,
  gravity: 9,
  sizes: [0.18, 0.7],
});

/** Water, thrown up by cars that fall in the sea. */
export const spray = new Cloud({
  material: dimmed(
    new THREE.MeshLambertMaterial({
      emissive: 0x6f8590,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    }),
    "emissive",
    AT_NIGHT,
  ),
  most: 600,
  seconds: 1.7,
  rise: 0,
  gravity: 20,
  sizes: [0.3, 0.6],
});

/** Specks of light, which a laser leaves behind. */
export const motes = new Cloud({
  material: new THREE.MeshBasicMaterial(),
  most: 900,
  seconds: 1.5,
  rise: 0.5,
  sizes: [0.09, 0.03],
});

export function updateParticles(dt: number) {
  motes.update(dt);
  spray.update(dt);
  powder.update(dt);
  smoke.update(dt);
  fire.update(dt);
  jet.update(dt);
  gust.update(dt);
  plume.update(dt);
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
