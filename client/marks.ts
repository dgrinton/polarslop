/** What lies on the road: oil, and scorch marks from explosions and lasers. */
// @ts-types="@types/three"
import * as THREE from "three";
import { isOverRoad, ROAD, surfaceAt } from "../shared/track.ts";
import { LASER_RADIUS, SLICK_RADIUS } from "../shared/weapons.ts";
import type { Slick } from "../shared/world.ts";
import { createDraped, drape, groundHeight, groundInUse } from "./drape.ts";
import { onLeave } from "./leftovers.ts";
import { objectPerItem } from "./objects.ts";
import { NOISE, Pacer, smoke, spread } from "./particles.ts";
import { NOT_REFLECTED, onWharf, scene, THROUGH_FOG } from "./scene.ts";

/** For the shader: whether a place is on any of the road's rectangles. */
const ON_ROAD = ROAD.map(({ x1, z1, x2, z2 }) => {
  const corner = (pick: (a: number, b: number) => number) =>
    `vec2(${pick(x1, x2).toFixed(3)}, ${pick(z1, z2).toFixed(3)})`;
  return `(all(greaterThanEqual(vRoad, ${corner(Math.min)})) &&
    all(lessThanEqual(vRoad, ${corner(Math.max)})))`;
}).join(" || ");

/** Above the road. The other marks lie lower, and reflections higher. */
export const SLICK_HEIGHT = 0.035;
const slickGeometry = new THREE.RingGeometry(0, SLICK_RADIUS, 24, 4)
  .rotateX(-Math.PI / 2);
const slickMaterial = new THREE.MeshStandardMaterial({
  color: 0x14101c,
  roughness: 0.15,
  metalness: 0.4,
});
/**
 * Ragged edges and a rainbow sheen. They don't stick out over the edge of the
 * road. The sheen depends only on the place, so it carries on where they overlap.
 */
slickMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.onWharf = onWharf;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nvarying vec2 vRoad;\nvarying vec2 vOut;",
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vRoad = (modelMatrix * vec4(position, 1.0)).xz;
      vOut = position.xz / float(${SLICK_RADIUS});`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform bool onWharf;
      varying vec2 vRoad;
      varying vec2 vOut;
      ${NOISE}`,
    )
    .replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      if (onWharf && !(${ON_ROAD})) discard;
      float ragged = noise(normalize(vOut) * 2.2 + vRoad * 0.35);
      if (length(vOut) > 0.82 + 0.18 * ragged) discard;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float film = noise(vRoad * 0.55) * 1.6 + clouds(vRoad * 0.3) * 1.4;
      vec3 rainbow = 0.5 + 0.5 * cos(6.283 * (film + vec3(0.0, 0.33, 0.67)));
      float sheen = smoothstep(0.35, 0.8, noise(vRoad * 0.6 + 9.0));
      diffuseColor.rgb += rainbow * rainbow * sheen * 0.09;`,
    );
};

export function createSlick() {
  const slick = createDraped(slickGeometry, slickMaterial);
  slick.layers.set(NOT_REFLECTED);
  return slick;
}

export const updateSlicks = objectPerItem<Slick>(
  createSlick,
  (object, { x, z, ticks }) => {
    // Dries up over its last second.
    const size = Math.max(0.01, Math.min(1, ticks / 60));
    drape(object as THREE.Mesh, { x, z, size, height: SLICK_HEIGHT });
  },
);

/** Besides the places, which are in the world: numbers for the shader. */
type Extras = Record<string, number>;

/**
 * Marks that are all drawn at once. Each is a grid of points that follows the
 * ground, worked out only when it's new.
 */
class Patches<T extends object> {
  readonly mesh: THREE.Mesh;
  readonly #geometry = new THREE.BufferGeometry();
  readonly #row: number;
  readonly #size: number;
  #places: (T | null)[];
  #ground = "";

  /** So many of them, each of this many squares by that many. */
  constructor(
    count: number,
    private readonly across: number,
    private readonly along: number,
    private readonly height: number,
    extras: readonly string[],
    material: THREE.ShaderMaterial,
  ) {
    this.#row = across + 1;
    this.#size = this.#row * (along + 1);
    this.#places = Array.from({ length: count }, () => null);
    const faces: number[] = [];
    for (let n = 0; n < count; n++) {
      for (let j = 0; j < along; j++) {
        for (let i = 0; i < across; i++) {
          const a = n * this.#size + j * this.#row + i;
          const b = a + this.#row;
          faces.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const add = (name: string, size: number) =>
      this.#geometry.setAttribute(
        name,
        new THREE.BufferAttribute(
          new Float32Array(count * this.#size * size),
          size,
        ).setUsage(THREE.DynamicDrawUsage),
      );
    add("position", 3);
    // Where it is in the mark, and whether there's any road there.
    add("at", 2);
    for (const name of ["onRoad", ...extras]) add(name, 1);
    this.#geometry.setIndex(faces);
    this.mesh = new THREE.Mesh(this.#geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(NOT_REFLECTED);
    scene.add(this.mesh);
  }

  /**
   * Show these. The first function tells where part of one is, from -1 to 1
   * across it and from 0 to 1 along it, and the second what the shader gets.
   */
  show(
    marks: T[],
    place: (mark: T, across: number, along: number) => Place,
    extras: (mark: T) => Extras,
  ) {
    const ground = groundInUse();
    if (ground !== this.#ground) this.#places.fill(null);
    this.#ground = ground;
    this.mesh.visible = marks.length > 0;
    const shown = new Set(marks);
    this.#places = this.#places.map((m) => m && shown.has(m) ? m : null);
    const known = new Set(this.#places);
    for (const mark of marks) {
      if (known.has(mark)) continue;
      const free = this.#places.indexOf(null);
      if (free < 0) break;
      this.#places[free] = mark;
      this.#lay(free, (across, along) => place(mark, across, along));
    }
    this.#places.forEach((mark, n) => {
      const first = n * this.#size;
      if (!mark) {
        // Nothing of it is left to draw.
        this.#fill("position", first, 0);
        return;
      }
      for (const [name, value] of Object.entries(extras(mark))) {
        this.#fill(name, first, value);
      }
    });
  }

  #fill(name: string, first: number, value: number) {
    const a = this.#geometry.getAttribute(name) as THREE.BufferAttribute;
    const from = first * a.itemSize;
    if (a.array[from] === value && a.array[from + 1] === value) return;
    a.array.fill(value, from, from + this.#size * a.itemSize);
    a.needsUpdate = true;
  }

  #lay(n: number, place: (across: number, along: number) => Place) {
    const attribute = (name: string) =>
      this.#geometry.getAttribute(name) as THREE.BufferAttribute;
    const [position, at, onRoad] = ["position", "at", "onRoad"].map(attribute);
    for (let j = 0; j <= this.along; j++) {
      for (let i = 0; i <= this.across; i++) {
        const index = n * this.#size + j * this.#row + i;
        const [u, v] = [2 * i / this.across - 1, j / this.along];
        const { x, z, isClear } = place(u, v);
        position.setXYZ(index, x, groundHeight(x, z) + this.height, z);
        at.setXY(index, u, v);
        onRoad.setX(index, surfaceAt(x, z) && !isClear ? 1 : 0);
      }
    }
    for (const a of [position, at, onRoad]) a.needsUpdate = true;
  }
}

/** Scorch marks last this long, and the oldest go first if there are too many. */
const SCORCH_SECONDS = 45;
const MOST_SCORCHES = 30;
/** Besides those that stay: see leaveScorches. */
const MOST_LEFT = 20;
const SCORCH_RADIUS = 3.4;

interface Scorch {
  x: number;
  z: number;
  turn: number;
  age: number;
  /** Compared to the usual. */
  size: number;
}
let scorches: Scorch[] = [];
let left: Scorch[] = [];
const scorchPatches = new Patches<Scorch>(
  ...[MOST_SCORCHES + MOST_LEFT, 8, 8, 0.03, ["age"]] as const,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { onWharf },
    vertexShader: `
      attribute float age;
      attribute vec2 at;
      attribute float onRoad;
      varying float vAge;
      varying float vOnRoad;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${THROUGH_FOG}
      void main() {
        vAge = age;
        vOnRoad = onRoad;
        vAt = vec2(at.x, 2.0 * at.y - 1.0);
        vRoad = position.xz;
        vec4 seen = viewMatrix * vec4(position, 1.0);
        vClear = throughFog(-seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform bool onWharf;
      varying float vAge;
      varying float vOnRoad;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${NOISE}
      void main() {
        if (onWharf ? !(${ON_ROAD}) : vOnRoad < 0.5) discard;
        float away = length(vAt);
        // Streaks thrown outwards, round a burnt middle.
        float streaks = noise(normalize(vAt) * 7.0 + vRoad * 0.05);
        float burnt = 1.0 - smoothstep(0.1, 0.45 + 0.5 * streaks,
          away + 0.25 * (clouds(vRoad * 2.0) - 0.5));
        gl_FragColor = vec4(vec3(0.02, 0.022, 0.03),
          0.7 * burnt * (1.0 - vAge * vAge) * vClear);
        #include <colorspace_fragment>
      }`,
  }),
);
// Under the reflections, along with the trails.
scorchPatches.mesh.renderOrder = -2;

export function scorch(x: number, z: number) {
  if (!isOverRoad(x, z)) return;
  scorches.push({ x, z, turn: Math.random() * 2 * Math.PI, age: 0, size: 1 });
  scorches = scorches.slice(-MOST_SCORCHES);
}

/** Have these, and no others, stay for as long as they're wanted. */
export function leaveScorches(marks: Omit<Scorch, "age">[]) {
  left = marks.slice(0, MOST_LEFT).map((m) => ({ ...m, age: 0.2 }));
}

export function updateScorches(dt: number) {
  for (const s of scorches) s.age += dt / SCORCH_SECONDS;
  scorches = scorches.filter((s) => s.age < 1);
  const all = [...left, ...scorches];
  scorchPatches.show(all, ({ x, z, turn, size }, across, along) => {
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    const radius = SCORCH_RADIUS * size;
    const [u, v] = [across * radius, (2 * along - 1) * radius];
    return { x: x + u * cos + v * sin, z: z + v * cos - u * sin };
  }, ({ age }) => ({ age }));
}

/** Lasers burn a line into the road. */
const MOST_BURNS = 16;
/** Half as wide as it's drawn. The ragged edges are inside that. */
const BURN_WIDTH = LASER_RADIUS * 1.35;
/** Pieces along it, to follow the ground. */
const BURN_PIECES = 48;
/** It starts this far in front of the weapon. */
const BURN_FROM = 1.5;
/** The middle stays hot for about this long. */
const HOT_SECONDS = 3;
/** It smokes for this long, less and less: puffs per metre per second. */
const SMOKING_SECONDS = 9;
const SMOKE_RATE = 2;
const SOOT = new THREE.Color(0x34363a);
const STEAM = new THREE.Color(0xaab4ba);

/**
 * Road that's further above or below the laser than this is another stretch of
 * it, on a mountainside. It's this much, as roads aren't as straight as lasers.
 */
const BURN_REACH = 7;

interface Burn {
  x: number;
  y: number;
  z: number;
  /** The way it goes. */
  wayX: number;
  wayZ: number;
  /** How much the laser climbs per metre. */
  climb: number;
  length: number;
  /** In seconds. */
  age: number;
}
let burns: Burn[] = [];
const burnPatches = new Patches<Burn>(
  // Just below the round ones.
  ...[MOST_BURNS, 2, BURN_PIECES, 0.025, ["age", "reach"]] as const,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { onWharf, hot: { value: new THREE.Color(0x18f0a0) } },
    vertexShader: `
      attribute float age;
      attribute float reach;
      attribute vec2 at;
      attribute float onRoad;
      varying float vOnRoad;
      varying float vAge;
      varying float vLength;
      /** In metres along it, and from -1 to 1 across. */
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${THROUGH_FOG}
      void main() {
        vAge = age;
        vLength = reach;
        vOnRoad = onRoad;
        vAt = vec2(at.x, at.y * reach);
        vRoad = position.xz;
        vec4 seen = viewMatrix * vec4(position, 1.0);
        vClear = throughFog(-seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 hot;
      uniform bool onWharf;
      varying float vAge;
      varying float vLength;
      varying float vOnRoad;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${NOISE}
      void main() {
        if (onWharf ? !(${ON_ROAD}) : vOnRoad < 0.5) discard;
        float rough = clouds(vRoad * 1.6);
        float ends = smoothstep(0.0, 2.5, vAt.y) *
          smoothstep(0.0, 0.8, vLength - vAt.y);
        // Thinner where it starts and stops.
        float away = abs(vAt.x) / mix(0.3, 1.0, ends);
        float burnt = ends *
          (1.0 - smoothstep(0.3, 0.95, away + 0.9 * (rough - 0.5)));
        float old = vAge / float(${SCORCH_SECONDS});
        // The heat draws back into cracks along the middle.
        float heat = exp(-vAge / float(${HOT_SECONDS}) * 1.6);
        float cracks = 1.0 - smoothstep(0.0, 0.12 + 0.5 * heat,
          away + 1.3 * abs(noise(vRoad * 2.6) - 0.5));
        float glowing = ends * cracks * min(1.0, heat * 1.6);
        vec3 color = mix(vec3(0.02, 0.022, 0.03),
          mix(hot, vec3(1.0), 0.6 * heat), glowing);
        gl_FragColor = vec4(color,
          max(0.92 * burnt * (1.0 - old * old), glowing) * vClear);
        #include <colorspace_fragment>
      }`,
  }),
);
burnPatches.mesh.renderOrder = scorchPatches.mesh.renderOrder;

interface Place {
  x: number;
  z: number;
  /** Leaves no mark there, even if there's road. */
  isClear?: boolean;
}

/** A place this far along it, and to the side. */
function placeOn(
  { x, y, z, wayX, wayZ, climb }: Burn,
  along: number,
  aside: number,
): Place {
  const at = {
    x: x + wayX * along + wayZ * aside,
    z: z + wayZ * along - wayX * aside,
  };
  const off = y + climb * along - groundHeight(at.x, at.z);
  return { ...at, isClear: Math.abs(off) > BURN_REACH };
}

/** Burn a line into the road, below a laser. */
export function burnLine(from: THREE.Vector3Like, to: THREE.Vector3Like) {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const whole = Math.hypot(dx, dz);
  const length = whole - BURN_FROM;
  if (length <= 0) return;
  const [wayX, wayZ] = [dx / whole, dz / whole];
  const climb = (to.y - from.y) / whole;
  burns.push({
    x: from.x + wayX * BURN_FROM,
    y: from.y + climb * BURN_FROM,
    z: from.z + wayZ * BURN_FROM,
    wayX,
    wayZ,
    climb,
    length,
    age: 0,
  });
  burns = burns.slice(-MOST_BURNS);
}

// Those from leaveScorches stay, as they aren't from the game.
onLeave(() => scorches = []);
onLeave(() => burns = []);

const pacer = new Pacer();

function smoulder(burn: Burn, dt: number) {
  const { length, age } = burn;
  const left = 1 - age / SMOKING_SECONDS;
  if (left <= 0) return;
  const rate = SMOKE_RATE * length * left ** 2;
  for (let due = pacer.due(0, rate * dt); due > 0; due--) {
    const { x, z, isClear } = placeOn(
      burn,
      Math.random() * length,
      spread(LASER_RADIUS),
    );
    // It goes on over the water, where there's nothing to burn.
    if (isClear || !isOverRoad(x, z)) continue;
    smoke.add({
      ...{ x, z },
      y: groundHeight(x, z) + 0.15,
      vx: spread(0.8),
      vz: spread(0.8),
      size: 0.5 + Math.random() * 0.6,
      color: STEAM.clone().lerp(SOOT, left * Math.random()),
    });
  }
}

export function updateBurns(dt: number) {
  for (const b of burns) {
    b.age += dt;
    smoulder(b, dt);
  }
  burns = burns.filter((b) => b.age < SCORCH_SECONDS);
  burnPatches.show(
    burns,
    (burn, across, along) =>
      placeOn(burn, along * burn.length, across * BURN_WIDTH),
    ({ age, length }) => ({ age, reach: length }),
  );
}
