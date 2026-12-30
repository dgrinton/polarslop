/** What cars look like, and how they fall apart. See also lights.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_HEALTH } from "../shared/world.ts";
import {
  createBody,
  type Panel,
  PANELS,
  PIVOT,
  WHEEL,
  WHEEL_RADIUS,
  WHEEL_X,
  WHEEL_Z,
} from "./car_parts.ts";

/** How far the front wheels turn, in radians, and how quickly they get there. */
const STEER_ANGLE = 0.45;
const STEER_SPEED = 14;

/** The part of full health at which each panel comes off. */
const COMES_OFF_AT: Record<Panel, number> = {
  windowLeft: 0.9,
  windowRight: 0.82,
  frontBumper: 0.75,
  spoiler: 0.66,
  windscreen: 0.58,
  doorLeft: 0.5,
  bonnet: 0.42,
  rearWindow: 0.36,
  rearBumper: 0.3,
  doorRight: 0.24,
  boot: 0.18,
  // The headlights are on these, but they've failed by then.
  wingLeft: 0.12,
  wingRight: 0.06,
};
/** Cars differ by up to this part of that, either way. */
const VARIES = 0.12;
/** Nothing comes off above this, so that a scratch does no harm. */
const FIRST_AT = 0.95;

/** The same for each car every time, but not for all of them. */
function limitFor(panel: Panel, id: number) {
  const other = panel.endsWith("Left")
    ? panel.replace("Left", "Right")
    : panel.replace("Right", "Left");
  const limit = COMES_OFF_AT[id % 2 ? other as Panel : panel];
  const vary = (id * 7 + PANELS.indexOf(panel) * 5) % 5 / 2 - 1;
  return Math.min(FIRST_AT, limit * (1 + vary * VARIES));
}

/** What a car with this much health has lost. */
export const lostAt = (health: number, id: number) =>
  PANELS.filter((p) => health <= limitFor(p, id) * MAX_HEALTH);

/** A simple sky, horizon and ice, for shiny things to reflect. */
function surroundings() {
  const height = 32;
  const width = 64;
  const ice = new THREE.Color(0x7f9aa8);
  const horizon = new THREE.Color(0xb9cbd6);
  const sky = new THREE.Color(0x4f6f86);
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const up = (row + 0.5) / height * 2 - 1;
    const color = up < 0
      ? ice.clone().multiplyScalar(1 + up * 0.6)
      : horizon.clone().lerp(sky, Math.min(1, up * 2.2));
    const [r, g, b] = color.convertLinearToSRGB().toArray();
    for (let i = 0; i < width; i++) {
      data.set([r * 255, g * 255, b * 255, 255], (row * width + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export const envMap = surroundings();
const trimMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.45,
  metalness: 0.2,
  envMap,
  envMapIntensity: 0.5,
});
const glassMaterial = new THREE.MeshStandardMaterial({
  side: THREE.DoubleSide,
  color: 0x0c1218,
  roughness: 0.06,
  metalness: 0.5,
  envMap,
  envMapIntensity: 0.9,
});
/** How sooty the most damaged cars get. At 1, none of their colour is left. */
const MOST_SOOT = 0.7;
/** Below 1, the first damage shows more than the last. */
const SOOT_CURVE = 0.6;
/** How sooty a car with this much health is, from 0 to 1. */
export const sootAt = (health: number) =>
  MOST_SOOT * (1 - Math.max(0, health) / MAX_HEALTH) ** SOOT_CURVE;

/** Black and dull in patches, which spread and join up with more soot. */
function scorch(material: THREE.MeshStandardMaterial) {
  const soot = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.soot = soot;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSpot;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvSpot = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float soot;
        varying vec3 vSpot;
        float dirtAt(vec3 p) {
          return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5);
        }
        float dirt(vec3 p) {
          vec3 i = floor(p);
          vec3 f = smoothstep(0.0, 1.0, fract(p));
          vec2 o = vec2(0.0, 1.0);
          return mix(
            mix(mix(dirtAt(i), dirtAt(i + o.yxx), f.x),
              mix(dirtAt(i + o.xyx), dirtAt(i + o.yyx), f.x), f.y),
            mix(mix(dirtAt(i + o.xxy), dirtAt(i + o.yxy), f.x),
              mix(dirtAt(i + o.xyy), dirtAt(i + o.yyy), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float patches = dirt(vSpot * 3.0) * 0.6 + dirt(vSpot * 9.0) * 0.4;
        float burnt = smoothstep(patches - 0.15, patches + 0.15,
          soot * 1.3 - 0.15);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), burnt * 0.94);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.95, burnt);`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - burnt;
        #endif`,
      );
  };
  return soot;
}

