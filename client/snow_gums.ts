/** Snow gums, beside the lower parts of the mountain road. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { edgesAt, LAKE, landHeight, PASS } from "../shared/mountain.ts";
import { isInBoulder } from "./boulders.ts";
import { seeThrough } from "./kit.ts";
import { lampLit } from "./night.ts";
import { findHedges, isTaken, townAt } from "./ski_town.ts";
import { hideInFog, NOT_REFLECTED } from "./scene.ts";

/**
 * They grow where the nearest road is lower than this. They thin out on the way
 * up to it, over this many metres.
 */
const TREE_LINE = 24;
const THINNING = 10;
/** About one for each square this wide, where they're thickest. */
const SPACING = 5.5;
/** They're thickest this close to the edges of the road, and thin out by here. */
const BY_ROAD = 9;
const FROM_ROAD = 26;
/** How many of them are left further off. */
const FAR_OFF = 0.55;
/** How far from the middle of the road they grow, at most. */
const FURTHEST = 75;
/** From the rock and from the drop. Further back on the side of the camera. */
const FROM_ROCK = 5.5;
const FROM_DROP = 2.5;
/** In the ground, as that isn't level. */
const SUNK = 0.35;
const SIZES = [0.75, 1.35];

/** How many different ones there are. */
const KINDS = 6;
/** They're put into groups this long, so that only those nearby are drawn. */
const GROUP = 45;

/** Bark comes off in strips, and is a different colour underneath. */
const BARK = [0xe6dfd0, 0xd8cfbd, 0xe6dfd0, 0xb99a80, 0x9aa48f, 0xc7bfae];
const LEAVES = [0x66806a, 0x56705f, 0x7a8f6e, 0x5f7b70];
const SNOW = 0xf3f8fb;

const SIDES = 5;
/** Leaves facing up more than this (the cosine) have snow on them. */
const SNOWY = 0.5;

/** The same every time, so that everyone sees the same trees. */
function dice(seed: number) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

