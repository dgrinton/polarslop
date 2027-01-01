/** What lies on the road: oil, and scorch marks from explosions and lasers. */
// @ts-types="@types/three"
import * as THREE from "three";
import { heightNear, isOverRoad, ROAD } from "../shared/track.ts";
import { LASER_RADIUS, SLICK_RADIUS } from "../shared/weapons.ts";
import type { Slick } from "../shared/world.ts";
import { objectPerItem } from "./objects.ts";
import { NOISE, Pacer, smoke, spread } from "./particles.ts";
import { lieOn, NOT_REFLECTED, onWharf, scene, THROUGH_FOG } from "./scene.ts";

/** For the shader: whether a place is on any of the road's rectangles. */
const ON_ROAD = ROAD.map(({ x1, z1, x2, z2 }) => {
  const corner = (pick: (a: number, b: number) => number) =>
    `vec2(${pick(x1, x2).toFixed(3)}, ${pick(z1, z2).toFixed(3)})`;
  return `(all(greaterThanEqual(vRoad, ${corner(Math.min)})) &&
    all(lessThanEqual(vRoad, ${corner(Math.max)})))`;
}).join(" || ");

const slickGeometry = new THREE.CircleGeometry(SLICK_RADIUS, 24)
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
  const slick = new THREE.Mesh(slickGeometry, slickMaterial);
  slick.layers.set(NOT_REFLECTED);
  return slick;
}

