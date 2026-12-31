/** The harbour around the road. What's solid, and where, is in wharf.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  ALL_WALLS,
  ARCH_HEIGHT,
  ARCHES,
  CONTAINER_HEIGHT,
  CONTAINER_WIDTH,
  isStanding,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  POST_OFFSET,
  POST_WIDTH,
  RAMP_HEIGHT,
  RAMP_LENGTH,
  SEA_LEVEL,
  type Standing,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_THINGS,
} from "../shared/track.ts";
import {
  BARRIER_HEIGHT,
  BARRIERS,
  type Boat,
  BOATS,
  CARGO,
  CRANES,
  FACTORY,
  ICEBERGS,
  JETTIES,
  JETTY_FLOORS,
  JETTY_WIDTH,
  QUAY,
  SHIP,
  SHIP_BRIDGE,
  SHIP_CARGO,
  type Solid,
  TANKS,
  WALL_SOLIDS,
  WAREHOUSES,
} from "../shared/wharf.ts";
import type { Position } from "./car_parts.ts";
import { HULL, Kit } from "./kit.ts";
import { buildEdgeLine } from "./scene.ts";

const CONTAINERS = [
  0xb8432f,
  0x2d6d9e,
  0xd1862b,
  0x3d7d58,
  0x9aa0a5,
  0x7c3a50,
  0xd9dee1,
  0x27575f,
];
const STEEL = 0x77858f;
const DARK = 0x2a3038;
const CONCRETE = 0xa9b4ba;
const WOOD = 0x8a6f55;
const SNOWY = 0xdfe9ee;
const CRANE_YELLOW = 0xe0a423;
const CRANE_RED = 0xc4452d;
const WARM = 0xffd58a;
const RED = 0xc9382b;
const WHITE = 0xe8edf0;

/** The same every time, so that everyone sees the same harbour. */
let seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const pick = <T>(from: readonly T[]) =>
  from[Math.floor(random() * from.length)];

const middleOf = ({ x1, z1, x2, z2 }: Solid) => ({
  x: (x1 + x2) / 2,
  z: (z1 + z2) / 2,
  wide: x2 - x1,
  long: z2 - z1,
});

/** Fill a box with containers, lengthwise. The top ones have snow on them. */
function stackContainers(kit: Kit, solid: Solid, bottom = 0) {
  const { x, z, wide, long } = middleOf(solid);
  const isAlongX = wide > long;
  const [length, across] = isAlongX ? [wide, long] : [long, wide];
  const inRow = Math.max(1, Math.round(length / 6));
  const rows = Math.max(1, Math.round(across / CONTAINER_WIDTH));
  const high = Math.max(1, Math.round((solid.top - bottom) / CONTAINER_HEIGHT));
  const tall = (solid.top - bottom) / high;
  for (let i = 0; i < inRow; i++) {
    for (let row = 0; row < rows; row++) {
      for (let level = 0; level < high; level++) {
        const along = ((i + 0.5) / inRow - 0.5) * length;
        const aside = ((row + 0.5) / rows - 0.5) * across +
          (random() - 0.5) * 0.08;
        const [dx, dz] = isAlongX ? [along, aside] : [aside, along];
        kit.clad(
          [across / rows - 0.06, tall - 0.04, length / inRow - 0.1],
          pick(CONTAINERS),
          [x + dx, bottom + (level + 0.5) * tall, z + dz],
          { ends: "doors", isAlongX, snow: level === high - 1 ? 0.14 : 0 },
        );
      }
    }
  }
}

/** Legs down to the sea, under the corners and along the edges of a floor. */
function legs(kit: Kit, solid: Solid, top: number, gap = 10) {
  const { x, z, wide, long } = middleOf(solid);
  const along = (length: number) => {
    const inside = Math.max(0, length - 1.4);
    const gaps = Math.max(1, Math.ceil(inside / gap));
    return Array.from(
      { length: gaps + 1 },
      (_, i) => (i / gaps - 0.5) * inside,
    );
  };
  const height = top - SEA_LEVEL;
  for (const dx of along(wide)) {
    for (const dz of along(long)) {
      kit.box([0.7, height, 0.7], 0x5d6b74, [
        x + dx,
        SEA_LEVEL + height / 2,
        z + dz,
      ]);
    }
  }
}

function windows(
  kit: Kit,
  from: Position,
  step: Position,
  count: number,
  size: Position,
) {
  for (let i = 0; i < count; i++) {
    const isLit = random() < 0.65;
    kit.box(size, isLit ? WARM : 0x33424e, [
      from[0] + step[0] * i,
      from[1] + step[1] * i,
      from[2] + step[2] * i,
    ], { isLit });
  }
}

