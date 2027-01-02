/**
 * Granite boulders among the snow gums, on the side of the mountain away from
 * the town. The few at the edge of the road stop cars: see shared/mountain.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  BOULDERS_LEFT,
  BOULDERS_RIGHT,
  edgesAt,
  LAKE,
  landHeight,
  PASS,
} from "../shared/mountain.ts";
import { seeThrough } from "./kit.ts";
import { glsl, withShader } from "./mountain.ts";
import { hideInFog, NOT_REFLECTED } from "./scene.ts";
import { frontAt, isTaken } from "./ski_town.ts";

/** They're along the lap from here, over the start of it, to there. */
const FROM = 1425;
const TO = 672;
/** At the ends there are fewer of them, over this distance. */
const FADE = 50;
/** About one in each square this wide, where they're thickest. */
const SPACING = 11;
const FURTHEST = 80;
/** They keep this far from the edges of the road. Further from the rock. */
const FROM_DROP = 1.5;
const FROM_ROCK = 6;
/** Half as wide: most are like a car, and a few are like a house. */
const SIZES = [
  { most: 0.5, from: 1.1, to: 2.1 },
  { most: 0.82, from: 2.1, to: 4 },
  { most: 1, from: 4.4, to: 7.5 },
];
/** This much of the large ones have others lying against them, and on top. */
const HEAPS = 0.75;

/** How many shapes there are, and how finely they're cut. */
const SHAPES = 5;
const FINE = 4;
/** They're put into groups this long, so that only those nearby are drawn. */
const GROUP = 60;
/** This far back from its middle, the ones by the road are cut off flat. */
const CUT = 0.6;

const GRANITE = 0xc2c1bd;
const DARK = 0x8e8e8d;
const LICHEN = 0xb09a6a;
const SNOW = 0xf3f8fb;

/** The same every time, so that everyone sees the same ones. */
function dice(seed: number) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

/** Rounded by the weather, and about 1 to each side. It can have a flat front. */
function shapeOf(random: () => number, isCut: boolean) {
  const sphere = new THREE.IcosahedronGeometry(1, FINE).getAttribute(
    "position",
  );
  const [a, b, c, d] = Array.from({ length: 4 }, () => random() * 9);
  // Split off along a few planes, with worn edges.
  const planes = Array.from({ length: 7 }, () => ({
    out: new THREE.Vector3(
      random() - 0.5,
      (random() - 0.5) * 0.9,
      random() - 0.5,
    ).normalize(),
    at: 0.72 + 0.2 * random(),
  }));
  const placed = (p: THREE.Vector3) => {
    const lumpy = 1 + 0.09 * Math.sin(2.3 * p.x + a) * Math.sin(2.7 * p.z + b) +
      0.05 * Math.sin(5 * p.y + c) + 0.03 * Math.sin(8 * p.x + 7 * p.z + d);
    p.multiplyScalar(lumpy);
    for (const { out, at } of planes) {
      const over = p.dot(out) - at;
      if (over > 0) p.addScaledVector(out, -over * 0.8);
    }
    if (isCut) p.x = Math.min(p.x, CUT + (p.x - CUT) * 0.08) - CUT;
    return p;
  };
  const points: number[] = [];
  const normals: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < sphere.count; i++) {
    p.fromBufferAttribute(sphere, i);
    const way = p.clone().normalize();
    // Smooth, going by what's around each point.
    const aside = new THREE.Vector3(-way.z, 0, way.x);
    if (aside.lengthSq() < 1e-6) aside.set(1, 0, 0);
    aside.normalize();
    const up = way.clone().cross(aside);
    const near = (to: THREE.Vector3, by: number) =>
      placed(way.clone().addScaledVector(to, by).normalize());
    const across = near(aside, 0.06).sub(near(aside, -0.06));
    const along = near(up, 0.06).sub(near(up, -0.06));
    const normal = across.cross(along).normalize();
    if (normal.dot(way) < 0) normal.negate();
    points.push(...placed(p).toArray());
    normals.push(...normal.toArray());
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
}

