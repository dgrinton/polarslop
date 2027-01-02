/** Groomed runs down the mountain, and the penguins that ski on them. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { edgesAt, landHeight, PASS } from "../shared/mountain.ts";
import { Boxes, type Place } from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import { PISTES } from "./ski_map.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** How far to the side of the nearest piste something is, and of which. */
function nearestPiste(x: number, z: number) {
  let best = { across: 99, half: 0 };
  for (const { path, half } of PISTES) {
    for (let i = 1; i < path.length; i++) {
      const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const length = Math.hypot(dx, dz);
      const t = ((x - ax) * dx + (z - az) * dz) / length ** 2;
      const on = Math.max(0, Math.min(1, t));
      const far = Math.hypot(x - ax - on * dx, z - az - on * dz);
      if (far - half >= Math.abs(best.across) - best.half) continue;
      const side = Math.sign((x - ax) * dz - (z - az) * dx) || 1;
      best = { across: side * far, half };
    }
  }
  return best;
}

/**
 * For the shader of the land: how far to the side of the middle of a piste
 * something is, and how far inside its edge.
 */
export function groomedAt(x: number, z: number): [number, number] {
  const { across, half } = nearestPiste(x, z);
  return [across, Math.max(-20, half - Math.abs(across))];
}
export const isOnPiste = (x: number, z: number, margin = 0) =>
  groomedAt(x, z)[1] > -margin;

/** A shape out of parts that each have a colour. */
export function painted(
  parts: [shape: THREE.BufferGeometry, color: number, at: Place][],
) {
  return mergeGeometries(parts.map(([shape, color, at]) => {
    const g = (shape.index ? shape.toNonIndexed() : shape).translate(...at);
    const { r, g: green, b } = new THREE.Color(color);
    const { count } = g.getAttribute("position");
    const colors = Array.from({ length: count }, () => [r, green, b]).flat();
    return g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }));
}

const box = (...size: Place) => new THREE.BoxGeometry(...size);
const ball = (wide: number, high: number, long: number) =>
  new THREE.IcosahedronGeometry(1, 1).scale(wide, high, long)
    .deleteAttribute("uv")
    .setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(new Float32Array(160 * 3), 2),
    );

const SUIT = 0x23272e;
const BELLY = 0xf4f3ee;
const BEAK = 0xf0962a;
export const HATS = [0xd8362c, 0x1f9fb0, 0xe9b32b, 0x8a4fc0];

/** A penguin with its feet at the origin, looking along z. */
export function penguinParts(
  hat: number,
  [x, y, z]: Place = [0, 0, 0],
): Parameters<typeof painted>[0] {
  const at = (a: number, b: number, c: number): Place => [x + a, y + b, z + c];
  return [
    [ball(0.42, 0.66, 0.38), SUIT, at(0, 0.66, 0)],
    [ball(0.32, 0.52, 0.28), BELLY, at(0, 0.6, 0.15)],
    [ball(0.29, 0.28, 0.28), SUIT, at(0, 1.36, 0.02)],
    [box(0.14, 0.09, 0.26), BEAK, at(0, 1.33, 0.36)],
    [box(0.56, 0.13, 0.54), hat, at(0, 1.08, 0.02)],
    [ball(0.3, 0.2, 0.3), hat, at(0, 1.56, 0)],
    [ball(0.1, 0.1, 0.1), BELLY, at(0, 1.8, 0)],
    [box(0.1, 0.09, 0.05), BELLY, at(-0.13, 1.42, 0.25)],
    [box(0.1, 0.09, 0.05), BELLY, at(0.13, 1.42, 0.25)],
    [box(0.12, 0.5, 0.24), SUIT, at(-0.45, 0.72, 0.1)],
    [box(0.12, 0.5, 0.24), SUIT, at(0.45, 0.72, 0.1)],
  ];
}

const skier = (hat: number) =>
  painted([
    ...penguinParts(hat, [0, 0.08, 0]),
    [box(0.13, 0.05, 1.9), hat, [-0.2, 0.05, 0.15]],
    [box(0.13, 0.05, 1.9), hat, [0.2, 0.05, 0.15]],
    [box(0.04, 0.04, 1), 0xb9c2c9, [-0.56, 0.5, -0.3]],
    [box(0.04, 0.04, 1), 0xb9c2c9, [0.56, 0.5, -0.3]],
  ]);