/** Points to the right, from above. Its middle is at the origin. */
const hullShape = (
  length: number,
  width: number,
  isAcross: boolean,
): [x: number, z: number][] => {
  const [l, w] = [length / 2, width / 2];
  const right: [number, number][] = [
    [-l, -w * 0.8],
    [-l * 0.9, -w],
    [l * 0.45, -w],
    [l * 0.8, -w * 0.6],
    [l, 0],
    [l * 0.8, w * 0.6],
    [l * 0.45, w],
    [-l * 0.9, w],
    [-l, w * 0.8],
  ];
  return isAcross ? right : right.map(([x, z]) => [-z, x]);
};

/** A fishing boat, or a tug if it's big. */
function drawBoat(
  kit: Kit,
  { x, z, length, width, isAcross, deck }: Boat,
  color: number,
) {
  const at = (along: number, y: number, aside: number): Position =>
    isAcross ? [x + along, y, z + aside] : [x - aside, y, z + along];
  const size = (long: number, high: number, wide: number): Position =>
    isAcross ? [long, high, wide] : [wide, high, long];
  const hull = hullShape(length, width, isAcross);
  const smaller = (part: number) =>
    hull.map(([a, b]): [number, number] => [a * part, b * part]);
  kit.slab(smaller(0.97), SEA_LEVEL - 0.3, SEA_LEVEL + 0.35, 0x7a2a22, [
    x,
    0,
    z,
  ]);
  kit.slab(hull, SEA_LEVEL + 0.35, deck, color, [x, 0, z]);
  kit.slab(smaller(1.03), deck - 0.05, deck + 0.18, WHITE, [x, 0, z]);
  kit.slab(smaller(0.92), deck + 0.1, deck + 0.22, WOOD, [x, 0, z]);
  // The cabin, with windows all round it.
  const [long, wide] = [length * 0.24, width * 0.6];
  const back = -length * 0.16;
  kit.box(size(long, 2, wide), WHITE, at(back, deck + 1.2, 0));
  kit.box(
    size(long + 0.04, 0.55, wide + 0.04),
    WARM,
    at(back, deck + 1.65, 0),
    { isLit: true },
  );
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1]]) {
    kit.box(
      size(0.16, 0.6, 0.16),
      WHITE,
      at(back + a * long / 2, deck + 1.65, b * wide / 2),
    );
  }
  kit.box(size(long + 0.5, 0.14, wide + 0.4), color, at(back, deck + 2.3, 0));
  kit.box(size(long + 0.3, 0.12, wide + 0.2), SNOWY, at(back, deck + 2.42, 0));
  // Its mast, with rigging to both ends.
  const mast = at(back + long * 0.7, deck + 5.2, 0);
  kit.beam(at(back + long * 0.7, deck, 0), mast, 0.14, STEEL);
  kit.beam(mast, at(length * 0.46, deck + 0.3, 0), 0.04, DARK);
  kit.beam(mast, at(-length * 0.46, deck + 0.3, 0), 0.04, DARK);
  kit.beam(
    at(back + long * 0.7, deck + 1.5, 0),
    at(length * 0.36, deck + 3.4, 0),
    0.1,
    STEEL,
  );
  kit.box([0.2, 0.2, 0.2], 0xff5040, mast, { isLit: true });
  for (let i = 0; i < 3; i++) {
    kit.box(
      size(0.7, 0.6, 0.7),
      pick([0xd1862b, 0x3d7d58, 0x2d6d9e]),
      at(length * (0.1 + 0.09 * i), deck + 0.5, (random() - 0.5) * width / 2),
    );
  }
}

/** Each wall is something different. Its solid part is a box. */
function buildWallThing(solid: Solid, index: number) {
  const kit = new Kit();
  const { kind, height } = WALL_THINGS[index];
  const { x, z, wide, long } = middleOf(solid);
  const floor = () => {
    kit.box([wide, 0.5, long], CONCRETE, [x, -0.28, z]);
    legs(kit, solid, -0.5, 9);
  };
  if (kind === "stack") {
    floor();
    stackContainers(kit, solid);
  } else if (kind === "end-on") {
    floor();
    const inRow = Math.max(1, Math.round(wide / CONTAINER_WIDTH));
    for (let i = 0; i < inRow; i++) {
      kit.clad(
        [wide / inRow - 0.06, height - 0.04, long - 0.06],
        pick(CONTAINERS),
        [x + ((i + 0.5) / inRow - 0.5) * wide, height / 2, z],
        { ends: "doors" },
      );
    }
  } else if (kind === "warehouse") {
    floor();
    drawWarehouse(kit, solid, 0x8c4a3c, z > 0 ? -1 : 1);
  } else {
    drawCoaster(kit, solid, WALL_THINGS[index].overhang ?? 0);
  }
  return kit.build();
}