/** Speckled, with cracks, lichen, and snow on top. */
function createMaterial() {
  const material = withShader(
    new THREE.MeshLambertMaterial(),
    {
      declare: "varying vec3 vPlace;\nvarying float vUp;",
      set: `
        vPlace = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        vUp = normalize(mat3(instanceMatrix) * objectNormal).y;`,
    },
    {
      declare: "varying vec3 vPlace;\nvarying float vUp;",
      color: `
        vec2 side = vec2((vPlace.x - vPlace.z) * 0.7, vPlace.y);
        float steep = smoothstep(0.35, 0.7, abs(vUp));
        float patches = mix(clouds(side * 0.35), clouds(vPlace.xz * 0.35), steep);
        float fine = mix(clouds(side * 1.6), clouds(vPlace.xz * 1.6), steep);
        float grain = mix(noise(side * 9.0), noise(vPlace.xz * 9.0), steep);
        vec3 stone = mix(${glsl(DARK)}, ${glsl(GRANITE)},
          smoothstep(0.3, 0.65, patches * 0.6 + fine * 0.4));
        stone *= 0.86 + 0.28 * grain;
        // Water leaves dark streaks down the sides.
        float streak = noise(vec2(side.x * 1.3, side.y * 0.12));
        stone *= mix(0.72, 1.0, smoothstep(0.25, 0.5, streak));
        float crack = abs(noise(vec2(side.x * 0.16 + 3.0, side.y * 0.3)) - 0.5);
        stone *= mix(0.5, 1.0, smoothstep(0.006, 0.03, crack));
        stone = mix(stone, ${glsl(LICHEN)},
          0.4 * smoothstep(0.6, 0.74, fine) * smoothstep(0.45, 0.6, patches));
        float snowy = smoothstep(0.6, 0.74, vUp + 0.3 * (fine - 0.5));
        diffuseColor.rgb = mix(stone, ${glsl(SNOW)}, snowy);`,
    },
  );
  const draw = material.onBeforeCompile;
  seeThrough(material);
  const fade = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    draw.call(material, shader, renderer);
    fade.call(material, shader, renderer);
  };
  material.customProgramCacheKey = () => "boulders";
  return material;
}

interface Boulder {
  x: number;
  y: number;
  z: number;
  /** Half as long, high and wide. */
  size: [x: number, y: number, z: number];
  turn: number;
  isCut: boolean;
  /** Where the nearest road is, along the lap. */
  progress: number;
}

/** How thick they are there along the lap, from 0 to 1. */
function thickAt(progress: number) {
  const lap = PASS.length;
  const on = (progress - FROM + lap) % lap;
  const length = TO - FROM + lap;
  return Math.max(0, Math.min(1, on / FADE, (length - on) / FADE));
}

