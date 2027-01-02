/**
 * Buildings like those in the ski villages of the Australian Alps: weatherboard
 * in the colours of snow gums, rubble stone, and roofs of corrugated iron that the
 * snow slides off. A few are newer, in cedar. Where they stand is in ski_town.ts.
 *
 * Stone always goes all the way down to the ground. It never stands on wood.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { luck, type Place } from "./boxes.ts";
import type { Kit, Surface } from "./kit.ts";

const BOARDS = [0xb4beb5, 0x93a4b4, 0xbcae98, 0x98a392, 0xc6cac6, 0xa59a90];
const CEDAR = [0xa9683a, 0x935a35, 0xb57a48];
const IRON = [0xa9beb3, 0x7f99b5, 0xbcc3c4, 0x80928a, 0xa9604a];
export const GREEN_IRON = IRON[0];
export const RUBBLE = 0xdccfc2;
const TRIM = 0xc9cbc0;
const DARK = 0x33383b;
const POSTS = 0x6a5644;
const SNOW = 0xf3f8fb;
const WARM = 0xffd58a;
const UNLIT = 0x33424e;
const BULB = 0xffe0a0;

/** A floor, and what the ground floor stands on. */
export const FLOOR = 2.7;
export const FOOT = 0.5;
export const EAVES = 0.9;

/** How many metres of a wall, across and up, one picture of it covers. */
const COVERS: Partial<Record<Surface, [number, number]>> = {
  boards: [8, 3.6],
  rubble: [6, 3],
  planks: [4, 4],
  iron: [5, 5],
};

/** A box whose sides are of something that repeats. */
export function addWalls(
  kit: Kit,
  [deep, high, wide]: Place,
  color: number,
  [x, y, z]: Place,
  surface: Surface,
) {
  const [most, tall] = COVERS[surface]!;
  for (const way of [-1, 1]) {
    const lid = new THREE.PlaneGeometry(deep, wide).rotateX(-way * Math.PI / 2);
    kit.add(lid, color, [x, y + way * high / 2, z]);
  }
  for (let side = 0; side < 4; side++) {
    const [across, out] = side % 2 ? [deep, wide / 2] : [wide, deep / 2];
    const columns = Math.ceil(across / most);
    const rows = Math.ceil(high / tall);
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        const from = [i * most, j * tall];
        const w = Math.min(most, across - from[0]);
        const h = Math.min(tall, high - from[1]);
        const g = new THREE.PlaneGeometry(w, h);
        scale(g, w / most, h / tall);
        g.translate(from[0] + w / 2 - across / 2, from[1] + h / 2, out)
          .rotateY(Math.PI / 2 - side * Math.PI / 2);
        kit.add(g, color, [x, y - high / 2, z], { surface });
      }
    }
  }
}

/** Use only this much of the picture. */
function scale(g: THREE.BufferGeometry, u: number, v: number) {
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  }
}

/** Snow on the iron: how thick, and how wide the pieces are that slide off. */
const SNOW_DEPTH = 0.26;
const PIECE = 2.2;

interface Slope {
  /** The middle of its upper edge, and which way it falls: 0 is along z. */
  at: Place;
  turn: number;
  long: number;
  /** How far out it goes, and how far down that is. */
  run: number;
  fall: number;
  color: number;
  /** How much of it still has snow on it, from the top. */
  snow?: number;
  /** There's another one on the other side, which it has to meet. */
  isRidge?: boolean;
}