/** A small cargo ship lying along the end of the road, with its bow at +x. */
function drawCoaster(kit: Kit, solid: Solid, overhang: number) {
  const { x, z, wide, long } = middleOf(solid);
  const out = Math.sign(z);
  const green = 0x2f5a49;
  const top = solid.top;
  const deck = top - 0.35;
  const l = wide / 2;
  const w = long / 2;
  // Straight beside the road, and rounded at both ends.
  const straight = l - overhang + 0.3;
  const outline = (inset: number, bow = 0): [x: number, z: number][] => {
    const side: [number, number][] = [
      [-l + inset, w * 0.55],
      [-l * 0.96 + inset, w * 0.85 - inset],
      [-l * 0.88, w - inset],
      [straight, w - inset],
      [straight + (l - straight) * 0.4, w * 0.8 - inset],
      [straight + (l - straight) * 0.75, w * 0.45 - inset / 2],
      [l - inset - bow, 0],
    ];
    const back = side.slice(0, -1).reverse();
    return [...side, ...back.map(([a, b]): [number, number] => [a, -b])];
  };
  const at: Position = [x, 0, z];
  // The bow leans out over the water.
  kit.slab(outline(0.1, 1.6), SEA_LEVEL - 0.3, SEA_LEVEL + 1.2, 0x7a2a22, at);
  kit.slab(outline(0.05, 1), SEA_LEVEL + 1.2, -2.4, green, at);
  kit.slab(outline(0.02, 0.5), -2.4, 0, green, at);
  kit.slab(outline(0), 0, deck, green, at);
  kit.slab(outline(-0.03), 0.95, 1.15, WHITE, at);
  kit.slab(outline(0.3), deck, deck + 0.05, WOOD, at);
  kit.slab(outline(-0.05), deck, top, WHITE, at, outline(0.2));
  // Tyres along the side, to protect it from the road.
  const side = z - out * (w + 0.1);
  for (let i = 0; i < 7; i++) {
    kit.add(new THREE.TorusGeometry(0.42, 0.16, 8, 14), DARK, [
      x + (i / 6 - 0.5) * (2 * straight - 2.5),
      0.8,
      side,
    ]);
  }

  // At the stern: cabins, with the bridge on top.
  const stern = x - l + 6;
  kit.box([7, 2.5, 5.4], WHITE, [stern, deck + 1.25, z]);
  for (const face of [-1, 1]) {
    windows(
      kit,
      [stern - 2.4, deck + 1.5, z + face * 2.71],
      [1.6, 0, 0],
      4,
      [0.6, 0.6, 0.06],
    );
  }
  kit.box([7.4, 0.16, 5.8], SNOWY, [stern, deck + 2.58, z]);
  const bridge = stern + 1.3;
  kit.box([3.6, 2, 4.4], WHITE, [bridge, deck + 3.6, z]);
  kit.box([3.66, 0.75, 4.46], WARM, [bridge, deck + 3.95, z], { isLit: true });
  for (const a of [-1, -0.33, 0.33, 1]) {
    for (const b of [-1, 1]) {
      kit.box([0.16, 0.8, 0.14], WHITE, [
        bridge + a * 1.77,
        deck + 3.95,
        z + b * 2.19,
      ]);
      kit.box([0.14, 0.8, 0.16], WHITE, [
        bridge + b * 1.79,
        deck + 3.95,
        z + a * 2.16,
      ]);
    }
  }
  kit.box([4.2, 0.2, 5], green, [bridge, deck + 4.7, z]);
  kit.box([4, 0.14, 4.8], SNOWY, [bridge, deck + 4.86, z]);
  const funnel = stern - 2.1;
  kit.add(new THREE.CylinderGeometry(0.7, 0.8, 3, 16), RED, [
    funnel,
    deck + 4.1,
    z,
  ]);
  kit.add(new THREE.CylinderGeometry(0.74, 0.74, 0.6, 16), DARK, [
    funnel,
    deck + 5.7,
    z,
  ]);
  kit.beam(
    [bridge, deck + 4.8, z],
    [bridge, deck + 7.2, z],
    0.12,
    STEEL,
  );
  kit.box([0.1, 0.16, 1.6], WHITE, [bridge, deck + 6.4, z]);

  // Cargo, on both sides of a mast with a derrick.
  const mast = stern + 11.6;
  for (const middle of [mast - 4, mast + 4]) {
    for (const aside of [-1, 1]) {
      kit.clad(
        [CONTAINER_WIDTH - 0.06, CONTAINER_HEIGHT - 0.04, 6],
        pick(CONTAINERS),
        [middle, deck + CONTAINER_HEIGHT / 2, z + aside * CONTAINER_WIDTH / 2],
        { ends: "doors", isAlongX: true },
      );
    }
  }
  const peak: Position = [mast, deck + 7.5, z];
  const tip: Position = [mast + 6.5, deck + 6.6, z];
  kit.beam([mast, deck, z], peak, 0.36, CRANE_YELLOW);
  kit.beam([mast, deck + 3.2, z], tip, 0.24, CRANE_YELLOW);
  kit.beam(peak, tip, 0.06, DARK);
  kit.beam(tip, [tip[0], deck + 3.6, z], 0.06, DARK);
  kit.beam(peak, [bridge + 1.6, deck + 4.8, z], 0.05, DARK);
  kit.beam(peak, [x + l - 0.8, top, z], 0.05, DARK);
  // A winch for the anchor.
  kit.box([1.1, 0.7, 1.6], STEEL, [x + l - 4.2, deck + 0.4, z]);
}

