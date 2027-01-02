/** Chair lifts up the mountain. They all go over the road somewhere. */
// @ts-types="@types/three"
import * as THREE from "three";
import { edgesAt, landHeight, PASS, passHeightAt } from "../shared/mountain.ts";
import { Boxes, type Place } from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import { HATS, painted, penguinParts } from "./pistes.ts";
import { NOT_REFLECTED } from "./scene.ts";
import { LIFTS } from "./ski_map.ts";

/** From one pylon to the next, more or less. */
const PYLON_GAP = 27;
const CLOSEST = 9;
/** The cables are this far above the ground at least, and above the road. */
const OVER_LAND = 7.5;
const OVER_ROAD = 9.4;
const AT_PYLON = 9;
const AT_STATION = 4.2;
/** From the middle to either cable. */
const HALF = 2;
const CHAIR_GAP = 13;
const SPEED = 3.2;

const STEEL = 0x56656f;
const DARK = 0x2a3137;
const SIGNAL = 0xd8362c;
const SNOW = 0xf3f8fb;
const WOOD = 0x6b4a33;
const WARM = 0xffd58a;

interface Lift {
  /** Where the cable is, above the middle of each pylon. */
  tops: THREE.Vector3[];
  /** How far along it each of those is. */
  on: number[];
  length: number;
  heading: number;
}

/** How high the ground is, or the road, and how far over that cables go. */
function clearOver(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  const isRoad = aside > -left.to - 1 && aside < right.to + 1;
  return isRoad
    ? passHeightAt({ progress, aside }) + OVER_ROAD
    : landHeight(x, z) + OVER_LAND;
}
/** Whether a pylon can stand there. */
function isFree(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  return aside < -left.to - 4 || aside > right.to + 2.5;
}

function plan({ from: [ax, az], to: [bx, bz] }: typeof LIFTS[number]): Lift {
  const flat = Math.hypot(bx - ax, bz - az);
  const at = (on: number) => ({
    x: ax + (bx - ax) * on / flat,
    z: az + (bz - az) * on / flat,
  });
  const even = Math.round(flat / PYLON_GAP);
  const spots = [0];
  for (let i = 1; i < even; i++) {
    // Out of the road, whichever way that's nearer.
    const near = Array.from({ length: 2 * flat }, (_, n) => n / 2)
      .filter((on) => isFree(at(on).x, at(on).z));
    const middle = i * flat / even;
    const on = near.reduce((a, b) =>
      Math.abs(b - middle) < Math.abs(a - middle) ? b : a
    );
    if (on > spots.at(-1)! + CLOSEST && on < flat - CLOSEST) spots.push(on);
  }
  spots.push(flat);
  const count = spots.length - 1;
  const tops = spots.map((on, i) => {
    const { x, z } = at(on);
    const up = i === 0 || i === count ? AT_STATION : AT_PYLON;
    return new THREE.Vector3(x, landHeight(x, z) + up, z);
  });
  // Raise whatever holds up a stretch of cable that's too low.
  for (let round = 0; round < 40; round++) {
    for (let i = 1; i <= count; i++) {
      for (let t = 0.15; t < 0.9; t += 0.1) {
        const { x, z } = at(spots[i - 1] + (spots[i] - spots[i - 1]) * t);
        const y = tops[i - 1].y + (tops[i].y - tops[i - 1].y) * t;
        const isEnd = (n: number) => n === 0 || n === count;
        // Near the stations it may come down.
        const room = Math.min(t + i - 1, count - i + 1 - t) < 1 ? 3 : 0;
        const low = clearOver(x, z) - room - y;
        if (low <= 0) continue;
        if (!isEnd(i - 1)) tops[i - 1].y += low * (1 - t);
        if (!isEnd(i)) tops[i].y += low * t;
      }
    }
  }
  const on = [0];
  for (let i = 1; i <= count; i++) {
    on.push(on[i - 1] + tops[i].distanceTo(tops[i - 1]));
  }
  const heading = Math.atan2(bx - ax, bz - az);
  return { tops, on, length: on[count], heading };
}
const lifts = LIFTS.map(plan);

/** Whether something there would be in the way of a lift. */
export const isUnderLift = (x: number, z: number, margin: number) =>
  LIFTS.some(({ from: [ax, az], to: [bx, bz] }) => {
    const length = Math.hypot(bx - ax, bz - az);
    const [sin, cos] = [(bx - ax) / length, (bz - az) / length];
    const on = (x - ax) * sin + (z - az) * cos;
    const aside = (x - ax) * cos - (z - az) * sin;
    return Math.abs(aside) < margin && on > -margin - 4 &&
      on < length + margin + 4;
  });

/** Chairs for two, hanging below where they hold on to the cable. */
function chair(riders: number[]) {
  const box = (...size: Place) => new THREE.BoxGeometry(...size);
  return painted([
    [box(0.12, 0.2, 0.5), DARK, [0, 0, 0]],
    [box(0.09, 2, 0.09), STEEL, [0, -1, -0.1]],
    [box(1.9, 0.09, 0.09), STEEL, [0, -2, -0.1]],
    ...[-0.9, 0.9].map((x) =>
      [box(0.08, 1.1, 0.08), STEEL, [x, -2.5, -0.1]] as [
        THREE.BufferGeometry,
        number,
        Place,
      ]
    ),
    [box(1.9, 0.14, 0.75), SIGNAL, [0, -3.05, 0.25]],
    [box(1.9, 0.75, 0.12), SIGNAL, [0, -2.65, -0.12]],
    [box(1.9, 0.06, 0.06), STEEL, [0, -2.5, 0.75]],
    ...riders.flatMap((hat, i) =>
      penguinParts(hat, [(i - (riders.length - 1) / 2) * 0.95, -3.2, 0.25])
    ),
  ]);
}