/** From one skier on a piste to the next, and how fast they go, in metres. */
const SKIER_GAP = 21;
const SKIING = 8.5;
/** How far it is from one turn to the next one the same way. */
const WEAVE = 26;
/** They grow and shrink over this distance at the ends, in metres. */
const APPEARING = 3;

/** The way down a piste, weaving from side to side, a step for each metre. */
function wayDown({ path, half }: typeof PISTES[number]) {
  const curve = new THREE.CatmullRomCurve3(
    path.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    "centripetal",
  );
  const length = curve.getLength();
  const points = Array.from({ length: Math.floor(length) + 1 }, (_, i) => {
    const t = i / length;
    const { x, z } = curve.getPointAt(Math.min(1, t));
    const way = curve.getTangentAt(Math.min(1, t));
    const out = (half - 2.5) * Math.sin(i * 2 * Math.PI / WEAVE);
    const spot = { x: x + way.z * out, z: z - way.x * out };
    return new THREE.Vector3(spot.x, landHeight(spot.x, spot.z), spot.z);
  });
  return points;
}

interface Skier {
  way: THREE.Vector3[];
  from: number;
  speed: number;
  mesh: THREE.InstancedMesh;
  index: number;
}
let skiers: Skier[] = [];
const object = new THREE.Object3D();
const ahead = new THREE.Vector3();

/** For every frame, in seconds. */
export function updateSkiers(now: number) {
  for (const { way, from, speed, mesh, index } of skiers) {
    const on = (from + now * speed) % (way.length - 2);
    const i = Math.floor(on);
    object.position.lerpVectors(way[i], way[i + 1], on - i);
    ahead.lerpVectors(way[i + 1], way[i + 2], on - i);
    object.up.set(0, 1, 0);
    object.lookAt(ahead);
    // Into the turn.
    object.rotateZ(0.35 * Math.sin(on * 2 * Math.PI / WEAVE));
    // They come and go at the lifts, and not out of thin air.
    const end = Math.min(on, way.length - 2 - on) / APPEARING;
    object.scale.setScalar(Math.max(0.01, Math.min(1, end)));
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Poles in the colour of each piste along both sides of it. */
const MARKER_GAP = 64;
function addMarkers(solid: Boxes) {
  for (const { path, half, color } of PISTES) {
    for (let i = 1; i < path.length; i++) {
      const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
      const length = Math.hypot(bx - ax, bz - az);
      for (let on = 20; on < length; on += MARKER_GAP) {
        for (const side of [-1, 1]) {
          const x = ax + (bx - ax) * on / length +
            side * (half + 0.4) * (bz - az) / length;
          const z = az + (bz - az) * on / length -
            side * (half + 0.4) * (bx - ax) / length;
          const { progress, aside } = PASS.beside(x, z);
          const { left, right } = edgesAt(progress);
          if (aside > -left.to - 3 && aside < right.to + 2) continue;
          const y = landHeight(x, z);
          solid.add([0.14, 2.6, 0.14], [x, y + 1, z], color);
          solid.add([0.62, 0.62, 0.1], [x, y + 2.2, z], color);
        }
      }
    }
  }
}

export function buildPistes(solid: Boxes) {
  addMarkers(solid);
  const ways = PISTES.map(wayDown);
  const all = ways.flatMap((way) =>
    Array.from(
      { length: Math.floor(way.length / SKIER_GAP) },
      (_, i) => ({ way, from: i * SKIER_GAP + (i * 7) % 11 }),
    )
  );
  const material = seeThrough(
    new THREE.MeshLambertMaterial({ vertexColors: true }),
  );
  skiers = [];
  return HATS.map((hat, k) => {
    const mine = all.filter((_, i) => i % HATS.length === k);
    const mesh = new THREE.InstancedMesh(skier(hat), material, mine.length);
    mine.forEach((s, index) =>
      // All on one piste go as fast, so that nobody runs into anyone.
      skiers.push({ ...s, speed: SKIING, mesh, index })
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  });
}