/** Its front, with the doors, is on one side along z. */
function drawWarehouse(kit: Kit, solid: Solid, color: number, front: -1 | 1) {
  const { x, z, wide, long } = middleOf(solid);
  const eaves = solid.top * 0.72;
  const bays = Math.max(1, Math.round(wide / 7));
  for (let i = 0; i < bays; i++) {
    kit.clad(
      [wide / bays, eaves, long],
      color,
      [x + ((i + 0.5) / bays - 0.5) * wide, eaves / 2, z],
      { snow: 0 },
    );
  }
  // A roof that slopes to both sides, with snow on it.
  const gable = new THREE.Shape([
    new THREE.Vector2(-long / 2 - 0.3, 0),
    new THREE.Vector2(long / 2 + 0.3, 0),
    new THREE.Vector2(0, solid.top - eaves),
  ]);
  const roof = (length: number) =>
    new THREE.ExtrudeGeometry(gable, { depth: length, bevelEnabled: false })
      .translate(0, 0, -length / 2).rotateY(Math.PI / 2);
  kit.add(roof(wide), color, [x, eaves, z]);
  kit.add(roof(wide - 0.5), SNOWY, [x, eaves + 0.16, z]);
  const face = z + front * (long / 2 + 0.05);
  for (let i = 0; i < bays; i++) {
    const at = x + ((i + 0.5) / bays - 0.5) * wide;
    kit.box([3.6, 3.1, 0.12], i % 2 ? 0xb9c3c9 : 0xd9a53c, [at, 1.55, face], {
      surface: "shutter",
    });
    kit.box([4, 0.25, 0.7], DARK, [at, 3.3, face + front * 0.3]);
    kit.box([0.5, 0.18, 0.3], WARM, [at, 3.65, face + front * 0.12], {
      isLit: true,
    });
  }
}

/** The same, but turned to face the track across the quay. */
function drawQuayWarehouse(kit: Kit, solid: Solid, color: number) {
  const { x, z, wide, long } = middleOf(solid);
  const eaves = solid.top * 0.7;
  const bays = Math.round(long / 9);
  for (let i = 0; i < bays; i++) {
    kit.clad([wide, eaves, long / bays], color, [
      x,
      eaves / 2,
      z + ((i + 0.5) / bays - 0.5) * long,
    ], { snow: 0 });
  }
  const gable = new THREE.Shape([
    new THREE.Vector2(-wide / 2 - 0.5, 0),
    new THREE.Vector2(wide / 2 + 0.5, 0),
    new THREE.Vector2(0, solid.top - eaves),
  ]);
  const roof = (length: number) =>
    new THREE.ExtrudeGeometry(gable, { depth: length, bevelEnabled: false })
      .translate(0, 0, -length / 2);
  kit.add(roof(long), color, [x, eaves, z]);
  kit.add(roof(long - 0.6), SNOWY, [x, eaves + 0.2, z]);
  const face = solid.x2 + 0.06;
  for (let i = 0; i < bays; i++) {
    const at = z + ((i + 0.5) / bays - 0.5) * long;
    kit.box([0.12, 3.8, 4.6], i % 3 ? 0xaab6bd : 0xc9612f, [face, 1.9, at], {
      surface: "shutter",
    });
    kit.box([1, 0.25, 5.2], DARK, [face + 0.4, 4.1, at]);
    kit.box([0.3, 0.2, 0.6], WARM, [face + 0.15, 4.5, at], { isLit: true });
  }
  windows(
    kit,
    [face, eaves - 0.8, z - long / 2 + 2.5],
    [0, 0, 3],
    Math.floor(long / 3) - 1,
    [0.1, 0.7, 1.7],
  );
}