/** One sheet of corrugated iron. */
export function addSlope(
  kit: Kit,
  { at, turn, long, run, fall, color, snow = 0.62, isRidge = false }: Slope,
) {
  const down = Math.hypot(run, fall);
  const angle = Math.atan2(fall, run);
  /** So much further up, the tops of two that are this thick meet. */
  const further = (thick: number) => isRidge ? thick * fall / run : 0;
  const [most] = COVERS.iron!;
  for (let from = 0; from < long - 0.01; from += most) {
    const w = Math.min(most, long - from);
    const more = further(0.05);
    const g = new THREE.BoxGeometry(w, 0.1, down + more);
    scale(g, w / most, 1);
    g.translate(from + w / 2 - long / 2, 0, (down - more) / 2).rotateX(angle)
      .rotateY(turn);
    kit.add(g, color, at, { surface: "iron" });
  }
  if (snow === 0) return;
  const pieces = Math.max(1, Math.round((long - 0.2) / PIECE));
  const w = (long - 0.2) / pieces;
  for (let i = 0; i < pieces; i++) {
    const uneven = luck(i, at[1] * 7, turn + long) - 0.5;
    const far = down * Math.min(0.97, snow + 0.1 * uneven);
    const more = further(SNOW_DEPTH);
    const g = new THREE.BoxGeometry(w, SNOW_DEPTH, far + more)
      .translate(
        (i + 0.5) * w - (long - 0.2) / 2,
        SNOW_DEPTH / 2,
        (far - more) / 2,
      )
      .rotateX(angle).rotateY(turn);
    kit.add(g, SNOW, at);
  }
}

interface Roof {
  /** Its ridge goes towards the road, and not along it. */
  isFacing: boolean;
  color: number;
  /** What's under it at both ends. */
  wall: number;
  surface?: Surface;
  snow?: number;
  /** How far it sticks out past those walls. */
  ends?: number;
}
/** Two slopes, with their eaves, and the walls below them at the ends. */
export function addIronRoof(
  kit: Kit,
  [across, rise, length]: Place,
  at: Place,
  { isFacing, color, wall, surface = "boards", snow, ends = EAVES }: Roof,
) {
  const [x, y, z] = at;
  const turn = isFacing ? 0 : Math.PI / 2;
  for (const side of [0, Math.PI]) {
    addSlope(kit, {
      ...{ at: [x, y + rise, z], turn: turn + side, long: length },
      ...{ run: across / 2, fall: rise, color, snow, isRidge: true },
    });
  }
  const half = across / 2 - EAVES;
  const low = rise * EAVES * 2 / across;
  const shape = new THREE.Shape([
    new THREE.Vector2(-half, 0),
    new THREE.Vector2(half, 0),
    new THREE.Vector2(half, low),
    new THREE.Vector2(0, rise - 0.06),
    new THREE.Vector2(-half, low),
  ]);
  const thick = length - 2 * ends;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: false,
  }).translate(0, 0, -thick / 2);
  const uv = g.getAttribute("uv");
  const [wide, tall] = COVERS[surface]!;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.min(
      1,
      Math.max(0, 0.5 + uv.getX(i) / Math.max(wide, across)),
    );
    uv.setXY(i, u, Math.min(1, Math.max(0, uv.getY(i) / Math.max(tall, rise))));
  }
  kit.add(isFacing ? g.rotateY(Math.PI / 2) : g, wall, at, { surface });
  // Boards along the edges of the gables.
  for (const end of [-1, 1]) {
    for (const way of [-1, 1]) {
      const out = end * (length / 2 + 0.02);
      const spot = (aside: number, up: number): Place =>
        isFacing ? [x + out, y + up, z + aside] : [x + aside, y + up, z + out];
      kit.beam(
        spot(way * across / 2, -0.1),
        spot(-way * 0.08, rise - 0.06),
        0.2,
        TRIM,
      );
    }
  }
}

/** A square roof that comes to a point, with snow on the top of it. */
function addHip(
  kit: Kit,
  half: number,
  rise: number,
  at: Place,
  color: number,
) {
  const add = (
    [wide, high]: [number, number],
    up: number,
    look: number,
    surface: Surface,
  ) =>
    kit.add(
      new THREE.ConeGeometry(wide * Math.SQRT2, high, 4).rotateY(Math.PI / 4),
      look,
      [at[0], at[1] + up + high / 2, at[2]],
      { surface },
    );
  add([half, rise], 0, color, "iron");
  // Its edge is inside the iron, and it gets thicker from there.
  const part = 0.62;
  const deep = Math.min(0.24, rise * 0.25);
  add(
    [half * part + 0.03, rise * part + deep],
    rise * (1 - part) - 0.04,
    SNOW,
    "plain",
  );
}

