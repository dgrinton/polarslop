/** The snow plough parked on the mountain road. See shared/mountain.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import { BLADE, PASS, passPlace, PLOUGH, TRUCK } from "../shared/mountain.ts";
import { Kit } from "./kit.ts";
import { NOT_REFLECTED } from "./scene.ts";

const ORANGE = 0xe8722a;
const YELLOW = 0xf0b429;
const RED = 0xc8352b;
const DARK = 0x23282d;
const STEEL = 0x8b959c;
const SNOW = 0xf3f8fb;
const GLASS = 0x2b3a46;
const AMBER = 0xc98a2a;

/** The blade from the ground up: how far its curve is set back, and how high. */
const CURVE: [back: number, up: number][] = [
  [0, 0.05],
  [0.5, 0.45],
  [0.75, 1.1],
  [0.7, 1.9],
  [0.3, 2.6],
  [-0.1, BLADE.height],
];
/** Each half has this many stripes. */
const STRIPES = 5;

// Here +z is the way the road goes, so it faces -z, and +x is to the left.

/** One half of the blade, from the tip to its end, curved like a wave. */
function addHalf(kit: Kit, side: 1 | -1, end: number) {
  const tip = new THREE.Vector3(0, 0, -BLADE.tip);
  const far = new THREE.Vector3(side * BLADE.half, 0, -end);
  // Straight back from its face.
  const back = new THREE.Vector3(far.z - tip.z, 0, tip.x - far.x)
    .normalize().multiplyScalar(far.z > tip.z ? -side : side);
  const at = (along: number, [set, up]: [number, number], deep = 0) =>
    tip.clone().lerp(far, along).addScaledVector(back, set * along + deep)
      .setY(up * (0.72 + 0.28 * along));
  for (let i = 0; i < STRIPES; i++) {
    const [a, b] = [i / STRIPES, (i + 1) / STRIPES];
    const points: number[] = [];
    const quad = (...four: THREE.Vector3[]) => {
      // Both ways round, as it can be seen from behind too.
      for (const n of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) {
        points.push(...four[n].toArray());
      }
    };
    for (let row = 1; row < CURVE.length; row++) {
      const [low, high] = [CURVE[row - 1], CURVE[row]];
      quad(at(a, low), at(b, low), at(b, high), at(a, high));
      quad(
        at(a, low, 0.1),
        at(b, low, 0.1),
        at(b, high, 0.1),
        at(a, high, 0.1),
      );
    }
    const top = CURVE[CURVE.length - 1];
    quad(at(a, top), at(b, top), at(b, top, 0.1), at(a, top, 0.1));
    const count = points.length / 3;
    const geometry = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
      .setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2),
      );
    geometry.computeVertexNormals();
    kit.add(geometry, i % 2 ? (side > 0 ? DARK : RED) : YELLOW);
  }
}

function addWheel(kit: Kit, x: number, z: number) {
  const tyre = new THREE.CylinderGeometry(0.62, 0.62, 0.5, 14)
    .rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.28, 0.28, 0.54, 8)
    .rotateZ(Math.PI / 2);
  kit.add(tyre, DARK, [x, 0.62, z]);
  kit.add(hub, STEEL, [x, 0.62, z]);
}

function buildTruck(kit: Kit) {
  const { half, back } = TRUCK;
  const wide = 2 * half - 0.3;
  kit.box([wide * 0.6, 0.35, back + 2.6], DARK, [0, 0.95, (back - 2.6) / 2]);
  for (const x of [-half + 0.25, half - 0.25]) {
    for (const z of [-1.2, 2.5, 4]) addWheel(kit, x, z);
  }
  // What holds the blade.
  for (const x of [-0.7, 0.7]) {
    kit.beam([x, 0.9, -2.2], [x * 0.5, 0.8, -BLADE.tip + 1.6], 0.22, STEEL);
  }
  kit.beam([0, 1.9, -2.2], [0, 2, -BLADE.tip + 1.5], 0.16, STEEL);
  // The cab, with nobody in it, and its bonnet.
  kit.box([wide, 0.95, 1], ORANGE, [0, 1.6, -1.8]);
  kit.box([wide * 0.7, 0.55, 0.1], DARK, [0, 1.6, -2.32]);
  kit.box([wide, 2.1, 1.5], ORANGE, [0, 2.2, -0.6]);
  kit.box([wide - 0.3, 0.8, 0.1], GLASS, [0, 2.7, -1.37]);
  for (const x of [-wide / 2, wide / 2]) {
    kit.box([0.08, 0.75, 1], GLASS, [x, 2.7, -0.6]);
    kit.box([0.12, 0.6, 0.3], DARK, [x * 1.18, 2.6, -1.3]);
    kit.box([0.35, 0.28, 0.1], 0xd8d3c0, [x * 0.75, 1.5, -2.33]);
  }
  kit.box([wide, 0.2, 1.5], SNOW, [0, 3.35, -0.6]);
  // The lamps on the roof are off.
  for (const x of [-0.8, 0.8]) {
    kit.add(
      new THREE.CylinderGeometry(0.13, 0.15, 0.3, 8),
      AMBER,
      [x, 3.58, -0.6],
    );
  }
  kit.box([0.16, 1.6, 0.16], STEEL, [half - 0.35, 2.7, 0.35]);
  // Grit in the back, with snow on it.
  const [from, long] = [0.55, back - 0.6];
  const middle = from + long / 2;
  kit.box([wide, 0.2, long], DARK, [0, 1.25, middle]);
  for (const x of [-wide / 2, wide / 2]) {
    kit.box([0.12, 1.3, long], ORANGE, [x, 1.95, middle]);
    for (let z = from + 0.4; z < from + long; z += 0.95) {
      kit.box([0.2, 1.3, 0.12], 0xc75d1e, [x, 1.95, z]);
    }
  }
  for (const z of [from, from + long]) {
    kit.box([wide, 1.3, 0.12], ORANGE, [0, 1.95, z]);
  }
  kit.add(
    new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2)
      .scale(wide / 2 - 0.1, 0.75, long / 2 - 0.1),
    SNOW,
    [0, 2.35, middle],
  );
  for (const x of [-1, 1]) {
    kit.box([0.3, 0.2, 0.08], RED, [x, 1.4, from + long + 0.08]);
  }
}

export function buildSnowPlough() {
  const kit = new Kit();
  addHalf(kit, 1, BLADE.left);
  addHalf(kit, -1, BLADE.right);
  buildTruck(kit);
  const group = kit.build();
  const { at, aside } = PLOUGH;
  const { heading, slope } = PASS.at(at);
  const { x, y, z } = passPlace({ progress: at, aside });
  group.position.set(x, y, z);
  group.rotation.set(-Math.atan(slope), heading, 0, "YXZ");
  group.traverse((object) => object.layers.set(NOT_REFLECTED));
  return group;
}