function drawFactory(kit: Kit) {
  const { x, z, wide, long } = middleOf(FACTORY);
  const eaves = FACTORY.top * 0.68;
  const color = 0x7f6a5e;
  const bays = 6;
  const bay = long / bays;
  for (let i = 0; i < bays; i++) {
    const at = z + ((i + 0.5) / bays - 0.5) * long;
    kit.clad([wide, eaves, bay], color, [x, eaves / 2, at], { snow: 0 });
    // A roof like the teeth of a saw, with glass on the steep sides.
    const tooth = new THREE.Shape([
      new THREE.Vector2(-bay / 2, 0),
      new THREE.Vector2(bay / 2, 0),
      new THREE.Vector2(bay / 2, FACTORY.top - eaves),
    ]);
    kit.add(
      new THREE.ExtrudeGeometry(tooth, { depth: wide, bevelEnabled: false })
        .translate(0, 0, -wide / 2).rotateY(Math.PI / 2),
      SNOWY,
      [x, eaves, at],
    );
    kit.box([wide - 1, FACTORY.top - eaves - 0.8, 0.1], WARM, [
      x,
      (FACTORY.top + eaves) / 2,
      at - bay / 2 - 0.06,
    ], { isLit: true });
    windows(kit, [FACTORY.x2 + 0.05, eaves * 0.62, at - 3], [0, 0, 2], 4, [
      0.1,
      1.6,
      1.3,
    ]);
  }
  for (const [dz, high] of [[-20, 24], [-9, 28], [14, 22]]) {
    const at: Position = [x - 4, high / 2, z + dz];
    kit.add(
      new THREE.CylinderGeometry(1.1, 1.7, high, 16),
      0x9a5a48,
      at,
    );
    for (const y of [high - 1, high - 4]) {
      kit.add(new THREE.CylinderGeometry(1.28, 1.34, 1.2, 16), WHITE, [
        x - 4,
        y,
        z + dz,
      ]);
    }
  }
  // Pipes along the front.
  for (const y of [1.2, 2]) {
    kit.beam(
      [FACTORY.x2 + 1.6, y, FACTORY.z1 + 2],
      [FACTORY.x2 + 1.6, y, FACTORY.z2 - 2],
      0.45,
      y > 1.5 ? 0xb8a13a : STEEL,
    );
  }
}

function drawTank(kit: Kit, solid: Solid) {
  const { x, z, wide } = middleOf(solid);
  const r = wide / 2;
  kit.add(new THREE.CylinderGeometry(r, r, solid.top, 28), 0xc9d2d6, [
    x,
    solid.top / 2,
    z,
  ]);
  kit.add(new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.9, 28), RED, [
    x,
    solid.top - 1.4,
    z,
  ]);
  kit.add(new THREE.ConeGeometry(r + 0.1, 1, 28), SNOWY, [
    x,
    solid.top + 0.5,
    z,
  ]);
}

/** A crane that leans out over the water at the end of a jetty. */
function drawCrane(kit: Kit, solid: Solid, side: number, color: number) {
  const { x, z, wide } = middleOf(solid);
  const w = wide / 2 - 0.2;
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    kit.beam(
      [x + a * w, 0, z + b * w],
      [x + a * w * 0.8, 5, z + b * w * 0.8],
      0.35,
      color,
    );
  }
  for (const b of [1, -1]) {
    kit.beam(
      [x - w, 0.6, z + b * w],
      [x + w * 0.8, 4.6, z + b * w * 0.8],
      0.16,
      color,
    );
    kit.beam(
      [x + w, 0.6, z + b * w],
      [x - w * 0.8, 4.6, z + b * w * 0.8],
      0.16,
      color,
    );
  }
  kit.box([wide, 0.4, wide], DARK, [x, 5.1, z]);
  // The cab, with a weight behind it.
  kit.box([2.6, 2.2, 2], color, [x - side * 0.3, 6.4, z]);
  kit.box([0.1, 1.1, 1.6], WARM, [x + side * 1.02, 6.7, z], { isLit: true });
  kit.box([1.4, 1.5, 2.2], CONCRETE, [x - side * 2.2, 6.2, z]);
  kit.box([2.8, 0.16, 2.2], SNOWY, [x - side * 0.3, 7.58, z]);
  const tip: Position = [x + side * 5, 15, z];
  for (const b of [-0.6, 0.6]) {
    kit.truss(
      [x + side * 0.9, 6.6, z + b],
      [tip[0], tip[1], z + b * 0.3],
      0.8,
      0.14,
      color,
    );
  }
  const top: Position = [x - side * 1, 10.5, z];
  kit.beam([x - side * 1, 7.5, z], top, 0.25, color);
  kit.beam(top, tip, 0.07, DARK);
  kit.beam(top, [x - side * 2.6, 6.9, z], 0.07, DARK);
  kit.beam(tip, [tip[0], 6, z], 0.06, DARK);
  kit.box([0.5, 0.7, 0.5], CRANE_YELLOW, [tip[0], 5.8, z]);
  kit.box([0.3, 0.3, 0.3], 0xff3a28, [tip[0], tip[1] + 1, z], { isLit: true });
}

