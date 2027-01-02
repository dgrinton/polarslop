/** Snow piled up against the walls, that cars kick up. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { axesOf } from "../shared/body.ts";
import {
  isOverRoad,
  isStanding,
  type Segment,
  type Standing,
  WALLS,
} from "../shared/track.ts";
import { Pacer, powder, spread } from "./particles.ts";
import { lampLit } from "./night.ts";
import type { Prediction } from "./prediction.ts";
import { wharf } from "./scene.ts";

/** Against the wall, and how far out from it. Both vary along the way. */
const HEIGHT = 0.65;
const WIDTH = 1.9;
/** Banks slope down to nothing over this far, at corners they can't fill... */
const TAPER = 1.6;
/** ...and at ones where they meet the next wall. */
const CORNER_TAPER = 0.3;
/** Between points of the shape: along the wall, and as parts of the width. */
const STEP = 0.4;
const ACROSS = [0, 0.15, 0.35, 0.6, 0.8, 1];

/** Puffs for each metre that each corner of a car moves through deep snow. */
const PUFFS_PER_METRE = 14;
/** Driving slower than this doesn't kick up anything. */
const MIN_SPEED = 2;
/** Puffs start with up to this much of the car's speed. */
const DRAGGED_ALONG = 0.6;
/** Upwards, for each metre per second of the car, up to a limit. */
const KICK = 0.3;
const MAX_KICK = 6;
/** Corners of the car, from its middle. */
const CORNERS = [-1.5, 1.5].flatMap((z) => [-0.9, 0.9].map((x) => ({ x, z })));

const WHITE = new THREE.Color(0xffffff);
const SHADED = new THREE.Color(0xdceaf5);

type Bank = ReturnType<typeof createBank>;

function createBank({ x1, z1, x2, z2 }: Segment, seed: number) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const dx = (x2 - x1) / length;
  const dz = (z2 - z1) / length;
  // Snow lies on the side of the wall where the road is.
  const middle = { x: (x1 + x2) / 2, z: (z1 + z2) / 2 };
  const side = isOverRoad(middle.x + dz * 0.1, middle.z - dx * 0.1) ? 1 : -1;
  const place = (along: number, out: number) => ({
    x: x1 + dx * along + dz * side * out,
    z: z1 + dz * along - dx * side * out,
  });
  const taperAt = (along: number) => {
    const { x, z } = place(along, 0.1);
    return isOverRoad(x, z) ? TAPER : CORNER_TAPER;
  };
  const tapers = [taperAt(-0.1), taperAt(length + 0.1)];

  /** Between about 0.65 and 1, wandering along the wall. */
  const lumps = (along: number) =>
    0.82 + 0.1 * Math.sin(along * 0.9 + seed * 2) +
    0.08 * Math.sin(along * 2.3 + seed * 5);
  const fullness = (along: number) => {
    const end = Math.min(1, along / tapers[0], (length - along) / tapers[1]);
    return end <= 0 ? 0 : Math.sqrt(end) * lumps(along);
  };
  const widthAt = (along: number) => WIDTH * fullness(along);
  /** How deep the snow is, for a part of the way across it. */
  const depth = (along: number, part: number) =>
    HEIGHT * fullness(along + part) * (1 - part) ** 1.5;

  return {
    length,
    place,
    widthAt,
    depth,
    /** How deep it is at a place on the road. */
    depthAt(x: number, z: number) {
      const along = (x - x1) * dx + (z - z1) * dz;
      const out = ((x - x1) * dz - (z - z1) * dx) * side;
      const width = widthAt(along);
      return out < 0 || out >= width ? 0 : depth(along, out / width);
    },
  };
}

const material = lampLit(
  new THREE.MeshStandardMaterial({ color: 0xf6faff, roughness: 1 }),
);

function buildBank({ length, place, widthAt, depth }: Bank) {
  const rows = Math.ceil(length / STEP) + 1;
  const points: number[] = [];
  const faces: number[] = [];
  for (let row = 0; row < rows; row++) {
    const along = length * row / (rows - 1);
    ACROSS.forEach((part, i) => {
      const { x, z } = place(along, part * widthAt(along));
      points.push(x, depth(along, part), z);
      if (row === 0 || i === 0) return;
      const here = row * ACROSS.length + i;
      const before = here - ACROSS.length;
      faces.push(before - 1, before, here - 1, here - 1, before, here);
    });
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setIndex(faces);
  geometry.computeVertexNormals();
  // Whichever way round the wall was drawn, the snow faces up.
  if (geometry.getAttribute("normal").getY(ACROSS.length + 1) < 0) {
    geometry.setIndex(faces.reverse());
    geometry.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  wharf.add(mesh);
  return mesh;
}

const banks = WALLS.map(createBank);
const meshes = banks.map(buildBank);

/** Snow only stays where there's a wall behind it. */
export function showBanks(standing: Standing) {
  meshes.forEach((mesh, i) => mesh.visible = isStanding(standing, i));
}

const pacer = new Pacer();

/** Throw up snow wherever a car is ploughing through a bank. */
export function emitPowder(game: Prediction, alpha: number, dt: number) {
  const standing = banks.filter((_, i) => isStanding(game.world.walls, i));
  for (const { id, car } of game.racers) {
    const speed = Math.hypot(car.vx, car.vz);
    if (speed < MIN_SPEED) continue;
    const pose = game.pose(id, alpha);
    const [left, , front] = axesOf(pose);
    CORNERS.forEach((corner, i) => {
      const from = (axis: 0 | 1 | 2) =>
        pose.size * (left[axis] * corner.x + front[axis] * corner.z);
      const x = pose.x + from(0);
      const z = pose.z + from(2);
      const deep = Math.max(0, ...standing.map((b) => b.depthAt(x, z)));
      const bottom = pose.y + from(1);
      if (deep === 0 || bottom > deep || bottom < -1) return;
      const thick = Math.min(1, 0.3 + deep / HEIGHT);
      const amount = PUFFS_PER_METRE * speed * dt * thick;
      const key = id * CORNERS.length + i;
      for (let due = pacer.due(key, amount); due > 0; due--) {
        const dragged = DRAGGED_ALONG * Math.random();
        powder.add({
          x: x + spread(0.6),
          y: deep / 2,
          z: z + spread(0.6),
          vx: car.vx * dragged + spread(4),
          vy: Math.min(MAX_KICK, speed * KICK) * (0.4 + Math.random() * 0.6),
          vz: car.vz * dragged + spread(4),
          size: 0.5 + Math.random() * 0.8,
          color: WHITE.clone().lerp(SHADED, Math.random()),
        });
      }
    });
  }
}