/** A tree, out of triangles that each have one colour. */
function growTree(random: () => number) {
  const points: number[] = [];
  const colors: number[] = [];
  const paint = new THREE.Color();
  const between = (a: number, b: number) => a + (b - a) * random();
  const add = (corners: THREE.Vector3[], color: number) => {
    const { r, g, b } = paint.set(color);
    for (const { x, y, z } of corners) {
      points.push(x, y, z);
      colors.push(r, g, b);
    }
  };

  /** From one ring of points to the next, along a bent stem. */
  function addStem(joints: THREE.Vector3[], from: number, to: number) {
    const strips = Array.from(
      { length: SIDES },
      () => BARK[Math.floor(random() * BARK.length)],
    );
    const ringAt = (i: number) => {
      const radius = from + (to - from) * i / (joints.length - 1);
      return Array.from({ length: SIDES }, (_, side) => {
        const angle = side / SIDES * Math.PI * 2 + i * 0.35;
        return new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle))
          .multiplyScalar(radius).add(joints[i]);
      });
    };
    let ring = ringAt(0);
    for (let i = 1; i < joints.length; i++) {
      const next = ringAt(i);
      for (let side = 0; side < SIDES; side++) {
        const other = (side + 1) % SIDES;
        const color = random() < 0.25
          ? BARK[Math.floor(random() * BARK.length)]
          : strips[side];
        add([ring[side], ring[other], next[side]], color);
        add([next[side], ring[other], next[other]], color);
      }
      ring = next;
    }
  }

  /** A clump of leaves, flatter underneath, with snow on top. */
  function addLeaves(at: THREE.Vector3, size: number) {
    const color = LEAVES[Math.floor(random() * LEAVES.length)];
    const ball = new THREE.IcosahedronGeometry(1, 1).getAttribute("position");
    const seed = between(0, 9);
    const corners = Array.from({ length: ball.count }, (_, i) => {
      const p = new THREE.Vector3().fromBufferAttribute(ball, i);
      // The same for corners that touch, or it would come apart.
      const lumpy = 1 + 0.2 * Math.sin(p.x * 5 + seed) +
        0.16 * Math.sin(p.z * 6 + p.y * 4 + 2 * seed);
      p.multiplyScalar(size * lumpy);
      p.y *= p.y > 0 ? 0.62 : 0.4;
      return p.add(at);
    });
    const normal = new THREE.Vector3();
    const triangle = new THREE.Triangle();
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = corners.slice(i, i + 3);
      triangle.set(a, b, c).getNormal(normal);
      add([a, b, c], normal.y > SNOWY ? SNOW : color);
    }
  }

  // Several trunks from one root, leaning apart and twisting on their way up.
  const trunks = Math.floor(between(2, 4.5));
  const turn = between(0, Math.PI * 2);
  for (let trunk = 0; trunk < trunks; trunk++) {
    const way = turn + trunk / trunks * Math.PI * 2 + between(-0.4, 0.4);
    const lean = between(0.35, 0.75);
    const step = between(0.95, 1.35);
    const thick = between(0.15, 0.24);
    const at = new THREE.Vector3(Math.sin(way) * 0.12, 0, Math.cos(way) * 0.12);
    const joints = [at.clone()];
    const count = 4;
    for (let i = 0; i < count; i++) {
      const bend = way + between(-0.9, 0.9);
      at.x += Math.sin(bend) * lean * step;
      at.y += step * between(0.75, 1.1);
      at.z += Math.cos(bend) * lean * step;
      joints.push(at.clone());
    }
    addStem(joints, thick, thick * 0.35);
    addLeaves(at.clone().setY(at.y + 0.2), between(0.95, 1.5));
    // And a branch off to one side.
    const fork = joints[2];
    const aside = way + (random() < 0.5 ? -1 : 1) * between(0.8, 1.5);
    const tip = fork.clone().add(
      new THREE.Vector3(Math.sin(aside), between(0.7, 1.1), Math.cos(aside))
        .multiplyScalar(between(1, 1.6)),
    );
    const elbow = fork.clone().lerp(tip, 0.5);
    elbow.y -= 0.15;
    addStem([fork, elbow, tip], thick * 0.55, thick * 0.25);
    addLeaves(tip, between(0.65, 1.05));
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

interface Spot {
  x: number;
  y: number;
  z: number;
  size: number;
  turn: number;
  kind: number;
  group: number;
}

function findSpots() {
  const random = dice(4242);
  const spots: Spot[] = [];
  const road = Array.from(
    { length: Math.ceil(PASS.length / 10) },
    (_, i) => PASS.at(i * 10),
  );
  const [xs, zs] = [road.map((p) => p.x), road.map((p) => p.z)];
  for (
    let i = Math.min(...xs) - FURTHEST;
    i < Math.max(...xs) + FURTHEST;
    i += SPACING
  ) {
    for (
      let j = Math.min(...zs) - FURTHEST;
      j < Math.max(...zs) + FURTHEST;
      j += SPACING
    ) {
      const x = i + random() * SPACING;
      const z = j + random() * SPACING;
      const [chance, turn, big, kind] = [
        random(),
        random() * Math.PI * 2,
        random(),
        Math.floor(random() * KINDS),
      ];
      const { progress, aside } = PASS.beside(x, z);
      const { left, right } = edgesAt(progress);
      if (Math.abs(aside) > FURTHEST) continue;
      if (aside < right.to + FROM_DROP && aside > -left.to - FROM_ROCK) {
        continue;
      }
      // In groves, with snow in between.
      const grove = 0.5 + 0.5 * Math.sin(x * 0.055 + 1.3 * Math.sin(z * 0.04)) *
          Math.cos(z * 0.06 + 0.8 * Math.sin(x * 0.05));
      const low = Math.max(
        (TREE_LINE - PASS.heightAt(progress).y) / THINNING,
        // They were planted in the town.
        0.8 * townAt(x, z),
      );
      const out = aside < 0 ? -aside - left.to : aside - right.to;
      const near = Math.max(
        0,
        Math.min(1, (FROM_ROAD - out) / (FROM_ROAD - BY_ROAD)),
      );
      // Groves are further apart away from the road.
      const open = (FAR_OFF + (1 - FAR_OFF) * near) *
        (0.2 + 0.3 * near + (0.8 - 0.3 * near) * grove);
      if (chance > Math.min(1, low) * open) continue;
      if (isTaken(x, z) || isInBoulder(x, z)) continue;
      const y = landHeight(x, z);
      if (y < LAKE + 1.5) continue;
      spots.push({
        ...{ x, y: y - SUNK, z, turn, kind },
        size: SIZES[0] + (SIZES[1] - SIZES[0]) * big,
        group: Math.floor(progress / GROUP),
      });
    }
  }
  for (const { x, z } of findHedges()) {
    spots.push({
      ...{ x, y: landHeight(x, z) - SUNK, z },
      turn: random() * Math.PI * 2,
      kind: Math.floor(random() * KINDS),
      size: SIZES[0] + (SIZES[1] - SIZES[0]) * random(),
      group: Math.floor(PASS.beside(x, z).progress / GROUP),
    });
  }
  return spots;
}

let groves: THREE.InstancedMesh[] = [];

/** For every frame. */
export const updateSnowGums = () => hideInFog(groves);

export function buildSnowGums() {
  const random = dice(77);
  const kinds = Array.from({ length: KINDS }, () => growTree(random));
  const material = lampLit(
    seeThrough(new THREE.MeshLambertMaterial({ vertexColors: true })),
  );
  const groups = Map.groupBy(
    findSpots(),
    ({ kind, group }) => group * KINDS + kind,
  );
  const object = new THREE.Object3D();
  groves = [...groups.values()].map((spots) => {
    const mesh = new THREE.InstancedMesh(
      kinds[spots[0].kind],
      material,
      spots.length,
    );
    spots.forEach(({ x, y, z, size, turn }, i) => {
      object.position.set(x, y, z);
      object.rotation.set(0, turn, 0);
      object.scale.setScalar(size);
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.set(NOT_REFLECTED);
    mesh.computeBoundingSphere();
    return mesh;
  });
  return groves;
}
