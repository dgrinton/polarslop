/** The ski lodge at the hairpin. Where it stops cars is in shared/mountain.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import { rightOf } from "../shared/guide.ts";
import { edgesAt, LODGE, PASS } from "../shared/mountain.ts";
import type { Position } from "./car_parts.ts";
import { HULL, Kit } from "./kit.ts";
import { NOT_REFLECTED } from "./scene.ts";

const LOGS = 0x6b4a33;
const DARK_LOGS = 0x4a3325;
const STONE = 0x7f8588;
const TILES = 0x3a4047;
const SNOW = 0xf3f8fb;
const WARM = 0xffd58a;
const UNLIT = 0x33424e;
const FRAME = 0xe9e2d2;
const DOOR = 0x9b3a2c;
const SKIS = [0xc9382b, 0x2d6d9e, 0xe0a423];

/** Each wing: along the road, and how far it reaches out over the drop. */
const WIDE = 9.8;
const DEEP = 7.5;
/** Its foot is stone up to here, and goes down this far to meet the slope. */
const FOOT = 0.8;
const FOOTING = 10.5;
/** On the side of the valley it has this many more floors, this high. */
const FLOORS_BELOW = 3;
const FLOOR = 2.6;
/** How far the roof sticks out, and how thick the snow on it is. */
const EAVES = 0.9;
const SNOW_DEPTH = 0.38;
const RISE = 2.9;
/** The one in the middle has its steep gable towards the road. */
const GABLE_RISE = 5.4;

// Here +x is towards the road, with the front of the building at 0, and z goes
// along it.

/** A roof with its ridge along z, or towards the road. */
export function addRoof(
  kit: Kit,
  [across, rise, length]: Position,
  at: Position,
  isFacing: boolean,
) {
  const shape = (wide: number, high: number) =>
    new THREE.Shape([
      new THREE.Vector2(-wide / 2, 0),
      new THREE.Vector2(wide / 2, 0),
      new THREE.Vector2(0, high),
    ]);
  const roof = (wide: number, high: number, long: number) => {
    const g = new THREE.ExtrudeGeometry(shape(wide, high), {
      depth: long,
      bevelEnabled: false,
    }).translate(0, 0, -long / 2);
    return isFacing ? g.rotateY(Math.PI / 2) : g;
  };
  const [x, y, z] = at;
  kit.add(roof(across, rise, length), TILES, at);
  kit.add(roof(across - 0.3, rise - 0.05, length - 0.35), SNOW, [
    x,
    y + SNOW_DEPTH,
    z,
  ]);
}

/** On the front, with a frame round it and a bar across. */
function addWindow(
  kit: Kit,
  y: number,
  z: number,
  [high, wide]: [number, number],
  isLit: boolean,
) {
  kit.box([0.1, high + 0.24, wide + 0.24], FRAME, [0.02, y, z]);
  kit.box([0.1, high, wide], isLit ? WARM : UNLIT, [0.06, y, z], { isLit });
  kit.box([0.1, 0.07, wide], FRAME, [0.09, y, z]);
  kit.box([0.1, high, 0.07], FRAME, [0.09, y, z]);
  // Snow on the sill.
  kit.box([0.3, 0.1, wide + 0.3], SNOW, [0.15, y - high / 2 - 0.12, z]);
}

function addWalls(kit: Kit, height: number, wide: number) {
  kit.box([DEEP + 0.3, FOOT + FOOTING, wide + 0.1], STONE, [
    -DEEP / 2,
    (FOOT - FOOTING) / 2,
    0,
  ]);
  // Further down it's of wood again, with windows all round.
  const below = FLOORS_BELOW * FLOOR;
  kit.box([DEEP + 0.4, below, wide + 0.2], LOGS, [
    ...[-DEEP / 2 - 0.1, -0.3 - below / 2, 0] as const,
  ], { surface: "planks" });
  const back = -DEEP - 0.3;
  const end = wide / 2 + 0.1;
  for (let floor = 0; floor < FLOORS_BELOW; floor++) {
    const y = -0.3 - (floor + 0.5) * FLOOR;
    kit.box([DEEP + 0.5, 0.16, wide + 0.3], DARK_LOGS, [
      ...[-DEEP / 2 - 0.1, y - FLOOR / 2, 0] as const,
    ]);
    [-3.3, -1.1, 1.1, 3.3].forEach((z, i) => {
      const isLit = (i + floor + Math.round(height)) % 3 > 0;
      kit.box([0.1, 1.4, 1.4], FRAME, [back - 0.02, y, z]);
      kit.box([0.1, 1.2, 1.2], isLit ? WARM : UNLIT, [back - 0.06, y, z], {
        isLit,
      });
    });
    for (const way of [-1, 1]) {
      [-5.6, -2.2].forEach((x, i) => {
        const isLit = (i + floor) % 2 > 0;
        kit.box([1.4, 1.4, 0.1], FRAME, [x, y, way * (end + 0.02)]);
        kit.box([1.2, 1.2, 0.1], isLit ? WARM : UNLIT, [
          ...[x, y, way * (end + 0.06)] as const,
        ], { isLit });
      });
    }
  }
  const rows = Math.round((height - FOOT) / 0.45);
  for (let row = 0; row < rows; row++) {
    const high = (height - FOOT) / rows;
    // Logs, one on top of the other.
    kit.box([DEEP - (row % 2) * 0.1, high, wide], row % 2 ? DARK_LOGS : LOGS, [
      -DEEP / 2,
      FOOT + (row + 0.5) * high,
      0,
    ]);
  }
}

