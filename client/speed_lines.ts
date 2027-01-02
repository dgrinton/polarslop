/**
 * Streaks that fly past when you're going fast. They hang still in the air
 * around the camera, drawn out along the way it's moving.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { hasFallen, TOP_SPEED } from "../shared/sim.ts";
import { isAlive } from "../shared/world.ts";
import { driverOf } from "./hud.ts";
import { shade } from "./night.ts";
import type { Prediction } from "./prediction.ts";
import { camera, NOT_REFLECTED, scene } from "./scene.ts";

/** Parts of the top speed where they start (about 150 km/h) and are strongest. */
const FROM = 0.7;
const FULL = 1;
/** How strong they are as soon as they start. */
const LEAST = 0.3;
const OPACITY = 0.85;
/** How quickly they come and go. */
const FADE_SPEED = 6;

const LINES = 1400;
/** They are in a box in front of the camera, which wraps around. */
const BOX = new THREE.Vector3(44, 26, 44);
/** From the camera to the middle of the box. */
const AHEAD = 9;
/** In metres. */
const LENGTH = 5;
const WIDTH = 0.14;
/** In half screens from the middle: lines are only seen outside of this. */
const CLEAR = 0.5;

/** How quickly their direction follows the camera's. */
const TURN_SPEED = 10;
/** Slower than this, in metres per second, the camera has no clear direction. */
const MIN_CAMERA_SPEED = 15;
/** Any faster, and it has cut to another place. */
const MAX_CAMERA_SPEED = 3 * TOP_SPEED;

/** People can ask their system for less movement on the screen. */
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

const material = new THREE.ShaderMaterial({
  uniforms: {
    box: { value: BOX },
    middle: { value: new THREE.Vector3() },
    /** Which way the camera is moving. */
    way: { value: new THREE.Vector3(0, 0, 1) },
    strength: { value: 0 },
    shade,
  },
  vertexShader: `
    attribute vec3 place;
    attribute float kind;
    uniform vec3 box;
    uniform vec3 middle;
    uniform vec3 way;
    uniform float strength;
    varying vec2 along;
    varying vec2 at;
    varying float opacity;
    void main() {
      vec3 centre = middle + mod(place * box - middle, box) - box / 2.0;
      vec3 seen = (viewMatrix * vec4(centre, 1.0)).xyz;
      vec3 reach = mat3(viewMatrix) * way * float(${LENGTH}) / 2.0;
      float depth = -seen.z;
      // Come and go gently, and stay above the road.
      opacity = step(kind, strength) * step(0.3, centre.y) *
        smoothstep(2.0, 4.0, depth) * smoothstep(18.0, 12.0, depth);
      // Cut off whatever is behind the camera.
      vec3 a = seen - reach;
      vec3 b = seen + reach;
      const float NEAR = -0.5;
      if (a.z > NEAR && b.z < NEAR) a = mix(a, b, (a.z - NEAR) / (a.z - b.z));
      if (b.z > NEAR && a.z < NEAR) b = mix(b, a, (b.z - NEAR) / (b.z - a.z));
      vec2 zoom = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
      float aspect = zoom.y / zoom.x;
      vec2 from = a.xy * zoom.y / -a.z;
      vec2 to = b.xy * zoom.y / -b.z;
      vec2 line = to - from;
      vec2 beside = vec2(-line.y, line.x) / max(length(line), 0.0001);
      float wide = clamp(float(${WIDTH}) * zoom.y / max(depth, 0.5), 0.006, 0.035);
      along = position.xy;
      at = mix(from, to, along.y) + beside * along.x * wide / 2.0;
      at.x /= aspect;
      gl_Position = opacity > 0.0
        ? vec4(at, 0.0, 1.0)
        : vec4(0.0, 0.0, 2.0, 1.0);
    }`,
  fragmentShader: `
    uniform float strength;
    uniform float shade;
    varying vec2 along;
    varying vec2 at;
    varying float opacity;
    void main() {
      // Pointed at the front, with soft ends.
      float width = 1.0 - 0.8 * along.y;
      float shape = smoothstep(width, width * 0.4, abs(along.x)) *
        smoothstep(0.0, 0.15, along.y) * smoothstep(1.0, 0.4, along.y) *
        smoothstep(float(${CLEAR}), 1.1, length(at));
      gl_FragColor = vec4(vec3(1.0),
        shade * shape * opacity * float(${OPACITY}) * sqrt(strength));
    }`,
  transparent: true,
  side: THREE.DoubleSide,
  depthTest: false,
  depthWrite: false,
});

/** One that is 2 wide and 1 long, and where to put the copies. */
const shape = new THREE.InstancedBufferGeometry();
shape.instanceCount = LINES;
shape.setIndex([0, 1, 2, 2, 1, 3]);
shape.setAttribute(
  "position",
  new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3),
);
const randoms = (count: number) => new Float32Array(count).map(Math.random);
shape.setAttribute(
  "place",
  new THREE.InstancedBufferAttribute(randoms(LINES * 3), 3),
);
shape.setAttribute(
  "kind",
  new THREE.InstancedBufferAttribute(randoms(LINES), 1),
);

const lines = new THREE.Mesh(shape, material);
lines.frustumCulled = false;
lines.renderOrder = 1000;
lines.layers.set(NOT_REFLECTED);
scene.add(lines);

/** How fast it should feel, from 0 to 1. The wind in sound.ts uses it too. */
export function rushOf(game: Prediction | null) {
  const driver = game && driverOf(game);
  if (!driver || !isAlive(driver) || hasFallen(driver.car)) return 0;
  const speed = Math.hypot(driver.car.vx, driver.car.vz);
  const part = (speed / TOP_SPEED - FROM) / (FULL - FROM);
  return part < 0 ? 0 : Math.min(1, LEAST + (1 - LEAST) * part);
}

const before = new THREE.Vector3();
const step = new THREE.Vector3();
/** Of the camera, smoothed out. */
const velocity = new THREE.Vector3();

/** Call once the camera is in place. */
export function updateSpeedLines(game: Prediction | null, dt: number) {
  const { strength, middle, way } = material.uniforms;
  step.subVectors(camera.position, before);
  before.copy(camera.position);
  if (dt > 0 && step.length() < MAX_CAMERA_SPEED * dt) {
    velocity.lerp(step.divideScalar(dt), 1 - Math.exp(-TURN_SPEED * dt));
  }
  const isMoving = velocity.length() > MIN_CAMERA_SPEED;
  if (isMoving) way.value.copy(velocity).normalize();

  const wanted = isMoving && !lessMotion.matches ? rushOf(game) : 0;
  strength.value += (wanted - strength.value) *
    (1 - Math.exp(-FADE_SPEED * dt));
  if (wanted === 0 && strength.value < 0.01) strength.value = 0;
  // Visible at first, so that the shader is ready when it's needed.
  lines.visible = strength.value > 0;
  camera.getWorldDirection(middle.value).multiplyScalar(AHEAD)
    .add(camera.position);
}
