/** What a car leaves behind for a moment when it blinks. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/math/ConvexHull.js"
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { CENTRE_HEIGHT, HULL, spotOn } from "../shared/body.ts";
import type { Effect } from "../shared/world.ts";
import { flash, play } from "./effects.ts";
import { NOISE } from "./particles.ts";
import { NOT_REFLECTED } from "./scene.ts";
import { burst } from "./sparks.ts";

type Blink = Extract<Effect, { kind: "blink" }>;

const SECONDS = 0.4;
/** A little bigger than the car, to cover all of it. */
const MARGIN = 1.2;
/** With less than this between its ends, there's nothing to stretch. */
const SHORTEST = 0.05;

/** The colours of the thing on the roof that does it. */
const VIOLET = 0x9a3cff;
const CYAN = 0x50e8ff;
/** It's all there after this part of the time. Then its near end follows. */
const STRETCHED = 0.3;
const SPARKS = 26;

/** A streak of light. Its far end shoots off, and then its near end follows. */
const createMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      /** From one end to the other. */
      way: { value: new THREE.Vector3(0, 0, 1) },
      /** How much of that it has stretched, from 0 to 1. */
      part: { value: 0 },
      /** How much of it is gone again, from 0 to 1. */
      gone: { value: 0 },
      near: { value: new THREE.Color(VIOLET) },
      far: { value: new THREE.Color(CYAN) },
    },
    vertexShader: `
      attribute float isFar;
      uniform vec3 way;
      uniform float part;
      varying float vAlong;
      varying vec3 vAt;
      varying vec3 vSeen;
      void main() {
        vec3 at = position - way * isFar * (1.0 - part);
        vAlong = dot(at, way) / dot(way, way);
        vAt = at;
        vec4 seen = modelViewMatrix * vec4(at, 1.0);
        vSeen = seen.xyz;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 way;
      uniform vec3 near;
      uniform vec3 far;
      uniform float gone;
      varying float vAlong;
      varying vec3 vAt;
      varying vec3 vSeen;
      ${NOISE}
      void main() {
        // Lines that run along it, by how far aside and how high up they are.
        vec3 ahead = normalize(way);
        float aside = dot(vAt, normalize(vec3(ahead.z, 0.0, -ahead.x)));
        float lines = noise(vec2((aside + vAt.y) * 9.0,
          vAlong * 3.0 - gone * 5.0));
        // Faces that are seen edge on are fainter, for a softer outline.
        vec3 normal = normalize(cross(dFdx(vSeen), dFdy(vSeen)));
        float facing = abs(dot(normal, normalize(vSeen)));
        float left = smoothstep(gone * 1.3 - 0.3, gone * 1.3, vAlong);
        vec3 color = mix(near, far, smoothstep(0.2, 1.0, vAlong));
        color = mix(color, vec3(1.0), smoothstep(0.62, 0.95, lines) * 0.8);
        float strength = 0.35 + 0.65 * lines;
        gl_FragColor = vec4(color, left * (1.0 - gone * 0.5) * strength *
          smoothstep(0.0, 0.5, facing));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    // Only once for each pixel, or the back would show through the front.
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
  // After smoke and the like, or they would hide it.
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
  play(mesh, material, SECONDS, (t) => {
    const { part, gone } = material.uniforms;
    part.value = Math.min(1, t / STRETCHED);
    gone.value = Math.max(0, (t - STRETCHED) / (1 - STRETCHED));
  });
  const from = { x, y: y + CENTRE_HEIGHT, z };
  const to = { x: toX, y: toY + CENTRE_HEIGHT, z: toZ };
  flash(from, 5, VIOLET, 0.25);
  flash(to, 6, CYAN, 0.3);
  burst(from, SPARKS, 7, new THREE.Color(VIOLET));
  burst(to, SPARKS, 9, new THREE.Color(CYAN));
}