function drawJetty(kit: Kit, index: number) {
  const floor = JETTY_FLOORS[index];
  const { side, z } = JETTIES[index];
  const { x, wide } = middleOf(floor);
  const pieces = Math.max(1, Math.round(wide / 8));
  for (let i = 0; i < pieces; i++) {
    kit.box([wide / pieces, 0.4, JETTY_WIDTH], 0xb9a48c, [
      floor.x1 + (i + 0.5) * wide / pieces,
      -0.2,
      z,
    ], { surface: "planks" });
  }
  for (const edge of [-1, 1]) {
    const at = z + edge * (JETTY_WIDTH / 2 - 0.15);
    kit.box([wide, 0.6, 0.35], 0x5e4c3c, [x, -0.5, at]);
    kit.box([wide, 0.22, 0.3], SNOWY, [x, 0.1, at]);
    for (let dx = 4; dx < wide - 1; dx += 7) {
      const bollard = floor.x1 + dx;
      kit.add(new THREE.CylinderGeometry(0.2, 0.26, 0.6, 10), DARK, [
        bollard,
        0.4,
        z + edge * (JETTY_WIDTH / 2 - 0.55),
      ]);
      kit.add(new THREE.TorusGeometry(0.45, 0.17, 7, 12), DARK, [
        bollard,
        -1,
        z + edge * (JETTY_WIDTH / 2 + 0.12),
      ]);
    }
  }
  legs(kit, floor, -0.4, 7);
  // Striped, so that it can be seen from far away.
  const barrier = middleOf(BARRIERS[index]);
  for (let i = 0; i < 6; i++) {
    kit.box(
      [barrier.wide, BARRIER_HEIGHT, barrier.long / 6],
      i % 2 ? 0xd4402f : WHITE,
      [barrier.x, BARRIER_HEIGHT / 2, z + (i - 2.5) * barrier.long / 6],
    );
  }
  for (const edge of [-1, 1]) {
    lamp(
      kit,
      side * (TURN_RADIUS + TRACK_HALF_WIDTH + 1),
      z + edge * (JETTY_WIDTH / 2 - 0.3),
      -side,
    );
  }
}

/** A street light, reaching out one way along x. */
function lamp(kit: Kit, x: number, z: number, way: number) {
  kit.beam([x, 0, z], [x, 5, z], 0.16, STEEL);
  kit.beam([x, 5, z], [x + way * 1.1, 5.3, z], 0.12, STEEL);
  kit.box([0.7, 0.12, 0.3], 0xffe6b0, [x + way * 1.2, 5.24, z], {
    isLit: true,
  });
}

function drawShip(kit: Kit) {
  const { x, z, wide, long } = middleOf(SHIP);
  const hull = hullShape(long, wide, false);
  const part = (size: number) =>
    hull.map(([a, b]): [number, number] => [a * size, b * size]);
  kit.slab(part(0.985), SEA_LEVEL - 0.3, SEA_LEVEL + 1.4, 0x8a2f26, [x, 0, z]);
  kit.slab(hull, SEA_LEVEL + 1.4, SHIP.top, HULL, [x, 0, z]);
  // The rim rises above the hull and the deck: level with either, it flickers.
  const deck = part(0.97);
  kit.slab(
    part(1.004),
    SHIP.top - 0.3,
    SHIP.top + 0.15,
    WHITE,
    [x, 0, z],
    deck,
  );
  kit.slab(deck, SHIP.top, SHIP.top + 0.06, 0x8b5a4c, [x, 0, z]);
  // Read from the track.
  kit.add(
    new THREE.PlaneGeometry(16, 3.6).rotateY(-Math.PI / 2),
    0xffffff,
    [SHIP.x1 - 0.06, -2.2, z + 14],
    { surface: "name" },
  );
  // Towards both ends of the cargo, the stacks get lower.
  const rows = 8;
  const cargo = middleOf(SHIP_CARGO);
  const length = cargo.long / rows;
  for (let i = 0; i < rows; i++) {
    const at = SHIP_CARGO.z1 + i * length;
    const high = i === 0 || i === rows - 1 ? 2 : 3;
    stackContainers(kit, {
      x1: SHIP_CARGO.x1,
      x2: SHIP_CARGO.x2,
      z1: at + 0.5,
      z2: at + length - 0.5,
      top: SHIP.top + high * CONTAINER_HEIGHT,
    }, SHIP.top);
  }
  const bridge = middleOf(SHIP_BRIDGE);
  const height = SHIP_BRIDGE.top - SHIP.top;
  kit.box([bridge.wide - 3, height, bridge.long], WHITE, [
    bridge.x,
    SHIP.top + height / 2,
    bridge.z,
  ]);
  kit.box([bridge.wide + 3, 2.4, bridge.long * 0.6], WHITE, [
    bridge.x,
    SHIP_BRIDGE.top - 1.6,
    bridge.z,
  ]);
  kit.box([bridge.wide + 3.1, 0.9, bridge.long * 0.6 + 0.1], WARM, [
    bridge.x,
    SHIP_BRIDGE.top - 1.4,
    bridge.z,
  ], { isLit: true });
  kit.box([bridge.wide + 3.4, 0.25, bridge.long * 0.7], SNOWY, [
    bridge.x,
    SHIP_BRIDGE.top - 0.3,
    bridge.z,
  ]);
  for (const y of [4, 7, 10]) {
    windows(
      kit,
      [bridge.x - bridge.wide / 2 + 1.45, y, bridge.z - 3],
      [0, 0, 1.5],
      5,
      [0.1, 0.8, 0.8],
    );
  }
  kit.box([4, 5, 4], RED, [bridge.x, SHIP_BRIDGE.top, bridge.z - 7]);
  kit.box([4.1, 1.2, 4.1], DARK, [bridge.x, SHIP_BRIDGE.top + 2, bridge.z - 7]);
  // Masts at the front.
  const front = z + long * 0.42;
  kit.beam([x, SHIP.top, front], [x, SHIP.top + 11, front], 0.4, WHITE);
  kit.box([0.4, 0.4, 0.4], 0xffffff, [x, SHIP.top + 11, front], {
    isLit: true,
  });
}

