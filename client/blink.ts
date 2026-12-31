/** What a car leaves behind for a moment when it blinks. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/math/ConvexHull.js"
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { CENTRE_HEIGHT, HULL, spotOn } from "../shared/body.ts";
import type { Effect } from "../shared/world.ts";
import { play } from "./effects.ts";
import { NOT_REFLECTED } from "./scene.ts";

type Blink = Extract<Effect, { kind: "blink" }>;

const SECONDS = 0.3;
/** A little bigger than the car, to cover all of it. */
const MARGIN = 1.2;
/** With less than this between its ends, there's nothing to stretch. */
const SHORTEST = 0.05;

/** Inverts whatever is behind it. Its near end stays, and its far end moves. */
const createMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      /** From one end to the other. */
      way: { value: new THREE.Vector3() },
      /** How much of that it has stretched, from 0 to 1. */
      part: { value: 0 },
    },
    vertexShader: `
      attribute float isFar;
      uniform vec3 way;
      uniform float part;
      void main() {
        vec3 at = position - way * isFar * (1.0 - part);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
      }`,
    fragmentShader: `
      void main() {
        gl_FragColor = vec4(1.0);
      }`,
    // White, times what isn't there yet, and nothing of what is.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneMinusDstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    transparent: true,
    depthWrite: false,
    // Only once for each pixel, or the back would undo the front.
    side: THREE.FrontSide,
  });

/** Around a car at both ends, relative to where it started. */
function createHull(blink: Blink, way: THREE.Vector3) {
  const { heading, pitch, roll } = blink;
  const car = { x: 0, y: 0, z: 0, heading, pitch, roll };
  const near = HULL.map(([x, y, z]) => {
    const spot = { x, y: y + CENTRE_HEIGHT, z };
    const { size } = blink;
    // Bigger around its middle, which is higher up in a bigger car.
    const at = spotOn({ ...car, size: size * MARGIN }, spot);
    at.y -= CENTRE_HEIGHT * size * (MARGIN - 1);
    return new THREE.Vector3(at.x, at.y, at.z);
  });
  const far = new Set(near.map((p) => p.clone().add(way)));
  const positions: number[] = [];
  const isFar: number[] = [];
  for (const face of new ConvexHull().setFromPoints([...near, ...far]).faces) {
    let edge = face.edge;
    do {
      const { point } = edge.head();
      positions.push(point.x, point.y, point.z);
      isFar.push(far.has(point) ? 1 : 0);
      edge = edge.next;
    } while (edge !== face.edge);
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("isFar", new THREE.Float32BufferAttribute(isFar, 1));
}

function createBlink(blink: Blink) {
  const { x, y, z, toX, toY, toZ, vx, vz } = blink;
  const material = createMaterial();
  // On to where the car will be by then, or it would be left behind at speed.
  const way = material.uniforms.way.value.set(
    toX + vx * SECONDS - x,
    toY - y,
    toZ + vz * SECONDS - z,
  );
  const geometry = createHull(blink, way);
  material.addEventListener("dispose", () => geometry.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.layers.set(NOT_REFLECTED);
  // After smoke and the like, so that it inverts those too.
  mesh.renderOrder = 1;
  return { mesh, material };
}

/** For warm_up.ts. */
export const createBlinkSample = () =>
  createBlink({
    ...{ kind: "blink", id: 0, x: 0, y: 0, z: 0, toX: 0, toY: 0, toZ: 1 },
    ...{ vx: 0, vz: 0, heading: 0, pitch: 0, roll: 0, size: 1 },
  }).mesh;

export function showBlink(blink: Blink) {
  const { x, y, z, toX, toY, toZ } = blink;
  if (Math.hypot(toX - x, toY - y, toZ - z) < SHORTEST) return;
  const { mesh, material } = createBlink(blink);
  play(mesh, material, SECONDS, (t) => material.uniforms.part.value = t);
}