/** Little lamps in a row under the edge of the roof. */
function addLights(kit: Kit, y: number, x: number) {
  for (let z = -WIDE / 2 + 0.6; z < WIDE / 2; z += 1.2) {
    kit.box([0.14, 0.14, 0.14], WARM, [x, y, z], { isLit: true });
  }
}

function buildWing(kit: Kit, height: number, index: number) {
  addWalls(kit, height, WIDE);
  addRoof(
    kit,
    [DEEP + 2 * EAVES, RISE, WIDE + 0.3],
    [-DEEP / 2, height, 0],
    false,
  );
  [-3.3, -1.1, 1.1, 3.3].forEach((z, i) =>
    addWindow(kit, 2.1, z, [1.15, 1.3], (i + index) % 3 !== 0)
  );
  addLights(kit, height - 0.15, EAVES - 0.1);
  if (index !== 1) return;
  // A chimney.
  const top = height + RISE + 1.5;
  kit.box([1.3, top, 1.5], STONE, [-DEEP / 2 - 1.2, top / 2, -2]);
  kit.box([1.6, 0.3, 1.8], SNOW, [-DEEP / 2 - 1.2, top + 0.1, -2]);
}

function buildMiddle(kit: Kit, height: number) {
  addWalls(kit, height, WIDE);
  addRoof(
    kit,
    [WIDE + 2 * EAVES, GABLE_RISE, DEEP + 2 * EAVES],
    [-DEEP / 2, height, 0],
    true,
  );
  // Glass all the way up the gable, with beams in front of it.
  const front = EAVES + 0.06;
  const pane = (wide: number, high: number) =>
    new THREE.ExtrudeGeometry(
      new THREE.Shape([
        new THREE.Vector2(-wide / 2, 0),
        new THREE.Vector2(wide / 2, 0),
        new THREE.Vector2(0, high),
      ]),
      { depth: 0.05, bevelEnabled: false },
    ).rotateY(Math.PI / 2);
  kit.add(pane(6.4, 3.6), WARM, [front - 0.03, height + 0.45, 0], {
    isLit: true,
  });
  for (const z of [-1.6, 0, 1.6]) {
    const high = 3.6 * (1 - Math.abs(z) / 3.2);
    kit.box([0.12, high, 0.14], DARK_LOGS, [
      front + 0.03,
      height + 0.45 + high / 2,
      z,
    ]);
  }
  kit.box([0.12, 0.16, 6.4], DARK_LOGS, [front + 0.03, height + 0.45, 0]);
  for (const way of [-1, 1]) {
    kit.beam(
      [front + 0.05, height + 0.1, way * (WIDE / 2 + EAVES - 0.1)],
      [front + 0.05, height + GABLE_RISE, 0],
      0.26,
      LOGS,
    );
    // The posts that hold it up.
    kit.box([0.3, height, 0.3], LOGS, [0.1, height / 2, way * 4.5]);
  }
  for (const z of [-3.1, 3.1]) {
    addWindow(kit, 2.1, z, [1.3, 1.5], true);
    addWindow(kit, 4.8, z, [1.2, 1.5], z < 0);
  }
  addWindow(kit, 4.8, 0, [1.2, 1.5], true);
  kit.box([0.12, 2.5, 2.1], FRAME, [0.02, 1.25, 0]);
  kit.box([0.12, 2.3, 1.8], DOOR, [0.07, 1.15, 0]);
  kit.box([0.14, 2.3, 0.06], DARK_LOGS, [0.09, 1.15, 0]);
  // The same firm as the ship.
  kit.box([0.1, 0.85, 3.4], HULL, [0.14, 3.35, 0], { surface: "name" });
  kit.box([0.3, 0.12, 3.6], SNOW, [0.12, 3.84, 0]);
  addLights(kit, height + 0.2, front + 0.1);
  // Skis that someone left by the door.
  SKIS.forEach((color, i) => {
    for (const side of [0, 0.14]) {
      kit.box([0.06, 1.9, 0.1], color, [0.16, 0.95, 1.45 + i * 0.36 + side]);
    }
  });
}

export function buildLodge() {
  return LODGE.map(({ progress, height }, i) => {
    const kit = new Kit();
    if (i === (LODGE.length - 1) / 2) buildMiddle(kit, height);
    else buildWing(kit, height, i);
    const { x, y, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    // So that nobody drives into the front before it stops them.
    const aside = edgesAt(progress).right.to + 0.15;
    const group = kit.build();
    group.position.set(x + right.x * aside, y, z + right.z * aside);
    group.rotation.y = heading;
    group.traverse((object) => object.layers.set(NOT_REFLECTED));
    return group;
  });
}