/** The materials for one car, or for pieces that came off it. */
function createCoat() {
  const paint = new THREE.MeshPhysicalMaterial({
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMap,
    envMapIntensity: 0.4,
  });
  const trim = trimMaterial.clone();
  const soots = [scorch(paint), scorch(trim)];
  return {
    paint,
    trim,
    set(color: number, soot: number) {
      paint.color.set(color);
      for (const s of soots) s.value = soot;
    },
  };
}

const looseCoats = new Map<string, ReturnType<typeof createCoat>>();
/** For panels that have come off, which stay as they were. */
export function looseCoat(color: number, soot: number) {
  // Only so many shades, so that pieces can share them.
  const shade = Math.round(soot * 8) / 8;
  const key = `${color} ${shade}`;
  let coat = looseCoats.get(key);
  if (!coat) {
    coat = createCoat();
    coat.set(color, shade);
    looseCoats.set(key, coat);
  }
  return coat;
}

export interface CarState {
  color: number;
  health: number;
  /** From -1 (right) to 1 (left). */
  steer: number;
  /** How far it rolled since last time, in metres. */
  rolled: number;
}

const WRECK_COLOR = 0x2b2826;

const createBodies = () => ({
  paint: createBody("paint"),
  trim: createBody("trim"),
  glass: createBody("glass"),
});
/** Kept for whoever has that id next, as they share too much to dispose of. */
const bodies = new Map<number, ReturnType<typeof createBodies>>();

export function createCarModel(id: number) {
  const root = new THREE.Group();
  // Everything below is laid out from the ground up.
  const car = new THREE.Group();
  car.position.y = -PIVOT;
  root.add(car);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    car.add(m);
    return m;
  };
  const body = bodies.get(id) ?? createBodies();
  bodies.set(id, body);
  const coat = createCoat();
  add(body.paint.geometry, coat.paint);
  add(body.trim.geometry, coat.trim);
  add(body.glass.geometry, glassMaterial);

  const wheels = [-1, 1].flatMap((side) =>
    [-1, 1].map((end) => {
      const mount = new THREE.Group();
      mount.position.set(side * WHEEL_X, WHEEL_RADIUS, end * WHEEL_Z);
      const spinner = new THREE.Group();
      const wheel = add(WHEEL, trimMaterial);
      if (side < 0) wheel.rotation.y = Math.PI;
      car.add(mount.add(spinner.add(wheel)));
      return { mount, spinner, isFront: end > 0 };
    })
  );

  let lost: Set<Panel> | null = null;
  function show(panels: Set<Panel>) {
    lost = panels;
    for (const some of Object.values(body)) some.showWithout(panels);
  }

  let steer = 0;
  let angle = 0;
  return {
    root,
    /** Returns the panels that just came off. */
    update({ health, color, steer: turn, rolled }: CarState, dt: number) {
      coat.set(health > 0 ? color : WRECK_COLOR, sootAt(health));
      steer += (turn - steer) * (1 - Math.exp(-STEER_SPEED * dt));
      angle = (angle + rolled / WHEEL_RADIUS) % (2 * Math.PI);
      for (const { mount, spinner, isFront } of wheels) {
        if (isFront) mount.rotation.y = steer * STEER_ANGLE;
        spinner.rotation.x = angle;
      }

      const gone = lostAt(health, id);
      // Those who were like this when we joined lost theirs long ago.
      if (!lost) {
        show(new Set(gone));
        return [];
      }
      if (health >= MAX_HEALTH && lost.size > 0) show(new Set());
      // Nothing goes back on until then, even if we predicted a hit wrongly.
      const next = gone.filter((p) => !lost!.has(p));
      if (next.length > 0) show(new Set([...lost, ...next]));
      return next;
    },
    dispose() {
      coat.paint.dispose();
      coat.trim.dispose();
    },
  };
}