function findBoulders() {
  const random = dice(1229);
  const between = (from: number, to: number) => from + (to - from) * random();
  const found: Boulder[] = [];
  const isNear = (x: number, z: number, r: number) =>
    found.some((b) =>
      Math.hypot(b.x - x, b.z - z) < (Math.max(b.size[0], b.size[2]) + r) * 0.9
    );

  // First those that have a place of their own, at the edge of the road.
  for (
    const [side, places] of [
      ["left", BOULDERS_LEFT.map(({ at, length }) => [at, length])],
      [
        "right",
        BOULDERS_RIGHT.map(({ progress, length }) => [progress, length]),
      ],
    ] as const
  ) {
    for (const [progress, length] of places) {
      const { position, heading } = frontAt(progress, length, side);
      const half = length / 2 * 1.25;
      found.push({
        ...{ x: position.x, z: position.z, progress, isCut: true },
        // At its widest at the foot, where cars run into it.
        y: position.y,
        size: [5, side === "left" ? 8.2 : 6.6, half],
        turn: heading,
      });
    }
  }

  const road = Array.from(
    { length: Math.ceil(PASS.length / 10) },
    (_, i) => PASS.at(i * 10),
  );
  const [xs, zs] = [road.map((p) => p.x), road.map((p) => p.z)];
  for (let i = Math.min(...xs) - FURTHEST; i < Math.max(...xs); i += SPACING) {
    for (
      let j = Math.min(...zs) - FURTHEST;
      j < Math.max(...zs) + FURTHEST;
      j += SPACING
    ) {
      const x = i + random() * SPACING;
      const z = j + random() * SPACING;
      const [chance, kind, big, turn] = [
        random(),
        random(),
        random(),
        random(),
      ];
      const { progress, aside } = PASS.beside(x, z);
      const thick = thickAt(progress);
      if (thick === 0 || Math.abs(aside) > FURTHEST) continue;
      // They lie together in fields, with less in between.
      const field = 0.5 + 0.5 * Math.sin(x * 0.06 + 2 * Math.sin(z * 0.035)) *
          Math.sin(z * 0.05 + 1);
      if (chance > thick * (0.2 + 0.7 * field)) continue;
      const { from, to } = SIZES.find(({ most }) => kind <= most)!;
      const r = from + (to - from) * big;
      const { left, right } = edgesAt(progress);
      const out = aside < 0
        ? -aside - left.to - FROM_ROCK
        : aside - right.to - FROM_DROP;
      // Clear of the road, all of it.
      if (out < r * 1.15) continue;
      const y = landHeight(x, z);
      if (y < LAKE - 1 || isTaken(x, z) || isNear(x, z, r)) continue;
      const size: Boulder["size"] = [
        r * between(0.85, 1.15),
        r * between(0.65, 0.95),
        r * between(0.85, 1.15),
      ];
      const common = { progress, isCut: false };
      found.push({
        ...{ ...common, x, z, size, turn: turn * 2 * Math.PI },
        y: y + size[1] * 0.25,
      });
      if (from < 4 || random() > HEAPS) continue;
      // Smaller ones that came off it, and one that's balanced on top.
      for (let n = 0; n < 3; n++) {
        const s = r * between(0.25, 0.45);
        const way = random() * 2 * Math.PI;
        const [sx, sz] = [
          x + Math.sin(way) * (r + s * 0.5),
          z + Math.cos(way) * (r + s * 0.5),
        ];
        const at = PASS.beside(sx, sz);
        const edges = edgesAt(at.progress);
        const isClear = at.aside < 0
          ? -at.aside > edges.left.to + FROM_ROCK + s
          : at.aside > edges.right.to + FROM_DROP + s;
        if (!isClear) continue;
        found.push({
          ...{ ...common, x: sx, z: sz, size: [s * 1.1, s * 0.8, s] },
          ...{ y: landHeight(sx, sz) + s * 0.25, turn: way },
        });
      }
      const s = r * between(0.4, 0.58);
      found.push({
        ...{ ...common, x: x + r * 0.12, z: z - r * 0.1, turn: turn * 5 },
        y: y + size[1] * 1.2 + s * 0.45,
        size: [s * 1.15, s * 0.75, s],
      });
    }
  }
  return found;
}

let boulders: Boulder[] = [];
/** Whether something that stands there would be in one of them. */
export const isInBoulder = (x: number, z: number) =>
  boulders.some((b) =>
    Math.hypot(b.x - x, b.z - z) < Math.max(b.size[0], b.size[2]) * 0.95
  );

let fields: THREE.InstancedMesh[] = [];

/** For every frame. */
export const updateBoulders = () => hideInFog(fields);

export function buildBoulders() {
  const random = dice(31);
  const round = Array.from({ length: SHAPES }, () => shapeOf(random, false));
  const cut = Array.from({ length: 2 }, () => shapeOf(random, true));
  const shapes = [...round, ...cut];
  const material = createMaterial();
  boulders = findBoulders();
  const groups = Map.groupBy(boulders, ({ isCut, progress }, i) => {
    const shape = isCut ? SHAPES + i % cut.length : i % SHAPES;
    return Math.floor(progress / GROUP) * shapes.length + shape;
  });
  const object = new THREE.Object3D();
  fields = [...groups].map(([key, group]) => {
    const mesh = new THREE.InstancedMesh(
      shapes[key % shapes.length],
      material,
      group.length,
    );
    group.forEach(({ x, y, z, size, turn }, i) => {
      object.position.set(x, y, z);
      object.rotation.set(0, turn, 0);
      object.scale.set(...size);
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.set(NOT_REFLECTED);
    mesh.computeBoundingSphere();
    return mesh;
  });
  return fields;
}
