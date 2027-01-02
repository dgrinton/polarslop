/**
 * The ski town round the lodge: houses along both sides of the road, a hotel
 * and a clock tower. Which of them stop cars is in shared/mountain.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { rightOf } from "../shared/guide.ts";
import {
  edgesAt,
  frontOf,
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
import {
  addClockTower,
  addHotel,
  addHouse,
  CLOCK_FACE,
  FLOOR,
  FOOT,
  HOTEL,
  HOTEL_HIGH,
  type House,
} from "./houses.ts";
import { Kit, seeThrough } from "./kit.ts";
import { dimmed, lampLit } from "./night.ts";
import { buildPistes, isOnPiste, updateSkiers } from "./pistes.ts";
import { camera, NOT_REFLECTED, scene } from "./scene.ts";
import { buildLifts, isUnderLift, updateLifts } from "./ski_lifts.ts";

const STONE = 0x7f8588;
const DARK_WOOD = 0x4a3325;
const SNOW = 0xf3f8fb;
const UNLIT = 0x33424e;
const BULBS = [0xffe0a0, 0xff6a4a, 0xffe0a0, 0x6ad0ff, 0xffe0a0, 0x7be08a];

const SIGNS = [
  { big: "SKI HIRE", small: "boards · boots · sleds", color: "#1f5f96" },
  { big: "BAKERY", small: "pies · pasties · lamingtons", color: "#8a4a20" },
  { big: "CAFÉ KRILL", small: "hot chocolate", color: "#a8322a" },
  { big: "HOTEL", small: "counter meals", color: "#274d3a" },
  { big: "PIZZA", small: "extra anchovies", color: "#b5391f" },
  { big: "APRÈS BAR", small: "open late", color: "#5a2d78" },
  { big: "TICKETS", small: "lift passes", color: "#c07a12" },
  { big: "HOT CHIPS", small: "chicken salt", color: "#7a5a1a" },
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
      // They're lit up, but not as brightly as by the sun.
      dimmed(
        seeThrough(
          new THREE.MeshBasicMaterial({ map: this.#pictures.texture }),
        ),
        "color",
        0.7,
      ),
    );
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
  const { x, y, z, heading } = frontOf(progress, wide, side);
  return {
    position: new THREE.Vector3(x, y, z),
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
  // It stands on the edge of the verandah.
  const y = FOOT + FLOOR - 0.3;
  signs.add(flat(1.1, y, 1.9, 1.15), sign);
  solid.add([0.1, 1.25, 3.9], placed(site, [1.03, y + 0.57, 0]), DARK_WOOD, {
    heading: site.heading,
  });
  const z = from * (wide / 2 - 0.5);
  const [low, near, far] = [3.9, 0.6, 3.3];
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
  const build = (site: Site, house: House) => {
    sites.push(site);
    groups.push(put((kit) => addHouse(kit, house), site));
  };
  const floorsOf = (height: number) => Math.round((height - FOOT) / FLOOR);

  TOWN_HOUSES.forEach(({ progress, length, height }, i) => {
    const site = frontAt(progress, length, "right");
    const floors = floorsOf(height);
    byDrop.push({ site, wide: length, deep: 8 });
    build(site, {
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
    build(site, {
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
    build(site, { wide, deep: 7.5, floors, seed: i + 50, footing: 5 });
  });
  HUTS_BELOW.forEach(([progress, below], i) => {
    const { x, z } = beside(progress, edgesAt(progress).right.to + below);
    if (isUnderLift(x, z, 9)) return;
    const turn = 0.6 * (luck(i, 34) - 0.5);
    const site = onLand(x, z, PASS.at(progress).heading + turn);
    const [wide, floors] = [7.5 + 2 * luck(i, 35), 2 + Math.round(luck(i, 36))];
    build(site, { wide, deep: 7.5, floors, seed: i + 110, footing: 14 });
  });
  RIDGE.forEach(([x, z], i) => {
    if (isUnderLift(x, z, 7) || isOnPiste(x, z, 6)) return;
    // They look out over the bowl, to those who come down the mountain.
    const site = onLand(x, z, -1.2 + 0.4 * (luck(i, 41) - 0.5));
    build(site, {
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
  // In the gable.
  const [half, low] = [4.6, HOTEL_HIGH + 0.3];
  const high = low + 2 * half * 160 / 512;
  signs.add([
    placed(hotel, [0.95, low, half]),
    placed(hotel, [0.95, low, -half]),
    placed(hotel, [0.95, high, -half]),
    placed(hotel, [0.95, high, half]),
  ], GRAND);

  const [x, z] = [42, -42];
  const position = new THREE.Vector3(x, landHeight(x, z), z);
  groups.push(put(addGroomer, { position, heading: 1.4 }));

  addStreet(solid, glow);
  const moving = [...buildPistes(solid), ...buildLifts(solid, glow)];
  const frames = solid.build(
    lampLit(seeThrough(new THREE.MeshLambertMaterial())),
  );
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
