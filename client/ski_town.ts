/**
 * The ski town round the lodge: houses along both sides of the road, a hotel
 * and a clock tower. Which of them stop cars is in shared/mountain.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { rightOf } from "../shared/guide.ts";
import {
  edgesAt,
  landHeight,
  LODGE,
  PASS,
  TOWN,
  TOWN_HOUSES,
} from "../shared/mountain.ts";
import {
  Boxes,
  luck,
  pictures,
  type Place,
  Quads,
  SIGN_FONT,
} from "./boxes.ts";
import { Kit, seeThrough } from "./kit.ts";
import { addRoof } from "./lodge.ts";
import { buildPistes, isOnPiste, updateSkiers } from "./pistes.ts";
import { camera, NOT_REFLECTED, scene } from "./scene.ts";
import { buildLifts, isUnderLift, updateLifts } from "./ski_lifts.ts";

const PLASTER = [0xeadfc8, 0xe8c9a0, 0xd9dfe0, 0xe3b9a3, 0xf0e6d2];
const TIMBER = [0x7a4f33, 0x5b3b28, 0x8d6241, 0x6b4a33];
const SHUTTERS = [0xa8322a, 0x2f6b4a, 0x2d5f8e, 0xc98a22];
const STONE = 0x7f8588;
const DARK_WOOD = 0x4a3325;
const SNOW = 0xf3f8fb;
const FRAME = 0xe9e2d2;
const WARM = 0xffd58a;
const UNLIT = 0x33424e;
const BULBS = [0xffe0a0, 0xff6a4a, 0xffe0a0, 0x6ad0ff, 0xffe0a0, 0x7be08a];

/** A floor, and what the ground floor stands on. */
const FLOOR = 2.7;
const FOOT = 0.5;
const EAVES = 0.9;

const SIGNS = [
  { big: "SKI HIRE", small: "boards · boots · sleds", color: "#1f5f96" },
  { big: "BAKERY", small: "fish pies daily", color: "#8a4a20" },
  { big: "CAFÉ KRILL", small: "hot chocolate", color: "#a8322a" },
  { big: "HOTEL", small: "vacancies", color: "#274d3a" },
  { big: "PIZZA", small: "extra anchovies", color: "#b5391f" },
  { big: "APRÈS BAR", small: "open late", color: "#5a2d78" },
  { big: "TICKETS", small: "lift passes", color: "#c07a12" },
  { big: "FONDUE", small: "since 1961", color: "#7a5a1a" },
  { big: "GRAND HOTEL", small: "★ ★ ★ ★ ★", color: "#1c2f4a" },
];
const GRAND = 8;

