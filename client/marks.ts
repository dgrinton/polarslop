/** What lies on the road: oil, and scorch marks from explosions. */
// @ts-types="@types/three"
import * as THREE from "three";
import { isOverRoad, ROAD } from "../shared/track.ts";
import { SLICK_RADIUS } from "../shared/weapons.ts";
import type { Slick } from "../shared/world.ts";
import { objectPerItem } from "./objects.ts";
import { NOISE } from "./particles.ts";
import { NOT_REFLECTED, scene, THROUGH_FOG } from "./scene.ts";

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
      varying vec2 vRoad;
      varying vec2 vOut;
      ${NOISE}`,
    )
    .replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      if (!(${ON_ROAD})) discard;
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
    object.position.set(x, 0.03, z);
    // Dries up over its last second.
    object.scale.setScalar(Math.min(1, ticks / 60));
  },
);

/** Scorch marks last this long, and the oldest go first if there are too many. */
const SCORCH_SECONDS = 45;
const MOST_SCORCHES = 30;
const SCORCH_RADIUS = 3.4;

let scorches: { x: number; z: number; turn: number; age: number }[] = [];
const ages = new THREE.InstancedBufferAttribute(
  new Float32Array(MOST_SCORCHES),
  1,
);
const scorchMesh = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    .setAttribute("age", ages),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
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
      varying float vAge;
      varying vec2 vAt;
      varying vec2 vRoad;
      varying float vClear;
      ${NOISE}
      void main() {
        if (!(${ON_ROAD})) discard;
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
  MOST_SCORCHES,
);
scorchMesh.frustumCulled = false;
scorchMesh.count = 0;
// Under the reflections, along with the trails.
scorchMesh.renderOrder = -2;
scorchMesh.layers.set(NOT_REFLECTED);
scene.add(scorchMesh);

export function scorch(x: number, z: number) {
  if (!isOverRoad(x, z)) return;
  scorches.push({ x, z, turn: Math.random() * 2 * Math.PI, age: 0 });
  scorches = scorches.slice(-MOST_SCORCHES);
}

const mark = new THREE.Object3D();

export function updateScorches(dt: number) {
  for (const s of scorches) s.age += dt / SCORCH_SECONDS;
  scorches = scorches.filter((s) => s.age < 1);
  scorchMesh.count = scorches.length;
  scorches.forEach((s, i) => {
    mark.position.set(s.x, 0.025, s.z);
    mark.rotation.y = s.turn;
    mark.scale.setScalar(SCORCH_RADIUS);
    mark.updateMatrix();
    scorchMesh.setMatrixAt(i, mark.matrix);
    ages.setX(i, s.age);
  });
  scorchMesh.instanceMatrix.needsUpdate = ages.needsUpdate = true;
}
