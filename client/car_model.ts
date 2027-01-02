/** What cars look like, and how they fall apart. See also lights.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_PLAYERS } from "../shared/track.ts";
import { MAX_HEALTH } from "../shared/world.ts";
import {
  createBody,
  type Panel,
  PANELS,
  PIVOT,
  SPOKES,
  WHEEL,
  WHEEL_RADIUS,
  WHEEL_WIDTH,
  WHEEL_X,
  WHEEL_Z,
} from "./car_parts.ts";
import { lampLit, onNight, reflectsDay, shade } from "./night.ts";

/** How far the front wheels turn, in radians, and how quickly they get there. */
const STEER_ANGLE = 0.45;
const STEER_SPEED = 14;
/**
 * Wheels turn at most this far per frame, in radians. If they turned by about a
 * whole gap between spokes, they'd seem to stand still, as if they had locked.
 */
const MAX_ROLL = 0.4 * 2 * Math.PI / SPOKES;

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

/** The part of full health at which each wheel gets bent, one after another. */
const BENDS_AT = [0.85, 0.66, 0.46, 0.28];
/** How bent they are to begin with, as a part of how bent they get. */
const FIRST_BEND = 0.4;
/** For the most bent wheels, in radians: leaning in at the top... */
const LEAN = 0.36;
/** ...pointing to one side... */
const SKEW = 0.22;
/** ...and wobbling as they roll. */
const WHEEL_WOBBLE = 0.2;
/** Any faster (in radians per second), and wobbling is just a flicker. */
const MAX_WOBBLE_RATE = 24;

/** How bent one of the wheels is, from 0 to 1. A different one goes first. */
export function bendAt(health: number, id: number, wheel: number) {
  const limit = BENDS_AT[(wheel * 3 + id) % BENDS_AT.length] * MAX_HEALTH;
  if (health > limit) return 0;
  return FIRST_BEND + (1 - FIRST_BEND) * (1 - Math.max(0, health) / limit);
}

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
lampLit(trimMaterial);
const glassMaterial = new THREE.MeshStandardMaterial({
  side: THREE.DoubleSide,
  color: 0x0c1218,
  roughness: 0.06,
  metalness: 0.5,
  envMap,
  envMapIntensity: 0.9,
});
reflectsDay(trimMaterial);
reflectsDay(glassMaterial);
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
  lampLit(material);
  return soot;
}

const PAINT_SHINE = 0.4;
const TRIM_SHINE = trimMaterial.envMapIntensity;
/** The materials for one car, or for pieces that came off it. */
function createCoat() {
  const paint = new THREE.MeshPhysicalMaterial({
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMap,
    envMapIntensity: PAINT_SHINE,
  });
  const trim = trimMaterial.clone();
  const soots = [scorch(paint), scorch(trim)];
  return {
    paint,
    trim,
    set(color: number, soot: number) {
      paint.color.set(color);
      for (const s of soots) s.value = soot;
      paint.envMapIntensity = PAINT_SHINE * shade.value;
      trim.envMapIntensity = TRIM_SHINE * shade.value;
    },
  };
}