/** A lookout, with a vent on its roof. Its foot is at this place. */
function addLookout(
  kit: Kit,
  [wide, high]: [wide: number, high: number],
  [x, y, z]: Place,
  wall: number,
  iron: number,
  hasWindows: boolean,
) {
  addWalls(kit, [wide, high, wide], wall, [x, y + high / 2, z], "boards");
  const top = y + high;
  for (let side = 0; hasWindows && side < 4; side++) {
    const way = side * Math.PI / 2;
    const add = (thick: number, size: number, color: number, isLit = false) =>
      kit.add(
        new THREE.BoxGeometry(thick, size, size + 0.25)
          .translate(wide / 2, top - 0.95, 0).rotateY(way),
        color,
        [x, 0, z],
        { isLit },
      );
    add(0.14, 1.1, DARK);
    add(0.2, 0.9, WARM, true);
  }
  const rise = wide * 0.42;
  addHip(kit, wide / 2 + 0.55, rise, [x, top, z], iron);
  const vent = wide * 0.3;
  const up = top + rise * 0.74;
  kit.box([vent, 0.9, vent], DARK, [x, up + 0.35, z]);
  for (let i = 0; i < 3; i++) {
    kit.box([vent + 0.1, 0.1, vent + 0.1], TRIM, [x, up + 0.1 + i * 0.28, z]);
  }
  addHip(kit, vent / 2 + 0.22, 0.5, [x, up + 0.8, z], iron);
}