type Corners = [Place, Place, Place, Place];
/** Collects the signs, which are drawn together. */
class Signs {
  #quads = new Quads();
  #pictures = pictures(
    512,
    160,
    SIGNS.map(({ big, small, color }) => (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(-256, -80, 512, 160);
      ctx.strokeStyle = ctx.fillStyle = "#fff4dc";
      ctx.lineWidth = 7;
      ctx.strokeRect(-244, -68, 488, 136);
      ctx.font = `900 76px ${SIGN_FONT}`;
      ctx.fillText(big, 0, -16, 460);
      ctx.font = "700 32px sans-serif";
      ctx.fillText(small, 0, 42, 440);
    }),
    2,
  );

  add(corners: Corners, sign: number) {
    this.#quads.add(corners, this.#pictures.part(sign));
  }

  build() {
    return this.#quads.build(
      seeThrough(new THREE.MeshBasicMaterial({ map: this.#pictures.texture })),
    );
  }
}

// As in lodge.ts, +x is towards the road, with the front of a house at 0, and z
// goes along it.

interface House {
  wide: number;
  deep: number;
  floors: number;
  /** What's different from one to the next. */
  seed: number;
  /** How far its foot goes down. */
  footing: number;
  hasShop?: boolean;
}

/** On the front, or on one of the sides, where out is further from the wall. */
function addWindow(
  kit: Kit,
  side: 0 | 1 | -1,
  [along, y]: [along: number, y: number],
  [wide, high]: [wide: number, high: number],
  house: House,
  isLit: boolean,
  shutter?: number,
) {
  const part = (
    size: [out: number, high: number, along: number],
    [out, up, on]: [out: number, up: number, on: number],
    color: number,
    lit = false,
  ) => {
    const [thick, tall, long] = size;
    const options = { isLit: lit };
    if (side === 0) {
      kit.box([thick, tall, long], color, [out, y + up, along + on], options);
    } else {
      const z = side * (house.wide / 2 + out);
      kit.box([long, tall, thick], color, [along + on, y + up, z], options);
    }
  };
  part([0.1, high + 0.22, wide + 0.22], [0.02, 0, 0], FRAME);
  part([0.1, high, wide], [0.06, 0, 0], isLit ? WARM : UNLIT, isLit);
  part([0.1, high, 0.07], [0.09, 0, 0], FRAME);
  part([0.1, 0.07, wide], [0.09, 0, 0], FRAME);
  part([0.3, 0.1, wide + 0.3], [0.14, -high / 2 - 0.1, 0], SNOW);
  if (shutter === undefined) return;
  for (const way of [-1, 1]) {
    part([0.08, high, 0.45], [0.06, 0, way * (wide / 2 + 0.34)], shutter);
  }
}

/** A chalet with its gable towards the road. */
function addChalet(kit: Kit, house: House) {
  const { wide, deep, floors, seed, footing, hasShop } = house;
  const pick = (from: number[], n: number) =>
    from[Math.floor(luck(seed, n) * from.length)];
  const [plaster, timber, shutter] = [
    pick(PLASTER, 1),
    pick(TIMBER, 2),
    pick(SHUTTERS, 3),
  ];
  const height = FOOT + floors * FLOOR;
  const middle = -deep / 2;
  kit.box([deep + 0.2, FOOT + footing, wide + 0.1], STONE, [
    ...[middle, (FOOT - footing) / 2, 0] as const,
  ]);
  // Plaster below, and timber above that.
  const plain = floors > 2 && luck(seed, 4) < 0.6 ? 2 : 1;
  const low = plain * FLOOR;
  kit.box([deep, low, wide], plaster, [middle, FOOT + low / 2, 0]);
  const rest = height - FOOT - low;
  kit.box([deep + 0.16, rest, wide + 0.16], timber, [
    ...[middle + 0.08, FOOT + low + rest / 2, 0] as const,
  ], { surface: "planks" });
  const rise = wide * (0.3 + 0.1 * luck(seed, 5));
  addRoof(
    kit,
    [wide + 2 * EAVES, rise, deep + 2 * EAVES],
    [middle, height, 0],
    true,
  );
  // The gable, with a window in it, and boards along its edges.
  const front = EAVES + 0.05;
  const gable = new THREE.ExtrudeGeometry(
    new THREE.Shape([
      new THREE.Vector2(-wide / 2, 0),
      new THREE.Vector2(wide / 2, 0),
      new THREE.Vector2(0, rise * wide / (wide + 2 * EAVES)),
    ]),
    { depth: 0.05, bevelEnabled: false },
  ).rotateY(Math.PI / 2);
  gable.translate(0, height, 0);
  kit.add(gable.clone(), timber, [front - 0.04, 0, 0]);
  kit.box([0.1, rise * 0.32, 1.1], FRAME, [front + 0.02, height + 1, 0]);
  kit.box([0.1, rise * 0.32 - 0.2, 0.9], WARM, [front + 0.05, height + 1, 0], {
    isLit: true,
  });
  for (const way of [-1, 1]) {
    kit.beam(
      [front + 0.05, height - 0.1, way * (wide / 2 + EAVES)],
      [front + 0.05, height + rise, 0],
      0.24,
      DARK_WOOD,
    );
  }

  kit.add(
    gable.clone().translate(-deep - 2 * front, 0, 0),
    timber,
    [-0.01, 0, 0],
  );

  const columns = Math.round(wide / 2.9);
  const gap = wide / columns;
  // The back, which has more floors where the ground falls away behind it.
  const below = Math.max(0, Math.min(3, Math.floor((footing - 4) / FLOOR)));
  if (below > 0) {
    const size: Place = [deep + 0.24, below * FLOOR, wide + 0.14];
    kit.box(size, plaster, [middle, FOOT - below * FLOOR / 2, 0]);
  }
  for (let floor = -below; floor < floors; floor++) {
    const y = FOOT + (floor + 0.52) * FLOOR;
    for (let i = 0; i < columns; i++) {
      const isLit = luck(seed + 7, floor, i) < 0.6;
      const at: Place = [-deep - 0.13, y, (i + 0.5) * gap - wide / 2];
      kit.box([0.1, 1.4, 1.3], FRAME, at);
      at[0] -= 0.04;
      kit.box([0.1, 1.2, 1.1], isLit ? WARM : UNLIT, at, { isLit });
    }
  }
  for (let floor = hasShop ? 1 : 0; floor < floors; floor++) {
    const y = FOOT + (floor + 0.52) * FLOOR;
    for (let i = 0; i < columns; i++) {
      const isLit = luck(seed, floor, i) < 0.72;
      const along = (i + 0.5) * gap - wide / 2;
      const out = floor >= plain ? shutter : undefined;
      addWindow(kit, 0, [along, y], [1.15, 1.25], house, isLit, out ?? shutter);
    }
    for (const side of [-1, 1] as const) {
      for (const along of [-deep * 0.28, -deep * 0.72]) {
        const isLit = luck(seed + side, floor, along) < 0.6;
        addWindow(kit, side, [along, y], [1.1, 1.2], house, isLit);
      }
    }
    if (floor < 1 || (floor + seed) % 2) continue;
    // A balcony, with flowers that don't mind the snow.
    const floorAt = FOOT + floor * FLOOR;
    kit.box([1, 0.16, wide - 0.6], DARK_WOOD, [0.5, floorAt, 0]);
    kit.box([0.12, 0.14, wide - 0.6], DARK_WOOD, [0.96, floorAt + 0.95, 0]);
    for (let z = 0.4 - wide / 2; z < wide / 2 - 0.3; z += 0.42) {
      kit.box([0.07, 0.9, 0.16], timber, [0.96, floorAt + 0.5, z]);
    }
    kit.box([0.3, 0.2, wide - 1.2], shutter, [1.02, floorAt + 1.08, 0]);
    kit.box([0.34, 0.1, wide - 1.1], SNOW, [1.02, floorAt + 1.2, 0]);
  }
  if (hasShop) {
    const y = FOOT + FLOOR * 0.45;
    for (const way of [-1, 1]) {
      addWindow(kit, 0, [way * wide * 0.3, y], [wide * 0.3, 1.7], house, true);
    }
    kit.box([0.12, 2.2, 1.3], shutter, [0.05, FOOT + 1, 0]);
    // An awning, in stripes.
    const stripes = Math.round(wide / 0.8);
    for (let i = 0; i < stripes; i++) {
      const z = (i + 0.5) * wide / stripes - wide / 2;
      kit.add(
        new THREE.BoxGeometry(1, 0.08, wide / stripes).rotateZ(-0.35),
        i % 2 ? SNOW : shutter,
        [0.5, FOOT + FLOOR - 0.35, z],
      );
    }
  } else {
    kit.box([0.14, 2.1, 1.1], shutter, [0.04, FOOT + 0.9, wide * 0.02]);
  }
  // Lights under the eaves.
  for (let i = 0; i <= 12; i++) {
    const z = (i / 6 - 1) * (wide / 2 + EAVES);
    const up = rise * (1 - Math.abs(i / 6 - 1));
    kit.box([0.15, 0.15, 0.15], BULBS[0], [front + 0.2, height + up - 0.2, z], {
      isLit: true,
    });
  }
  const top = height + rise + 0.9;
  const aside = wide * (luck(seed, 6) < 0.5 ? -0.24 : 0.24);
  kit.box([0.9, 2.6, 0.9], STONE, [-deep * 0.7, top - 1.3, aside]);
  kit.box([1.1, 0.22, 1.1], SNOW, [-deep * 0.7, top + 0.1, aside]);
}

/** Five floors high, behind the lodge. */
const HOTEL = { wide: 34, deep: 11, floors: 5, footing: 16, seed: 3 };
/** On the side of the valley, it has more of them below the road. */
const FLOORS_BELOW = 4;
function addHotel(kit: Kit) {
  const { wide, deep, floors, footing } = HOTEL;
  const height = FOOT + floors * FLOOR;
  const cream = 0xe9dcc0;
  const below = FLOORS_BELOW * FLOOR;
  // Only what's under the lowest floor is stone.
  kit.box([deep + 1.6, footing - below, wide + 1], STONE, [
    ...[-deep / 2, -(footing + below) / 2, 0] as const,
  ]);
  kit.box([deep, height, wide], cream, [-deep / 2, height / 2, 0]);
  addRoof(
    kit,
    [deep + 2 * EAVES, 5, wide + 1],
    [-deep / 2, height, 0],
    false,
  );
  for (let floor = -FLOORS_BELOW; floor < floors; floor++) {
    const y = (floor + 0.55) * FLOOR;
    for (const side of [-1, 1] as const) {
      for (const along of [-6, -9]) {
        const isLit = luck(along, floor, side) < 0.6;
        addWindow(kit, side, [along, y], [1.2, 1.4], HOTEL, isLit);
      }
    }
    // The rest of them can't be seen from the road.
    if (floor < 0) continue;
    kit.box([0.3, 0.16, wide], 0xb9a98a, [0.06, (floor + 1) * FLOOR, 0]);
    for (let i = 0; i < 10; i++) {
      const along = (i - 4.5) * 2.55;
      const isLit = luck(i, floor, 7) < 0.7;
      addWindow(kit, 0, [along, y], [1.15, 1.45], HOTEL, isLit, 0x2f6b4a);
    }
  }
  // The back of it, with a balcony all along each floor.
  kit.box([deep + 0.6, below, wide], cream, [-deep / 2 - 0.3, -below / 2, 0]);
  for (let floor = -FLOORS_BELOW; floor < floors; floor++) {
    const back = -deep - (floor < 0 ? 0.6 : 0);
    const y = (floor + 0.55) * FLOOR;
    for (let i = 0; i < 12; i++) {
      const z = (i - 5.5) * 2.7;
      const isLit = luck(i, floor, 8) < 0.65;
      kit.box([0.1, 1.7, 1.55], FRAME, [back - 0.03, y, z]);
      kit.box([0.1, 1.5, 1.35], isLit ? WARM : UNLIT, [back - 0.07, y, z], {
        isLit,
      });
    }
    const at = floor * FLOOR;
    kit.box([1.3, 0.18, wide - 1], STONE, [back - 0.6, at, 0]);
    kit.box([0.1, 0.8, wide - 1], 0x2f6b4a, [back - 1.2, at + 0.45, 0]);
    kit.box([0.25, 0.1, wide - 1], SNOW, [back - 1.2, at + 0.9, 0]);
  }
  // A tower at either end, with a pointed roof.
  for (const way of [-1, 1]) {
    const z = way * (wide / 2 - 2);
    const top = height + 3.2;
    kit.box([5.4, top + footing, 5.4], cream, [-1.6, (top - footing) / 2, z]);
    kit.add(
      new THREE.ConeGeometry(4.6, 7, 4).rotateY(Math.PI / 4),
      0x35564a,
      [-1.6, top + 3.5, z],
    );
    kit.add(
      new THREE.ConeGeometry(3.3, 5, 4).rotateY(Math.PI / 4),
      SNOW,
      [-1.6, top + 4.75, z],
    );
    for (let floor = 1; floor <= floors; floor++) {
      kit.box([0.12, 1.5, 1.2], WARM, [1.14, (floor + 0.55) * FLOOR, z], {
        isLit: true,
      });
    }
  }
}

/** How high the middle of its clocks is. */
const CLOCK_FACE = 13.3;
/** It can be seen from all over the town. */
function addClockTower(kit: Kit) {
  const white = 0xefe9dc;
  const green = 0x3f6b5c;
  kit.box([4.4, 24, 4.4], white, [0, 4, 0]);
  kit.box([4.9, 0.4, 4.9], STONE, [0, 11, 0]);
  for (const turn of [0, 1, 2, 3]) {
    const face = new THREE.CylinderGeometry(1.5, 1.5, 0.1, 20)
      .rotateZ(Math.PI / 2).translate(2.26, CLOCK_FACE, 0);
    const hand = (long: number, angle: number) =>
      new THREE.BoxGeometry(0.08, long, 0.17).translate(0, long / 2, 0)
        .rotateX(angle).translate(2.36, CLOCK_FACE, 0);
    const way = turn * Math.PI / 2;
    kit.add(face.rotateY(way), 0xfff0c8, [0, 0, 0], { isLit: true });
    kit.add(hand(1.2, 0.5).rotateY(way), 0x22262b);
    kit.add(hand(0.8, 2.3).rotateY(way), 0x22262b);
  }
  kit.add(
    new THREE.ConeGeometry(3.9, 2.4, 4).rotateY(Math.PI / 4),
    green,
    [0, 17.2, 0],
  );
  kit.add(
    new THREE.ConeGeometry(2.1, 9, 4).rotateY(Math.PI / 4),
    green,
    [0, 21, 0],
  );
  kit.box([0.9, 0.9, 0.9], 0xe0b040, [0, 25.6, 0]);
  // The hall behind it.
  kit.box([12, 14, 7], white, [-8, -1, 0]);
  addRoof(kit, [8.6, 4, 13], [-8, 6, 0], true);
  for (const along of [-4.5, -8, -11.5]) {
    for (const side of [-1, 1]) {
      kit.box([1, 2.6, 0.12], WARM, [along, 3, side * 3.54], { isLit: true });
    }
  }
}

/** Where houses stand on the inside of the road, in the town. */
const INSIDE = [
  ...[994, 1007, 1020],
  ...[1117, 1128, 1139, 1163, 1175, 1187, 1199, 1211, 1231, 1242],
];
/**
 * Huts on the hillside near the town: how far above the rock. There are none on
 * the other side of the mountain, which is left as it is.
 */
const HUTS: [progress: number, above: number][] = [[1282, 12], [1322, 10]];
/** And below the road: how far past the edge of it. */
const HUTS_BELOW: [progress: number, below: number][] = [
  ...[[706, 16], [770, 18], [1274, 16], [1306, 20], [1342, 15]],
] as [number, number][];
/** The second row, on the ridge in the middle of the town. */
const RIDGE: [x: number, z: number][] = [
  [176, -87],
  [96, -112],
];
/**
 * The clock tower is inside the last bend before the hairpin: how far past the
 * edge, and how high its clocks are above the road, where everyone sees them.
 */
const CLOCK = { progress: 922, out: 12, up: 8 };
/** It faces those who come from here. */
const CLOCK_SEEN = 866;

interface Site {
  position: THREE.Vector3;
  heading: number;
}
const sites: Site[] = [];

/** Whether there's a building, a piste or a lift there. */
export const isTaken = (x: number, z: number) =>
  isOnPiste(x, z, 3) || isUnderLift(x, z, 5) ||
  sites.some(({ position: p }) => Math.hypot(p.x - x, p.z - z) < 11);
/** Buildings that stand by the drop, where their lower floors can be seen. */
const byDrop: { site: Site; wide: number; deep: number }[] = [];
/** From one tree at the foot of them to the next, and from the walls. */
const HEDGE_GAP = 3;
const FROM_WALL = 2.2;
/** The ground there is at least this far below the road, so they don't reach it. */
const BELOW_ROAD = 6.5;

/** Where trees stand to hide the feet of those: behind them, and beside them. */
export function findHedges() {
  const isInside = (x: number, z: number) =>
    byDrop.some(({ site: { position, heading }, wide, deep }) => {
      const [dx, dz] = [x - position.x, z - position.z];
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const [out, along] = [dx * cos - dz * sin, dx * sin + dz * cos];
      return out < 1.5 && out > -deep - 1.5 &&
        Math.abs(along) < wide / 2 + 1.5;
    });
  const found: { x: number; z: number }[] = [];
  byDrop.forEach(({ site, wide, deep }, n) => {
    const end = wide / 2 + FROM_WALL;
    const spots: [out: number, along: number][] = [];
    for (let along = -end; along <= end; along += HEDGE_GAP) {
      spots.push([-deep - FROM_WALL, along]);
    }
    for (let out = -deep; out < 0; out += HEDGE_GAP) {
      spots.push([out, -end], [out, end]);
    }
    spots.forEach(([out, along], i) => {
      const [x, , z] = placed(site, [
        out - 1.5 * luck(n, i, 51),
        0,
        along + 1.6 * (luck(n, i, 52) - 0.5),
      ]);
      if (landHeight(x, z) > site.position.y - BELOW_ROAD) return;
      if (isInside(x, z) || isUnderLift(x, z, 4)) return;
      // Those of houses next to each other would be in the same place.
      if (found.some((o) => Math.hypot(o.x - x, o.z - z) < 2)) return;
      found.push({ x, z });
    });
  });
  return found;
}
/** How near the middle of the town something is, from 0 to 1. */
export const townAt = (x: number, z: number) =>
  Math.max(0, 1 - Math.hypot(x - 175, z + 98) / 110);

/** Along the road, and out from the middle of it to the right. */
function beside(progress: number, aside: number, up = 0) {
  const { x, y, z, heading } = PASS.at(progress);
  const right = rightOf(heading);
  return new THREE.Vector3(x + right.x * aside, y + up, z + right.z * aside);
}

/** The front of a building at the side of the road, clear of its edge. */
export function frontAt(
  progress: number,
  wide: number,
  side: "left" | "right",
) {
  const way = side === "left" ? -1 : 1;
  const { heading } = PASS.at(progress);
  const right = rightOf(heading);
  const middle = beside(progress, 0);
  // The road bends, and its edge isn't straight, but the front of a house is.
  let most = 0;
  for (let on = -wide / 2; on <= wide / 2; on += 0.5) {
    const edge = edgesAt(progress + on)[side].to;
    const { x, z } = beside(progress + on, way * edge);
    const out = way * ((x - middle.x) * right.x + (z - middle.z) * right.z);
    most = Math.max(most, out);
  }
  return {
    position: beside(progress, way * (most + 0.15)),
    heading: side === "left" ? heading + Math.PI : heading,
  };
}

/** Puts something together where it belongs. */
function put(make: (kit: Kit) => void, { position, heading }: Site) {
  const kit = new Kit();
  make(kit);
  const group = kit.build();
  group.position.copy(position);
  group.rotation.y = heading;
  group.updateMatrixWorld();
  group.traverse((object) => object.layers.set(NOT_REFLECTED));
  return group;
}

/** Something beside a house, in the world. */
const placed = ({ position, heading }: Site, [x, y, z]: Place): Place => {
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return [
    position.x + x * cos + z * sin,
    position.y + y,
    position.z - x * sin + z * cos,
  ];
};

/** Flat on the front, and one that sticks out, for those who drive past. */
function addSigns(
  signs: Signs,
  solid: Boxes,
  site: Site,
  sign: number,
  /** Which way along the house cars come from. */
  from: 1 | -1,
  wide: number,
) {
  const flat = (x: number, y: number, half: number, high: number): Corners => [
    placed(site, [x, y, half]),
    placed(site, [x, y, -half]),
    placed(site, [x, y + high, -half]),
    placed(site, [x, y + high, half]),
  ];
  const y = FOOT + FLOOR + 0.05;
  signs.add(flat(0.2, y, 1.9, 1.15), sign);
  const z = from * (wide / 2 - 0.5);
  const [low, near, far] = [3.9, 0.2, 2.9];
  const edge = (x: number, up: number) => placed(site, [x, up, z + from * 0.1]);
  const [a, b] = from > 0 ? [near, far] : [far, near];
  const high = low + (far - near) * 160 / 512;
  signs.add([edge(a, low), edge(b, low), edge(b, high), edge(a, high)], sign);
  solid.add(
    [far - near + 0.1, high - low + 0.1, 0.12],
    placed(site, [(near + far) / 2, (low + high) / 2, z]),
    DARK_WOOD,
    { heading: site.heading },
  );
}

/** From one line of lights across the street to the next. */
const LIGHTS_GAP = 52;
function addStreet(solid: Boxes, glow: Boxes) {
  const isInHouse = (progress: number) =>
    INSIDE.some((at) => Math.abs(at - progress) < 4.6);
  for (const { at, length } of TOWN) {
    const [from, to] = [at - length / 2, at + length / 2];
    // Stone walls with snow on them, between the houses on the inside.
    for (let p = from - 3; p < to + 3; p += 2) {
      if (isInHouse(p + 1)) continue;
      const [a, b] = [p, p + 2].map((q) =>
        beside(q, -edgesAt(q).left.to - 0.3)
      );
      const long = a.distanceTo(b) + 0.15;
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      const middle = a.add(b).multiplyScalar(0.5);
      const { x, y, z } = middle;
      const color = p % 4 < 2 ? STONE : 0x747a7e;
      solid.add([0.66, 3.2, long], [x, y + 1.3, z], color, { heading });
      solid.add([0.9, 0.28, long], [x, y + 3, z], SNOW, { heading });
    }
    // Lights across the street.
    for (let p = from + 15; p <= to; p += LIGHTS_GAP) {
      const { left, right } = edgesAt(p);
      const { heading } = PASS.at(p);
      const ends = [-left.to - 0.3, right.to + 0.45];
      for (const aside of ends) {
        const { x, y, z } = beside(p, aside);
        solid.add([0.16, 10, 0.16], [x, y + 2.6, z], DARK_WOOD, { heading });
      }
      const count = 16;
      let last: Place | null = null;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const sag = 7.4 - 1.5 * (1 - (2 * t - 1) ** 2);
        const { x, y, z } = beside(p, ends[0] + (ends[1] - ends[0]) * t, sag);
        const spot: Place = [x, y, z];
        if (last) solid.beam(last, spot, 0.05, 0x22262b);
        last = spot;
        if (i === 0 || i === count) continue;
        const color = BULBS[(i + Math.round(p)) % BULBS.length];
        glow.add([0.27, 0.34, 0.27], [x, y - 0.22, z], color);
      }
    }
  }
}