/** Jagged, and widest at the waterline. */
function drawIceberg(kit: Kit, { x, z, radius, top }: (typeof ICEBERGS)[0]) {
  const height = top - SEA_LEVEL;
  const lump = (r: number, h: number, dx: number, dz: number) => {
    const g = new THREE.ConeGeometry(r, h, 9, 4).toNonIndexed();
    const at = g.getAttribute("position");
    const [a, b] = [random() * 9, random() * 9];
    for (let i = 0; i < at.count; i++) {
      // The same for corners that touch, or it would come apart.
      const [px, py, pz] = [at.getX(i), at.getY(i), at.getZ(i)];
      const up = py / h + 0.5;
      const around = Math.atan2(px, pz);
      // Bulging out from a plain cone, so that it isn't pointed.
      const wide = Math.hypot(px, pz) < 0.01
        ? 0
        : 1 + 0.35 * up + 0.16 * Math.sin(around * 3 + a + up * 4) +
          0.1 * Math.sin(around * 5 + b);
      const wobble = 1 + 0.09 * Math.sin(around * 2 + b) * up;
      at.setXYZ(
        i,
        px * wide,
        (py + h / 2) * wobble,
        pz * wide,
      );
    }
    g.computeVertexNormals();
    kit.add(g, 0xd5ecf6, [x + dx, SEA_LEVEL - 0.1, z + dz]);
  };
  lump(radius * 0.92, height, 0, 0);
  const away = random() * 6.28;
  lump(
    radius * 0.5,
    height * 0.55,
    Math.sin(away) * radius * 0.5,
    Math.cos(away) * radius * 0.5,
  );
  // Ice just under the surface, showing through.
  kit.add(
    new THREE.CylinderGeometry(radius * 1.12, radius * 1.2, 0.1, 11),
    0x6fb3cc,
    [x, SEA_LEVEL + 0.02, z],
  );
}

/** Cranes on legs over the road, reaching out over the sea. */
function drawGantry(kit: Kit, { x, z }: (typeof ARCHES)[0]) {
  const color = CRANE_RED;
  const out = Math.sign(x);
  const top = ARCH_HEIGHT + POST_WIDTH;
  for (const way of [-1, 1]) {
    const post = x + way * POST_OFFSET;
    kit.box([POST_WIDTH, top - SEA_LEVEL, POST_WIDTH], color, [
      post,
      (top + SEA_LEVEL) / 2,
      z,
    ]);
    // Yellow and black, up to where cars might hit them.
    for (let i = 0; i < 5; i++) {
      kit.box(
        [POST_WIDTH + 0.06, 0.36, POST_WIDTH + 0.06],
        i % 2 ? DARK : CRANE_YELLOW,
        [post, 0.18 + i * 0.36, z],
      );
    }
    // Up to a peak that holds the boom.
    kit.beam([post, top, z], [x + out * 3, top + 7, z], 0.4, color);
  }
  kit.box([2 * POST_OFFSET + POST_WIDTH, POST_WIDTH, POST_WIDTH], color, [
    x,
    ARCH_HEIGHT + POST_WIDTH / 2,
    z,
  ]);
  const near = x - out * (POST_OFFSET + 1.5);
  const far = x + out * 24;
  for (const aside of [-1, 1]) {
    kit.truss(
      [near, top, z + aside],
      [far, top, z + aside],
      1.5,
      0.26,
      color,
    );
  }
  kit.beam(
    [x + out * 3, top + 7, z],
    [far - out * 2, top + 1.5, z],
    0.12,
    DARK,
  );
  kit.beam([x + out * 3, top + 7, z], [near, top + 1.5, z], 0.12, DARK);
  kit.box([0.35, 0.35, 0.35], 0xff3a28, [x + out * 3, top + 7.3, z], {
    isLit: true,
  });
  // The cab hangs from it, beside a container on cables.
  const cab = x + out * 11;
  kit.box([2, 2, 2], WHITE, [cab, top - 1.1, z]);
  kit.box([2.06, 0.9, 1.7], WARM, [cab, top - 1, z], { isLit: true });
  const load = x + out * 17;
  kit.box([2.6, 0.5, 2.6], DARK, [load, top, z]);
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    kit.beam(
      [load + a, top, z + b * 0.9],
      [load + a, 4.6, z + b * 2.6],
      0.06,
      DARK,
    );
  }
  kit.box([2.5, 0.25, 6.1], CRANE_YELLOW, [load, 4.5, z]);
  kit.clad([CONTAINER_WIDTH, CONTAINER_HEIGHT, 6], 0x2d6d9e, [load, 3, z], {
    ends: "doors",
  });
}