export interface House {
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
export function addWindow(
  kit: Kit,
  side: 0 | 1 | -1,
  [along, y]: [along: number, y: number],
  [wide, high]: [wide: number, high: number],
  house: { wide: number },
  isLit: boolean,
  frame = DARK,
  panes = 2,
  /** How far forward the wall is there. */
  front = 0,
) {
  const part = (
    [thick, tall, long]: [out: number, high: number, along: number],
    [out, up, on]: [out: number, up: number, on: number],
    color: number,
    lit = false,
  ) => {
    const options = { isLit: lit };
    if (side === 0) {
      const x = front + out;
      kit.box([thick, tall, long], color, [x, y + up, along + on], options);
    } else {
      const z = side * (house.wide / 2 + out);
      kit.box([long, tall, thick], color, [along + on, y + up, z], options);
    }
  };
  part([0.14, high + 0.2, wide + 0.2], [0.02, 0, 0], frame);
  part([0.14, high, wide], [0.05, 0, 0], isLit ? WARM : UNLIT, isLit);
  for (let i = 1; i < panes; i++) {
    part([0.1, high, 0.08], [0.1, 0, (i / panes - 0.5) * wide], frame);
  }
  part([0.26, 0.09, wide + 0.24], [0.12, -high / 2 - 0.1, 0], SNOW);
}

/** The front of a shop, all glass, under an iron verandah. */
function addShop(
  kit: Kit,
  wide: number,
  iron: number,
  door: number,
  front = 0,
) {
  const y = FOOT + FLOOR * 0.45;
  for (const way of [-1, 1]) {
    addWindow(
      kit,
      0,
      [way * wide * 0.25, y],
      [wide * 0.25, 1.7],
      { wide },
      true,
      DARK,
      3,
      front,
    );
  }
  kit.box([0.14, 2.2, 1.3], door, [front + 0.06, FOOT + 1, 0]);
  kit.box([0.14, 1.1, 0.8], WARM, [front + 0.09, FOOT + 1.4, 0], {
    isLit: true,
  });
  addVerandah(kit, wide, FOOT + FLOOR + 0.1, iron);
}

/** Held up by brackets, so that there are no posts for cars to hit. */
function addVerandah(kit: Kit, wide: number, y: number, iron: number) {
  addSlope(kit, {
    ...{ at: [0, y, 0], turn: Math.PI / 2, long: wide + 0.3 },
    ...{ run: 1.15, fall: 0.5, color: iron, snow: 0.55 },
  });
  for (let i = 0; i < 4; i++) {
    const z = (i / 3 - 0.5) * (wide - 0.5);
    kit.beam([0, y - 1.1, z], [0.95, y - 0.48, z], 0.13, POSTS);
  }
  for (let z = -wide / 2; z <= wide / 2 + 0.01; z += wide / 10) {
    kit.box([0.14, 0.14, 0.14], BULB, [1.12, y - 0.62, z], { isLit: true });
  }
}

/** Posts and a rail along the edge of a deck. */
function addDeck(
  kit: Kit,
  [from, to]: [from: number, to: number],
  y: number,
  rail: number,
) {
  const [long, middle] = [to - from, (from + to) / 2];
  kit.box([1, 0.16, long], POSTS, [0.5, y, middle]);
  kit.box([0.12, 0.1, long], rail, [0.95, y + 1, middle]);
  for (const up of [0.35, 0.67]) {
    kit.box([0.04, 0.04, long], rail, [0.95, y + up, middle]);
  }
  const posts = Math.max(1, Math.round(long / 1.5));
  for (let i = 0; i <= posts; i++) {
    kit.box([0.11, 1, 0.11], rail, [0.95, y + 0.5, from + i * long / posts]);
  }
  kit.box([0.24, 0.08, long], SNOW, [0.95, y + 1.08, middle]);
  for (const z of [from + 0.2, to - 0.2]) {
    kit.beam([0, y - 0.9, z], [0.85, y - 0.1, z], 0.14, POSTS);
  }
}

/** How many floors there are below the road, where the land falls away. */
const floorsBelow = ({ footing }: House) =>
  Math.max(0, Math.min(3, Math.floor((footing - 4) / FLOOR)));

/** From the ground up to there. It's a little wider than what's on top of it. */
function addStone(kit: Kit, { wide, deep, footing }: House, top: number) {
  addWalls(
    kit,
    [deep + 0.16, top + footing, wide + 0.16],
    RUBBLE,
    [-deep / 2, (top - footing) / 2, 0],
    "rubble",
  );
}

/** At the back, on every floor. */
function addBackWindows(
  kit: Kit,
  house: House,
  wall: (floor: number) => number,
) {
  const { wide, floors, seed } = house;
  const columns = Math.round(wide / 2.9);
  for (let floor = -floorsBelow(house); floor < floors; floor++) {
    for (let i = 0; i < columns; i++) {
      const isLit = luck(seed + 7, floor, i) < 0.4;
      const across = 0.9 + 0.5 * luck(seed, floor, i + 60);
      const y = FOOT + (floor + 0.52) * FLOOR;
      const z = (i + 0.5) * wide / columns - wide / 2;
      const x = wall(floor);
      kit.box([0.14, 1.45, across + 0.2], DARK, [x - 0.02, y, z]);
      kit.box([0.14, 1.25, across], isLit ? WARM : UNLIT, [x - 0.06, y, z], {
        isLit,
      });
    }
  }
}

/** All in weatherboard, with roofs at all heights, and hardly two alike. */
function addWeatherboard(kit: Kit, house: House) {
  const { wide, deep, floors, seed, hasShop } = house;
  const pick = (from: number[], n: number) =>
    from[Math.floor(luck(seed, n) * from.length)];
  const [wall, iron] = [pick(BOARDS, 1), pick(IRON, 2)];
  const height = FOOT + floors * FLOOR;
  const middle = -deep / 2;
  const way = luck(seed, 3) < 0.5 ? -1 : 1;
  const foot = FOOT - floorsBelow(house) * FLOOR;
  addStone(kit, house, foot);
  addWalls(
    kit,
    [deep, height - foot, wide],
    wall,
    [middle, (height + foot) / 2, 0],
    "boards",
  );
  addBackWindows(kit, house, () => -deep);
  // Stone up the corners, as far as the top of the ground floor.
  const pier = FOOT + FLOOR - 0.06;
  for (const side of [-1, 1]) {
    addWalls(
      kit,
      [0.9, pier + house.footing, 0.9],
      RUBBLE,
      [-0.26, (pier - house.footing) / 2, side * (wide / 2 - 0.3)],
      "rubble",
    );
  }

  const isFacing = luck(seed, 4) < 0.4;
  const roof = { color: iron, wall };
  const rise = isFacing
    ? wide * (0.34 + 0.1 * luck(seed, 5))
    : deep * (0.36 + 0.08 * luck(seed, 5));
  const size: Place = isFacing
    ? [wide + 2 * EAVES, rise, deep + 2 * EAVES]
    : [deep + 2 * EAVES, rise, wide + 0.9];
  addIronRoof(kit, size, [middle, height, 0], {
    ...{ ...roof, isFacing, ends: isFacing ? EAVES : 0.45 },
  });
  const loft = height + rise * 0.3;
  if (isFacing) {
    addWindow(kit, 0, [0, loft + 0.2], [1.3, 1], house, true);
  } else {
    // A smaller gable across it, to one side. It comes out past the eaves.
    const part = wide * 0.44;
    const z = way * wide * 0.2;
    const [front, back] = [EAVES + 0.12, -3.2];
    const [low, high] = [height - 0.9, height + 0.75];
    const at: Place = [(front + back) / 2, (low + high) / 2, z];
    addWalls(kit, [front - back, high - low, part], wall, at, "boards");
    addIronRoof(
      kit,
      [part + 1.8, part * 0.4, front - back + 0.7],
      [at[0], high, z],
      { ...roof, isFacing: true, ends: 0.35 },
    );
    const y = height + 0.05;
    kit.box([0.14, 1.2, 1.6], DARK, [front + 0.02, y, z]);
    kit.box([0.14, 1, 1.4], WARM, [front + 0.05, y, z], { isLit: true });
    kit.box([0.1, 1, 0.08], DARK, [front + 0.1, y, z]);
  }

  // Windows of all sizes, and not in rows.
  const columns = Math.round(wide / 3.1);
  for (let floor = hasShop ? 1 : 0; floor < floors; floor++) {
    const y = FOOT + (floor + 0.5) * FLOOR;
    for (let i = 0; i < columns; i++) {
      const n = luck(seed, floor, i + 20);
      if (n < 0.12) continue;
      const across = 0.7 + 1.2 * luck(seed, floor, i + 30);
      const high = across > 1.4 ? 1.1 : 0.8 + 0.6 * n;
      const shift = 0.7 * (luck(seed, floor, i + 40) - 0.5);
      const along = (i + 0.5) * wide / columns - wide / 2 + shift;
      const up = y + 0.3 * (luck(seed, floor, i + 50) - 0.5);
      const isLit = luck(seed, floor, i) < 0.72;
      // Clear of the door, and of the stone at the corners.
      if (floor === 0 && Math.abs(along) < across / 2 + 0.8) continue;
      if (Math.abs(along) + across / 2 > wide / 2 - 1) continue;
      const panes = across > 1.4 ? 3 : 2;
      addWindow(kit, 0, [along, up], [across, high], house, isLit, DARK, panes);
    }
    for (const side of [-1, 1] as const) {
      for (const along of [-deep * 0.28, -deep * 0.72]) {
        const isLit = luck(seed + side, floor, along) < 0.6;
        const across = 0.8 + 0.6 * luck(seed, floor, along + side);
        addWindow(kit, side, [along, y], [across, 1.1], house, isLit);
      }
    }
  }
  // Over a shop there's a verandah, which needs the room.
  const hasDeck = floors > (hasShop ? 2 : 1);
  if (hasDeck) {
    const edge = way * (wide / 2 - 0.1);
    const inner = -way * wide * 0.02;
    addDeck(
      kit,
      [Math.min(edge, inner), Math.max(edge, inner)],
      FOOT + (floors - 1) * FLOOR,
      POSTS,
    );
  }
  const door = pick([0x8c3b2e, 0x3f5d55, 0x54636f], 8);
  if (hasShop) addShop(kit, wide, iron, door);
  else {
    kit.box([0.14, 2.1, 1.1], door, [0.05, FOOT + 1.05, 0]);
    if (!hasDeck) addVerandah(kit, wide * 0.4, FOOT + FLOOR, iron);
  }

  if (luck(seed, 9) < 0.42) {
    addLookout(
      kit,
      [3.3, 4 + rise * 0.55],
      [-deep * 0.62, height - 0.5, -way * (wide / 2 - 2)],
      wall,
      iron,
      true,
    );
  }
  // A chimney, through the roof or up the back wall, between the windows. That
  // one can be seen all the way down, so it starts at the ground.
  const isInside = luck(seed, 12) < 0.6;
  const top = height + rise + 0.9;
  const bottom = isInside ? height - 0.5 : -house.footing;
  const side = way *
    (isInside ? wide * 0.27 : wide / Math.round(wide / 2.9) / 2);
  const at: Place = [
    isInside ? -deep * 0.72 : -deep - 0.4,
    (top + bottom) / 2,
    side,
  ];
  addWalls(kit, [1.1, top - bottom, 1.05], RUBBLE, at, "rubble");
  kit.box([1.3, 0.24, 1.25], SNOW, [at[0], top + 0.1, side]);
}

/** Boxes of cedar on a stone base, with big windows. Each floor is out of line. */
function addCedar(kit: Kit, house: House) {
  const { wide, deep, floors, seed, hasShop } = house;
  const wood = CEDAR[Math.floor(luck(seed, 1) * CEDAR.length)];
  const iron = IRON[3];
  const height = FOOT + floors * FLOOR;
  const middle = -deep / 2;
  // Stone up to the top of the ground floor.
  addStone(kit, house, FOOT + FLOOR);
  addBackWindows(kit, house, (floor) => floor < 1 ? -deep - 0.08 : -deep);
  for (let floor = 1; floor < floors; floor++) {
    const y = FOOT + (floor + 0.5) * FLOOR;
    const parts = 2;
    for (let i = 0; i < parts; i++) {
      const out = (floor + i + seed) % 2 ? 0.55 : 0.12;
      const long = wide / parts;
      const z = (i - 0.5) * long;
      addWalls(kit, [deep + out, FLOOR, long], wood, [
        ...[middle + out / 2, y, z] as const,
      ], "planks");
      const end = Math.sign(z) * 0.08;
      kit.box([deep + out + 0.24, 0.14, long + 0.08], DARK, [
        ...[middle + out / 2, y - FLOOR / 2, z + end] as const,
      ]);
      const isLit = luck(seed, floor, i) < 0.75;
      const at: Place = [out + 0.04, y + 0.05, z];
      kit.box([0.14, 1.9, long * 0.68], DARK, at);
      kit.box([0.14, 1.7, long * 0.68 - 0.2], isLit ? WARM : UNLIT, [
        ...[at[0] + 0.04, at[1], z] as const,
      ], { isLit });
      for (const bar of [-0.12, 0.14]) {
        kit.box([0.12, 1.7, 0.08], DARK, [at[0] + 0.1, at[1], z + bar * long]);
      }
    }
    for (const side of [-1, 1] as const) {
      addWindow(
        kit,
        side,
        [-deep * 0.45, y],
        [deep * 0.4, 1.5],
        house,
        luck(seed + side, floor) < 0.6,
        DARK,
        3,
      );
    }
  }
  // Battens up one end, out from the wall and past the roof.
  const way = luck(seed, 3) < 0.5 ? -1 : 1;
  for (let i = 0; i < 4; i++) {
    const high = height - FOOT - FLOOR + 1.9 + 0.5 * luck(seed, i, 5);
    const z = way * (wide / 2 - 0.12 - i * 0.2);
    kit.box([1.1, high, 0.09], wood, [0.5, FOOT + FLOOR + high / 2, z]);
  }
  // One slope, high at the front.
  const fall = 1.5;
  const steep = (fall + 0.1) / (deep + 2 * EAVES);
  const under = (x: number) => fall - (EAVES - x) * steep;
  const wedge = new THREE.ExtrudeGeometry(
    new THREE.Shape([
      new THREE.Vector2(-deep, 0),
      new THREE.Vector2(0.12, 0),
      new THREE.Vector2(0.12, under(0.12)),
      new THREE.Vector2(-deep, under(-deep)),
    ]),
    { depth: wide, bevelEnabled: false },
  ).translate(0, 0, -wide / 2);
  kit.add(wedge, wood, [0, height, 0]);
  addSlope(kit, {
    ...{ at: [EAVES, height + fall, 0], turn: -Math.PI / 2, long: wide + 1 },
    ...{ run: deep + 2 * EAVES, fall: fall + 0.1, color: iron, snow: 0.8 },
  });
  kit.box([0.12, 0.34, wide + 1.1], DARK, [EAVES, height + fall - 0.1, 0]);
  for (const z of [-0.5, 0]) {
    const flue = new THREE.CylinderGeometry(0.17, 0.17, 3.4, 8);
    kit.add(flue, 0xa9b1b5, [-deep * 0.6, height + 1.7, way * -2 + z]);
  }
  const front = 0.08;
  if (hasShop) addShop(kit, wide, iron, 0x3b4245, front);
  else {
    kit.box([0.14, 2.1, 1.2], wood, [front + 0.05, FOOT + 1.05, 0]);
    for (const z of [-2.6, 2.6]) {
      addWindow(
        kit,
        0,
        [z, FOOT + 1.4],
        [1.9, 1.2],
        house,
        z > 0,
        DARK,
        2,
        front,
      );
    }
  }
}

/** About this many of them are new. */
const NEW = 0.28;
export function addHouse(kit: Kit, house: House) {
  const isNew = house.floors > 1 && luck(house.seed, 11) < NEW;
  (isNew ? addCedar : addWeatherboard)(kit, house);
}

/** Five floors high, behind the lodge. */
export const HOTEL = { wide: 34, deep: 11, floors: 5, footing: 16 };
/** On the side of the valley, it has more of them below the road. */
const FLOORS_BELOW = 4;
/** How high its walls are, and the roof on top of that. */
export const HOTEL_HIGH = FOOT + HOTEL.floors * FLOOR;
const HOTEL_RISE = 5.6;
/** One wide, low gable, with a balcony all along every floor. */
export function addHotel(kit: Kit) {
  const { wide, deep, floors, footing } = HOTEL;
  const pale = 0xe4e4dc;
  const brown = 0x9a8271;
  const below = FLOORS_BELOW * FLOOR;
  const middle = -deep / 2;
  addWalls(kit, [deep + 1.6, footing - below, wide + 1], RUBBLE, [
    ...[middle, -(footing + below) / 2, 0] as const,
  ], "rubble");
  const top = HOTEL_HIGH - FLOOR;
  kit.box([deep, top, wide], pale, [middle, top / 2, 0]);
  // The top floor and the gable are of wood.
  addWalls(
    kit,
    [deep, FLOOR, wide],
    brown,
    [middle, top + FLOOR / 2, 0],
    "boards",
  );
  addIronRoof(
    kit,
    [wide + 2 * EAVES, HOTEL_RISE, deep + 2 * EAVES + 1.2],
    [middle, HOTEL_HIGH, 0],
    { isFacing: true, color: GREEN_IRON, wall: brown, snow: 0.72 },
  );
  kit.box([deep + 0.6, below, wide], pale, [middle - 0.3, -below / 2, 0]);
  for (let floor = -FLOORS_BELOW; floor < floors; floor++) {
    const y = (floor + 0.55) * FLOOR;
    for (const side of [-1, 1] as const) {
      for (const along of [-6, -9]) {
        const isLit = luck(along, floor, side) < 0.6;
        addWindow(kit, side, [along, y], [1.5, 1.4], HOTEL, isLit);
      }
    }
    // Both the front and the back. The front of some can't be seen from the road.
    for (const way of floor < 0 ? [-1] : [1, -1]) {
      const face = way > 0 ? 0 : -deep - (floor < 0 ? 0.6 : 0);
      const bays = 11;
      for (let i = 0; i < bays; i++) {
        const z = (i - (bays - 1) / 2) * 3;
        // The newer rooms are in front of these.
        if (way > 0 && z > wide / 2 - 6) continue;
        const isLit = luck(i, floor, 7 + way) < 0.68;
        kit.box([0.1, 1.8, 2], DARK, [face + way * 0.03, y, z]);
        kit.box([0.1, 1.6, 1.8], isLit ? WARM : UNLIT, [
          ...[face + way * 0.07, y, z] as const,
        ], { isLit });
        kit.box([0.1, 1.6, 0.08], DARK, [face + way * 0.1, y, z + 0.3]);
      }
      if (floor === 0 || floor === floors - 1) continue;
      const at = floor * FLOOR + 0.25;
      const out = face + way * 1.2;
      kit.box([1.3, 0.2, wide - 0.1], pale, [face + way * 0.6, at, 0]);
      kit.box([0.08, 0.1, wide], pale, [out, at + 1, 0]);
      kit.box([0.04, 0.05, wide], pale, [out, at + 0.65, 0]);
      kit.box([0.04, 0.05, wide], pale, [out, at + 0.35, 0]);
      kit.box([0.34, 0.09, wide + 0.1], SNOW, [out, at + 1.08, 0]);
      for (let i = 0; i <= bays; i++) {
        const z = (i - bays / 2) * 3;
        kit.box([0.24, FLOOR, 0.3], pale, [out, at + FLOOR / 2, z]);
      }
    }
  }
  // Newer rooms at one end, in cedar, with battens up the front.
  const [long, high] = [6.5, HOTEL_HIGH + 2.6];
  const z = wide / 2 - 1.5;
  addWalls(kit, [deep - 1, high + footing, long], CEDAR[1], [
    ...[middle + 1.95, (high - footing) / 2, z] as const,
  ], "planks");
  kit.box([deep - 0.4, 0.3, long + 0.6], DARK, [middle + 1.95, high, z]);
  kit.box([deep - 0.8, 0.34, long + 0.2], SNOW, [middle + 1.95, high + 0.3, z]);
  const front = middle + 1.95 + (deep - 1) / 2;
  for (let floor = 0; floor <= floors; floor++) {
    const y = (floor + 0.55) * FLOOR;
    kit.box([0.14, 1.9, 3.4], DARK, [front + 0.02, y, z - 1]);
    kit.box([0.14, 1.7, 3.2], WARM, [front + 0.06, y, z - 1], { isLit: true });
  }
  for (let i = 0; i < 7; i++) {
    const up = high + 0.6 + 0.9 * luck(i, 3);
    kit.box([0.5, up, 0.1], CEDAR[2], [front + 0.2, up / 2, z + 1.2 + i * 0.3]);
  }
}

/** How high the middle of the clocks is. */
export const CLOCK_FACE = 13.3;
/** A lookout like those on the houses, but much taller, and with clocks. */
export function addClockTower(kit: Kit) {
  const wall = BOARDS[0];
  const [low, top] = [5, 16.4];
  addWalls(kit, [5, low + 11, 5], RUBBLE, [0, (low - 11) / 2, 0], "rubble");
  addLookout(kit, [4.4, top - low], [0, low, 0], wall, IRON[1], false);
  // A little roof all round, below the clocks.
  for (const turn of [0, 1, 2, 3]) {
    const way = turn * Math.PI / 2;
    addSlope(kit, {
      at: [Math.sin(way) * 2.1, 10.9, Math.cos(way) * 2.1],
      ...{ turn: way, long: 5.9, run: 0.95, fall: 0.6 },
      ...{ color: IRON[1], snow: 0.5 },
    });
    const frame = new THREE.CylinderGeometry(1.68, 1.68, 0.1, 20)
      .rotateZ(Math.PI / 2).translate(2.22, CLOCK_FACE, 0);
    const face = new THREE.CylinderGeometry(1.5, 1.5, 0.1, 20)
      .rotateZ(Math.PI / 2).translate(2.27, CLOCK_FACE, 0);
    const hand = (long: number, angle: number) =>
      new THREE.BoxGeometry(0.08, long, 0.17).translate(0, long / 2, 0)
        .rotateX(angle).translate(2.37, CLOCK_FACE, 0);
    kit.add(frame.rotateY(way), DARK);
    kit.add(face.rotateY(way), 0xfff0c8, [0, 0, 0], { isLit: true });
    kit.add(hand(1.2, 0.5).rotateY(way), 0x22262b);
    kit.add(hand(0.8, 2.3).rotateY(way), 0x22262b);
  }
  // The hall behind it.
  addWalls(kit, [12.1, 11.6, 7.2], RUBBLE, [-8.05, -5.2, 0], "rubble");
  addWalls(kit, [12, 5.4, 7], wall, [-8, 3.3, 0], "boards");
  addIronRoof(kit, [8.8, 3.6, 13.8], [-8, 6, 0], {
    ...{ isFacing: true, color: IRON[1], wall },
  });
  [-4.5, -8, -11.5].forEach((along, i) => {
    for (const side of [-1, 1] as const) {
      addWindow(
        kit,
        side,
        [along, 3],
        [1.5, 1.5 + 0.5 * (i % 2)],
        { wide: 7 },
        true,
      );
    }
  });
}
