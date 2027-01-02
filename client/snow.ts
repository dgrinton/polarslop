/** Falling snow. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { isIcy, isOn } from "../shared/track.ts";
import { shade } from "./night.ts";
import { camera, NOT_REFLECTED, scene } from "./scene.ts";

const FLAKES = 5000;
/** Snow only falls in a box in front of the camera, which wraps around. */
const BOX = new THREE.Vector3(90, 45, 90);
/** From the camera to the middle of the box. */
const AHEAD = 32;
/** Metres per second, with a bit of wind. */
const FALL = new THREE.Vector3(1.5, -4.5, 0.8);
/** Across, in metres. */
const SMALLEST = 0.09;
const LARGEST = 0.22;
const OPACITY = 0.85;

/** Where each flake is in the box, from 0 to 1, and how it differs. */
const places = new Float32Array(FLAKES * 3).map(() => Math.random());
const kinds = new Float32Array(FLAKES).map(() => Math.random());

const material = new THREE.ShaderMaterial({
  uniforms: {
    box: { value: BOX },
    middle: { value: new THREE.Vector3() },
    /** How far it has all fallen. */
    fallen: { value: new THREE.Vector3() },
    seconds: { value: 0 },
    shade,
    /** Pixels across something a metre wide, a metre away. */
    zoom: { value: 1 },
  },
  vertexShader: `
    attribute float kind;
    uniform vec3 box;
    uniform vec3 middle;
    uniform vec3 fallen;
    uniform float seconds;
    uniform float zoom;
    varying float vOpacity;
    void main() {
      vec3 at = position * box + fallen;
      at.xz += 0.5 * sin(seconds * (0.8 + kind) + kind * vec2(40.0, 70.0));
      vec3 offset = mod(at - middle, box) - box / 2.0;
      vec4 seen = viewMatrix * vec4(middle + offset, 1.0);
      gl_Position = projectionMatrix * seen;
      float size = zoom * mix(float(${SMALLEST}), float(${LARGEST}), kind) / -seen.z;
      gl_PointSize = max(size, 1.5);
      // Come and go gently at the sides of the box, and keep out of our eyes.
      vec3 inside = 1.0 - abs(offset) / (box / 2.0);
      float edge = min(inside.x, min(inside.y, inside.z));
      vOpacity = float(${OPACITY}) * smoothstep(0.0, 0.15, edge) *
        smoothstep(2.0, 6.0, -seen.z) * min(1.0, size / 1.5);
    }`,
  fragmentShader: `
    varying float vOpacity;
    uniform float shade;
    void main() {
      float away = length(gl_PointCoord - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(1.0), shade * vOpacity * smoothstep(1.0, 0.4, away));
    }`,
  transparent: true,
  depthWrite: false,
});

const snow = new THREE.Points(
  new THREE.BufferGeometry()
    .setAttribute("position", new THREE.BufferAttribute(places, 3))
    .setAttribute("kind", new THREE.BufferAttribute(kinds, 1)),
  material,
);
snow.frustumCulled = false;
snow.layers.set(NOT_REFLECTED);
const size = new THREE.Vector2();
snow.onBeforeRender = (renderer) => {
  renderer.getDrawingBufferSize(size);
  const edge = Math.tan(camera.fov * Math.PI / 360);
  material.uniforms.zoom.value = size.y / 2 / edge;
};
scene.add(snow);

/** Call once the camera is in place. */
export function updateSnow(dt: number) {
  snow.visible = isIcy() || isOn("wharf") || isOn("mountain");
  if (!snow.visible) return;
  const { middle, fallen, seconds } = material.uniforms;
  seconds.value += dt;
  fallen.value.addScaledVector(FALL, dt);
  // It wraps around anyway, so keep the numbers small.
  for (const k of ["x", "y", "z"] as const) fallen.value[k] %= BOX[k];
  camera.getWorldDirection(middle.value).multiplyScalar(AHEAD)
    .add(camera.position);
}