const looseCoats = new Map<string, ReturnType<typeof createCoat>>();
/** For panels that have come off, which stay as they were. */
export function looseCoat(color: number, soot: number) {
  // Only so many shades, so that pieces can share them.
  const darkness = Math.round(soot * 8) / 8;
  const key = `${color} ${darkness}`;
  let coat = looseCoats.get(key);
  if (!coat) {
    const made = coat = createCoat();
    made.set(color, darkness);
    onNight(() => made.set(color, darkness));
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
  /** How much faster the rear wheels turn than that, in metres as well. */
  spun: number;
  /** Locks the rear wheels. The front ones still roll, as they still steer. */
  handbrake: boolean;
  /** How brightly it glows red, from 0 to 1. */
  alarm: number;
}

const WRECK_COLOR = 0x2b2826;

const createBodies = () => ({
  paint: createBody("paint"),
  trim: createBody("trim"),
  glass: createBody("glass"),
});
/** Kept for whoever has that id next, as they share too much to dispose of. */
const bodies = new Map<number, ReturnType<typeof createBodies>>();

const WHEELS_EACH = 4;
/** Ids after those of players are for cars that are only scenery. */
export const SPARE_CARS = 6;
/** The wheels of all the cars, which are quicker to draw together. */
export const wheelMesh = new THREE.InstancedMesh(
  WHEEL,
  trimMaterial,
  (MAX_PLAYERS + SPARE_CARS) * WHEELS_EACH,
);
wheelMesh.castShadow = wheelMesh.receiveShadow = true;
// Its bounds would only be worked out once, but cars go anywhere.
wheelMesh.frustumCulled = false;
/** So small that they don't show. */
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < wheelMesh.count; i++) wheelMesh.setMatrixAt(i, NOWHERE);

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
      const wheel = new THREE.Object3D();
      if (side < 0) wheel.rotation.y = Math.PI;
      car.add(mount.add(spinner.add(wheel)));
      return { mount, spinner, wheel, side, isFront: end > 0 };
    })
  );

  let lost: Set<Panel> | null = null;
  function show(panels: Set<Panel>) {
    lost = panels;
    for (const some of Object.values(body)) some.showWithout(panels);
  }

  let steer = 0;
  let frontAngle = 0;
  let rearAngle = 0;
  let wobble = 0;
  return {
    root,
    /** Returns the panels that just came off. */
    update(
      { health, color, steer: turn, rolled, spun, handbrake, alarm }: CarState,
      dt: number,
    ) {
      coat.set(health > 0 ? color : WRECK_COLOR, sootAt(health));
      coat.paint.emissive.setRGB(alarm, alarm * 0.04, 0);
      steer += (turn - steer) * (1 - Math.exp(-STEER_SPEED * dt));
      const limit = (moved: number) =>
        Math.max(-MAX_ROLL, Math.min(MAX_ROLL, moved / WHEEL_RADIUS));
      const roll = limit(rolled);
      frontAngle = (frontAngle + roll) % (2 * Math.PI);
      if (!handbrake) {
        rearAngle = (rearAngle + limit(rolled + spun)) % (2 * Math.PI);
      }
      const most = MAX_WOBBLE_RATE * dt;
      const turned = Math.max(-most, Math.min(most, rolled / WHEEL_RADIUS));
      wobble = (wobble + turned) % (2 * Math.PI);
      wheels.forEach(({ mount, spinner, side, isFront }, i) => {
        spinner.rotation.x = isFront ? frontAngle : rearAngle;
        const bend = bendAt(health, id, i);
        // Not all in step, nor all to the same side.
        const phase = wobble + i * 2;
        const skew = (i + id) % 2 ? SKEW : -SKEW;
        const lean = bend *
          (side * LEAN + WHEEL_WOBBLE * Math.cos(phase));
        mount.rotation.y = (isFront ? steer * STEER_ANGLE : 0) +
          bend * (skew + WHEEL_WOBBLE * Math.sin(phase));
        mount.rotation.z = lean;
        // So that the lowest edge still just touches the road.
        mount.position.y = WHEEL_RADIUS * Math.cos(lean) +
          WHEEL_WIDTH / 2 * Math.abs(Math.sin(lean));
      });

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
    /** Call once the car is where it should be, to bring its wheels along. */
    placeWheels() {
      root.updateMatrixWorld();
      wheels.forEach(({ wheel }, i) =>
        wheelMesh.setMatrixAt(id * WHEELS_EACH + i, wheel.matrixWorld)
      );
      wheelMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      wheels.forEach((_, i) =>
        wheelMesh.setMatrixAt(id * WHEELS_EACH + i, NOWHERE)
      );
      wheelMesh.instanceMatrix.needsUpdate = true;
      coat.paint.dispose();
      coat.trim.dispose();
    },
  };
}