/** With its lights on, halfway up a piste. */
function addGroomer(kit: Kit) {
  const red = 0xc9342b;
  for (const z of [-1.5, 1.5]) kit.box([5, 1, 1], 0x22262b, [0, 0.5, z]);
  kit.box([4.4, 0.9, 2.4], red, [0, 1.3, 0]);
  kit.box([2, 1.4, 2.3], red, [0.7, 2.3, 0]);
  kit.box([0.1, 0.9, 2], UNLIT, [1.72, 2.5, 0]);
  kit.box([0.3, 1.1, 5], 0xe0a423, [3.2, 0.7, 0]);
  kit.box([1, 0.5, 4.8], 0x22262b, [-3, 0.5, 0]);
  for (const z of [-0.8, 0.8]) {
    kit.box([0.2, 0.25, 0.4], 0xfff2c8, [1.75, 3.15, z], { isLit: true });
  }
}

let buildings: THREE.Group[] = [];
/** How far they reach from where they stand, at most. */
const REACH = 30;

export function buildSkiTown() {
  const [solid, glow, signs] = [new Boxes(), new Boxes(), new Signs()];
  const groups: THREE.Group[] = [];
  const addHouse = (site: Site, house: House) => {
    sites.push(site);
    groups.push(put((kit) => addChalet(kit, house), site));
  };
  const floorsOf = (height: number) => Math.round((height - FOOT) / FLOOR);

  TOWN_HOUSES.forEach(({ progress, length, height }, i) => {
    const site = frontAt(progress, length, "right");
    const floors = floorsOf(height);
    byDrop.push({ site, wide: length, deep: 8 });
    addHouse(site, {
      ...{ wide: length, deep: 8, floors, seed: i + 1, footing: 14 },
      hasShop: true,
    });
    addSigns(signs, solid, site, i % GRAND, -1, length);
  });
  INSIDE.forEach((progress, i) => {
    const wide = 9.4;
    const site = frontAt(progress, wide, "left");
    const floors = luck(i, 9) < 0.45 ? 2 : 3;
    const hasShop = i % 3 !== 2;
    addHouse(site, {
      ...{ wide, deep: 8, floors, seed: i + 20, footing: 2, hasShop },
    });
    if (hasShop) addSigns(signs, solid, site, (i + 3) % GRAND, 1, wide);
  });
  // Level with the ground in front of them, and dug in at the back.
  const onLand = (x: number, z: number, heading: number): Site => ({
    position: new THREE.Vector3(x, landHeight(x, z) + 0.4, z),
    heading,
  });
  HUTS.forEach(([progress, above], i) => {
    const { x, z } = beside(progress, -edgesAt(progress).left.to - above);
    if (isOnPiste(x, z, 6) || isUnderLift(x, z, 9)) return;
    const turn = 0.5 * (luck(i, 31) - 0.5);
    const site = onLand(x, z, PASS.at(progress).heading + Math.PI + turn);
    const [wide, floors] = [7.5 + 2 * luck(i, 32), 1 + Math.round(luck(i, 33))];
    addHouse(site, { wide, deep: 7.5, floors, seed: i + 50, footing: 5 });
  });
  HUTS_BELOW.forEach(([progress, below], i) => {
    const { x, z } = beside(progress, edgesAt(progress).right.to + below);
    if (isUnderLift(x, z, 9)) return;
    const turn = 0.6 * (luck(i, 34) - 0.5);
    const site = onLand(x, z, PASS.at(progress).heading + turn);
    const [wide, floors] = [7.5 + 2 * luck(i, 35), 2 + Math.round(luck(i, 36))];
    addHouse(site, { wide, deep: 7.5, floors, seed: i + 110, footing: 14 });
  });
  RIDGE.forEach(([x, z], i) => {
    if (isUnderLift(x, z, 7) || isOnPiste(x, z, 6)) return;
    // They look out over the bowl, to those who come down the mountain.
    const site = onLand(x, z, -1.2 + 0.4 * (luck(i, 41) - 0.5));
    addHouse(site, {
      ...{ wide: 9, deep: 8, floors: 3, seed: i + 80, footing: 9 },
    });
  });

  const tower = beside(
    CLOCK.progress,
    edgesAt(CLOCK.progress).right.to + CLOCK.out,
    CLOCK.up - CLOCK_FACE,
  );
  const from = beside(CLOCK_SEEN, 0);
  const clock = {
    position: tower,
    heading: Math.atan2(tower.z - from.z, from.x - tower.x),
  };
  // And where its hall is.
  const [hallX, hallY, hallZ] = placed(clock, [-10, 0, 0]);
  sites.push({ ...clock, position: new THREE.Vector3(hallX, hallY, hallZ) });
  sites.push(clock);
  groups.push(put(addClockTower, clock));

  const lodge = LODGE[(LODGE.length - 1) / 2].progress;
  const hotel = {
    position: beside(lodge, edgesAt(lodge).right.to + 12, 0.5),
    heading: PASS.at(lodge).heading,
  };
  // All of it, so that no trees grow in there.
  for (const along of [-13, 0, 13]) {
    const [x, y, z] = placed(hotel, [-HOTEL.deep / 2, 0, along]);
    sites.push({ ...hotel, position: new THREE.Vector3(x, y, z) });
  }
  byDrop.push({ site: hotel, wide: HOTEL.wide, deep: HOTEL.deep });
  for (const { progress } of LODGE) {
    const site = {
      position: beside(progress, edgesAt(progress).right.to),
      heading: PASS.at(progress).heading,
    };
    byDrop.push({ site, wide: 9.8, deep: 7.5 });
  }
  groups.push(put(addHotel, hotel));
  const wide = 6;
  signs.add([
    placed(hotel, [0.35, 9.6, wide]),
    placed(hotel, [0.35, 9.6, -wide]),
    placed(hotel, [0.35, 9.6 + wide * 320 / 512, -wide]),
    placed(hotel, [0.35, 9.6 + wide * 320 / 512, wide]),
  ], GRAND);

  const [x, z] = [42, -42];
  const position = new THREE.Vector3(x, landHeight(x, z), z);
  groups.push(put(addGroomer, { position, heading: 1.4 }));

  addStreet(solid, glow);
  const moving = [...buildPistes(solid), ...buildLifts(solid, glow)];
  const frames = solid.build(seeThrough(new THREE.MeshLambertMaterial()));
  frames.castShadow = frames.receiveShadow = true;
  const lights = glow.build(seeThrough(new THREE.MeshBasicMaterial()));
  buildings = groups;
  return [...groups, ...moving, frames, lights, signs.build()];
}

/** For every frame. */
export function updateSkiTown() {
  const { far } = scene.fog as THREE.Fog;
  for (const group of buildings) {
    group.visible = group.position.distanceTo(camera.position) < far + REACH;
  }
  const now = performance.now() / 1000;
  updateSkiers(now);
  updateLifts(now);
}