/** Two containers that have gone through the deck, and now stick out of it. */
function drawRamp(kit: Kit, way: 1 | -1) {
  const x = -way * (TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2);
  const start = LANE_HALF_LENGTH - RAMP_LENGTH;
  const angle = Math.atan2(RAMP_HEIGHT, RAMP_LENGTH);
  const length = Math.hypot(RAMP_HEIGHT, RAMP_LENGTH);
  const wide = LANE_WIDTH / 2;
  // From the middle of the slope, straight down into the container.
  const y = RAMP_HEIGHT / 2 - Math.cos(angle) * CONTAINER_HEIGHT / 2;
  const z = start + RAMP_LENGTH / 2 + Math.sin(angle) * CONTAINER_HEIGHT / 2;
  [0xd1862b, 0x2d6d9e].forEach((color, i) => {
    const aside = (i - 0.5) * wide;
    kit.clad(
      [wide - 0.04, CONTAINER_HEIGHT, length],
      color,
      [x + aside, y, way * z],
      { ends: "doors", snow: 0, tilt: way * angle },
    );
    // Ribs across the top, for grip.
    for (let along = 1; along < length; along += 1.1) {
      kit.add(
        new THREE.BoxGeometry(wide - 0.3, 0.03, 0.4).rotateX(-way * angle),
        new THREE.Color(color).multiplyScalar(0.72).getHex(),
        [
          x + aside,
          along * Math.sin(angle) + 0.01,
          way * (start + along * Math.cos(angle)),
        ],
      );
    }
  });
  // Broken planks where they went in.
  for (let i = 0; i < 9; i++) {
    const plank = new THREE.BoxGeometry(0.5, 0.08, 0.9 + random() * 0.7)
      .rotateX(-way * (0.1 + random() * 0.12)).rotateY((random() - 0.5) * 0.7);
    kit.add(plank, pick([WOOD, 0x6d5745, 0x9b8167]), [
      x + (i / 8 - 0.5) * (LANE_WIDTH - 0.6),
      0.05,
      way * (start - 0.1 + random() * 0.4),
    ]);
  }
}

for (const arch of ARCHES) {
  const kit = new Kit();
  drawGantry(kit, arch);
  kit.build();
}
for (const way of [1, -1] as const) {
  const kit = new Kit();
  drawRamp(kit, way);
  kit.build();
}
JETTIES.forEach(({ side, z }, i) => {
  const kit = new Kit();
  drawJetty(kit, i);
  for (const cargo of CARGO) {
    if (Math.abs(cargo.z1 - z) < 5 && cargo.x1 * side > 0) {
      stackContainers(kit, cargo);
    }
  }
  for (const crane of CRANES) {
    if (Math.abs(crane.z1 + 1.5 - z) < 1 && crane.x1 * side > 0) {
      drawCrane(kit, crane, side, i % 2 ? CRANE_RED : CRANE_YELLOW);
    }
  }
  kit.build();
});
{
  const kit = new Kit();
  BOATS.forEach((boat, i) =>
    drawBoat(kit, boat, [0x2d6d9e, RED, 0x3d7d58, 0xd1862b][i % 4])
  );
  for (const iceberg of ICEBERGS) drawIceberg(kit, iceberg);
  kit.build();
}
{
  const kit = new Kit();
  drawShip(kit);
  kit.build();
}
{
  const kit = new Kit();
  const { x, z, wide, long } = middleOf(QUAY);
  kit.box([wide, -SEA_LEVEL, long], CONCRETE, [x, SEA_LEVEL / 2, z]);
  kit.box([wide - 1.6, 0.05, long], 0xcfdbe1, [x - 0.8, 0.02, z]);
  for (let at = -STRAIGHT_HALF - 30; at < STRAIGHT_HALF + 40; at += 9) {
    kit.add(
      new THREE.TorusGeometry(0.8, 0.3, 7, 12).rotateY(Math.PI / 2),
      DARK,
      [
        QUAY.x2 + 0.1,
        -1.4,
        at,
      ],
    );
  }
  for (let at = -STRAIGHT_HALF; at <= STRAIGHT_HALF; at += 25) {
    lamp(kit, QUAY.x2 - 1, at, 1);
  }
  WAREHOUSES.forEach((w, i) =>
    drawQuayWarehouse(kit, w, [0x8c4a3c, 0x4f6f80, 0x7b7f70, 0x8a6a44][i])
  );
  drawFactory(kit);
  for (const tank of TANKS) drawTank(kit, tank);
  kit.build();
}

const walls = WALL_SOLIDS.map((solid, i) => ({
  thing: buildWallThing(solid, i),
  line: buildEdgeLine(i),
}));

export function showWalls(standing: Standing) {
  walls.forEach(({ thing, line }, i) => {
    thing.visible = isStanding(standing, i);
    line.visible = !thing.visible;
  });
}
showWalls(ALL_WALLS);