export const updateSlicks = objectPerItem<Slick>(
  createSlick,
  (object, { x, z, ticks }) => {
    lieOn(object, x, z, 0.03);
    // Dries up over its last second.
    object.scale.setScalar(Math.min(1, ticks / 60));
  },
);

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
const ages = new THREE.InstancedBufferAttribute(
  new Float32Array(MOST_SCORCHES + MOST_LEFT),
  1,
);
const scorchMesh = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    .setAttribute("age", ages),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { onWharf },
    vertexShader: `
      attribute float age;
      varying float vAge;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${THROUGH_FOG}
      void main() {
        vAge = age;
        vAt = position.xz;
        vec4 world = instanceMatrix * vec4(position, 1.0);
        vRoad = world.xz;
        vec4 seen = viewMatrix * world;
        vClear = throughFog(-seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform bool onWharf;
      varying float vAge;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${NOISE}
      void main() {
        if (onWharf && !(${ON_ROAD})) discard;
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
  MOST_SCORCHES + MOST_LEFT,
);
scorchMesh.frustumCulled = false;
scorchMesh.count = 0;
// Under the reflections, along with the trails.
scorchMesh.renderOrder = -2;
scorchMesh.layers.set(NOT_REFLECTED);
scene.add(scorchMesh);

export function scorch(x: number, z: number) {
  if (!isOverRoad(x, z)) return;
  scorches.push({ x, z, turn: Math.random() * 2 * Math.PI, age: 0, size: 1 });
  scorches = scorches.slice(-MOST_SCORCHES);
}

/** Have these, and no others, stay for as long as they're wanted. */
export function leaveScorches(marks: Omit<Scorch, "age">[]) {
  left = marks.slice(0, MOST_LEFT).map((m) => ({ ...m, age: 0.2 }));
}

const mark = new THREE.Object3D();

export function updateScorches(dt: number) {
  for (const s of scorches) s.age += dt / SCORCH_SECONDS;
  scorches = scorches.filter((s) => s.age < 1);
  const all = [...left, ...scorches];
  scorchMesh.count = all.length;
  all.forEach((s, i) => {
    lieOn(mark, s.x, s.z, 0.025, s.turn);
    mark.scale.setScalar(SCORCH_RADIUS * s.size);
    mark.updateMatrix();
    scorchMesh.setMatrixAt(i, mark.matrix);
    ages.setX(i, s.age);
  });
  scorchMesh.instanceMatrix.needsUpdate = ages.needsUpdate = true;
}

/** Lasers burn a line into the road. */
const MOST_BURNS = 16;
/** Half as wide as it's drawn. The ragged edges are inside that. */
const BURN_WIDTH = LASER_RADIUS * 1.35;
/** It starts this far in front of the weapon. */
const BURN_FROM = 1.5;
/** The middle stays hot for about this long. */
const HOT_SECONDS = 3;
/** It smokes for this long, less and less: puffs per metre per second. */
const SMOKING_SECONDS = 9;
const SMOKE_RATE = 2;
const SOOT = new THREE.Color(0x34363a);
const STEAM = new THREE.Color(0xaab4ba);

interface Burn {
  x: number;
  z: number;
  /** The way it goes. */
  wayX: number;
  wayZ: number;
  length: number;
  /** In seconds. */
  age: number;
}
let burns: Burn[] = [];
/** Age and length of each. */
const burnTimes = new THREE.InstancedBufferAttribute(
  new Float32Array(MOST_BURNS * 2),
  2,
);
const burnMesh = new THREE.InstancedMesh(
  // From 0 to 1 along z, and -1 to 1 across.
  new THREE.PlaneGeometry(2, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5)
    .setAttribute("burn", burnTimes),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { onWharf, hot: { value: new THREE.Color(0x18f0a0) } },
    vertexShader: `
      attribute vec2 burn;
      varying float vAge;
      varying float vLength;
      /** In metres along it, and from -1 to 1 across. */
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${THROUGH_FOG}
      void main() {
        vAge = burn.x;
        vLength = burn.y;
        vAt = vec2(position.x, position.z * burn.y);
        vec4 world = instanceMatrix * vec4(position, 1.0);
        vRoad = world.xz;
        vec4 seen = viewMatrix * world;
        vClear = throughFog(-seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 hot;
      uniform bool onWharf;
      varying float vAge;
      varying float vLength;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${NOISE}
      void main() {
        if (onWharf && !(${ON_ROAD})) discard;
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
  MOST_BURNS,
);
burnMesh.frustumCulled = false;
burnMesh.count = 0;
burnMesh.renderOrder = scorchMesh.renderOrder;
burnMesh.layers.set(NOT_REFLECTED);
scene.add(burnMesh);

interface Place {
  x: number;
  z: number;
}

/** Burn a line into the road, below a laser. */
export function burnLine(from: Place, to: Place) {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const whole = Math.hypot(dx, dz);
  const length = whole - BURN_FROM;
  if (length <= 0) return;
  const [wayX, wayZ] = [dx / whole, dz / whole];
  burns.push({
    x: from.x + wayX * BURN_FROM,
    z: from.z + wayZ * BURN_FROM,
    wayX,
    wayZ,
    length,
    age: 0,
  });
  burns = burns.slice(-MOST_BURNS);
}

const pacer = new Pacer();

function smoulder({ x, z, wayX, wayZ, length, age }: Burn, dt: number) {
  const left = 1 - age / SMOKING_SECONDS;
  if (left <= 0) return;
  const rate = SMOKE_RATE * length * left ** 2;
  for (let due = pacer.due(0, rate * dt); due > 0; due--) {
    const along = Math.random() * length;
    const at = {
      x: x + wayX * along + spread(LASER_RADIUS),
      z: z + wayZ * along + spread(LASER_RADIUS),
    };
    // It goes on over the water, where there's nothing to burn.
    if (!isOverRoad(at.x, at.z)) continue;
    smoke.add({
      ...at,
      y: heightNear(at.x, at.z) + 0.15,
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
  burnMesh.count = burns.length;
  burns.forEach(({ x, z, wayX, wayZ, length, age }, i) => {
    // Just below the round ones.
    lieOn(mark, x, z, 0.024, Math.atan2(wayX, wayZ));
    mark.scale.set(BURN_WIDTH, 1, length);
    mark.updateMatrix();
    burnMesh.setMatrixAt(i, mark.matrix);
    burnTimes.setXY(i, age, length);
  });
  burnMesh.instanceMatrix.needsUpdate = burnTimes.needsUpdate = true;
}