interface Chair {
  lift: Lift;
  from: number;
  way: 1 | -1;
  mesh: THREE.InstancedMesh;
  index: number;
}
let chairs: Chair[] = [];
const object = new THREE.Object3D();

/** For every frame, in seconds. */
export function updateLifts(now: number) {
  for (const { lift, from, way, mesh, index } of chairs) {
    const { tops, on, length, heading } = lift;
    const gone = (from + now * SPEED) % length;
    const at = way > 0 ? gone : length - gone;
    let i = 1;
    while (i < on.length - 1 && on[i] < at) i++;
    const part = (at - on[i - 1]) / (on[i] - on[i - 1]);
    object.position.lerpVectors(tops[i - 1], tops[i], part);
    // They go up on the right, and come down on the other side.
    object.position.x -= Math.cos(heading) * HALF * way;
    object.position.z += Math.sin(heading) * HALF * way;
    object.rotation.set(
      0.05 * Math.sin(now * 1.3 + index),
      heading + (way > 0 ? 0 : Math.PI),
      0,
      "YXZ",
    );
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Where the cable goes round a big wheel, with a hut over it. */
function addStation(
  solid: Boxes,
  glow: Boxes,
  lift: Lift,
  end: THREE.Vector3,
  way: number,
) {
  const { heading } = lift;
  const [sin, cos] = [Math.sin(heading) * way, Math.cos(heading) * way];
  const ground = end.y - AT_STATION;
  const at = (along: number, up: number, aside = 0): Place => [
    end.x + sin * along - cos * aside,
    ground + up,
    end.z + cos * along + sin * aside,
  ];
  const turn = { heading };
  // It stands on a level floor, whatever the slope.
  solid.add([8, 7, 10], at(-2, -3.3), 0x7f8588, turn);
  for (const aside of [-3.4, 3.4]) {
    for (const along of [-6, 2]) {
      solid.add([0.4, 5.4, 0.4], at(along, 2.7, aside), WOOD, turn);
    }
  }
  solid.add([7.4, 3.2, 3], at(-5.2, 1.6), WOOD, turn);
  glow.add([5, 1.2, 0.1], at(-3.66, 2), WARM, turn);
  for (const aside of [-1, 1]) {
    const roll = { heading, roll: aside * 0.3 * way };
    solid.add([5, 0.25, 11], at(-2, 5.9, aside * 2.2), DARK, roll);
    solid.add([4.9, 0.35, 10.8], at(-2, 6.2, aside * 2.2), SNOW, roll);
  }
  for (let i = 0; i < 8; i++) {
    const spoke = { heading: heading + i * Math.PI / 8 };
    solid.add([0.35, 0.25, 2 * HALF + 0.3], at(0, AT_STATION), SIGNAL, spoke);
  }
  solid.add([0.8, AT_STATION, 0.8], at(0, AT_STATION / 2), STEEL, turn);
}

export function buildLifts(solid: Boxes, glow: Boxes) {
  for (const lift of lifts) {
    const { tops, heading } = lift;
    const last = tops.length - 1;
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    const beside = (
      { x, y, z }: THREE.Vector3,
      aside: number,
      up = 0,
    ): Place => [x - cos * aside, y + up, z + sin * aside];
    tops.forEach((top, i) => {
      if (i > 0) {
        for (const aside of [-HALF, HALF]) {
          const [a, b] = [beside(tops[i - 1], aside), beside(top, aside)];
          solid.beam(a, b, 0.09, DARK);
        }
      }
      if (i === 0 || i === last) return;
      const ground = landHeight(top.x, top.z) - 1.5;
      const high = top.y + 0.5 - ground;
      solid.add([0.75, high, 0.75], [top.x, ground + high / 2, top.z], STEEL, {
        heading,
      });
      solid.add([2 * HALF + 1, 0.35, 0.5], beside(top, 0, 0.45), SIGNAL, {
        heading,
      });
      solid.add([2 * HALF + 1, 0.14, 0.55], beside(top, 0, 0.7), SNOW, {
        heading,
      });
      // The wheels that the cables run over.
      for (const aside of [-HALF, HALF]) {
        solid.add([0.2, 0.3, 2.2], beside(top, aside, 0.15), DARK, { heading });
      }
      glow.add([0.25, 0.25, 0.25], beside(top, 0, 1), 0xff5a3c);
    });
    addStation(solid, glow, lift, tops[0], 1);
    addStation(solid, glow, lift, tops[last], -1);
  }

  const all = lifts.flatMap((lift) => {
    const count = Math.round(lift.length / CHAIR_GAP);
    return ([1, -1] as const).flatMap((way) =>
      Array.from({ length: count }, (_, i) => ({
        ...{ lift, way, from: i * lift.length / count },
      }))
    );
  });
  // Full on the way up, mostly, and empty on the way down.
  const kinds = [[], [HATS[0], HATS[1]], [HATS[2]], [HATS[3], HATS[2]]];
  const kindOf = (way: number, i: number) => way < 0 ? 0 : (i * 5 + 1) % 4;
  const material = seeThrough(
    new THREE.MeshLambertMaterial({ vertexColors: true }),
  );
  chairs = [];
  return kinds.map((riders, kind) => {
    const mine = all.filter(({ way }, i) => kindOf(way, i) === kind);
    const mesh = new THREE.InstancedMesh(chair(riders), material, mine.length);
    mine.forEach((c, index) => chairs.push({ ...c, mesh, index }));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  });
}
