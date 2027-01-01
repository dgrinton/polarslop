/** What a car leaves behind for a moment when it blinks. */
// @ts-types="@types/three"
import * as THREE from "three";
import type { Effect } from "../shared/world.ts";
import { createWholeCar, PIVOT } from "./car_parts.ts";
import { play } from "./effects.ts";
import { NOT_REFLECTED } from "./scene.ts";

type Blink = Extract<Effect, { kind: "blink" }>;

/** How long its far end takes to get to the car, while its near end stays. */
const STRETCH_SECONDS = 0.3;
/** How long all of it then stays. */
const LINGER_SECONDS = 0.25;
/** How long its near end takes to catch up after that. */
const FOLLOW_SECONDS = 0.3;
const SECONDS = STRETCH_SECONDS + LINGER_SECONDS + FOLLOW_SECONDS;
/** A little bigger than the car, so as not to flicker where it's the same. */
const MARGIN = 1.04;
/** With less than this between its ends, there's nothing to stretch. */
const SHORTEST = 0.05;

/** How many cars it shows, from where it was to where it went. */
const CARS = 5;
/**
 * What they can look like, in any order. Each inverts some of the red, green
 * and blue of what's behind it: 1 for all of it, 0 for none. On the ice, which
 * is nearly white, that gives the colors named.
 */
const COLORS = [
  [0, 1, 1], // red
  [0, 0, 1], // yellow
  [1, 0, 1], // green
  [1, 0, 0], // cyan
  [1, 1, 0], // blue
  [0, 1, 0], // violet
];
/** How much of that is left on the sides that are turned away from the sky. */
const SHADE = 0.6;

const vertexShader = `
  varying vec3 vInverted;
  void main() {
    #ifdef USE_INSTANCING_COLOR
      vec3 up = normalize(mat3(instanceMatrix) * normal);
      vInverted = instanceColor * mix(${SHADE}, 1.0, up.y * 0.5 + 0.5);
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix *
      vec4(position, 1.0);
  }`;
/** Drawn first, so that only the nearest side of them inverts anything. */
const depthMaterial = new THREE.ShaderMaterial({
  vertexShader,
  fragmentShader: "void main() {}",
  colorWrite: false,
  transparent: true,
  side: THREE.DoubleSide,
});
const createMaterial = () =>
  new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: `
      varying vec3 vInverted;
      void main() {
        gl_FragColor = vec4(vInverted, 1.0);
      }`,
    // These colors, times what isn't there yet, and what is there of the rest.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneMinusDstColorFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.EqualDepth,
    side: THREE.DoubleSide,
  });
const carShape = createWholeCar().translate(0, -PIVOT, 0);
/** So small that it doesn't show. */
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

/** A different color for each car, as far as they go. */
function pickColors() {
  const left = [...COLORS];
  return Array.from({ length: CARS }, () => {
    if (left.length === 0) left.push(...COLORS);
    return left.splice(Math.floor(Math.random() * left.length), 1)[0];
  });
}

function createBlink(blink: Blink) {
  const { x, y, z, toX, toY, toZ, vx, vz, size } = blink;
  const material = createMaterial();
  const cars = new THREE.InstancedMesh(carShape, material, CARS);
  const depths = new THREE.InstancedMesh(carShape, depthMaterial, CARS);
  depths.instanceMatrix = cars.instanceMatrix;
  pickColors().forEach(([r, g, b], i) =>
    cars.setColorAt(i, new THREE.Color(r, g, b))
  );
  material.addEventListener("dispose", () => {
    cars.dispose();
    depths.dispose();
  });
  const root = new THREE.Group().add(depths, cars);
  // After smoke and the like, so that they invert those too.
  depths.renderOrder = 1;
  cars.renderOrder = 2;
  for (const mesh of [depths, cars]) {
    mesh.layers.set(NOT_REFLECTED);
    mesh.frustumCulled = false;
  }

  const start = new THREE.Vector3(x, y, z);
  // To where the car is by then, or it would be left behind at speed.
  const end = new THREE.Vector3(
    toX + vx * STRETCH_SECONDS,
    toY,
    toZ + vz * STRETCH_SECONDS,
  );
  const turn = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(blink.pitch, blink.heading, blink.roll, "YXZ"),
  );
  const scale = new THREE.Vector3().setScalar(size * MARGIN);
  const places = Array.from({ length: CARS }, (_, i) => {
    const at = start.clone().lerp(end, i / (CARS - 1));
    at.y += PIVOT * size;
    return new THREE.Matrix4().compose(at, turn, scale);
  });
  return {
    root,
    material,
    /** Each appears as the far end gets there, until the near end does. */
    update(seconds: number) {
      const reached = seconds / STRETCH_SECONDS;
      const gone = (seconds - STRETCH_SECONDS - LINGER_SECONDS) /
        FOLLOW_SECONDS;
      places.forEach((place, i) => {
        const along = i / (CARS - 1);
        const isThere = along <= reached && along >= gone;
        cars.setMatrixAt(i, isThere ? place : NOWHERE);
      });
      cars.instanceMatrix.needsUpdate = true;
    },
  };
}

/** For warm_up.ts. */
export const createBlinkSample = () =>
  createBlink({
    ...{ kind: "blink", id: 0, x: 0, y: 0, z: 0, toX: 0, toY: 0, toZ: 1 },
    ...{ vx: 0, vz: 0, heading: 0, pitch: 0, roll: 0, size: 1 },
  }).root;

export function showBlink(blink: Blink) {
  const { x, y, z, toX, toY, toZ } = blink;
  if (Math.hypot(toX - x, toY - y, toZ - z) < SHORTEST) return;
  const { root, material, update } = createBlink(blink);
  play(root, material, SECONDS, (t) => update(t * SECONDS));
}
