/**
 * The shapes that a car is made of: a frame that's always there, and panels
 * that come off. A little rally car, facing +z, laid out from the ground up.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Cars tumble around the middle of the body, not the wheels. */
export const PIVOT = 0.6;
/** The ends of the exhausts, tucked under each rear corner. */
export const EXHAUSTS = [-0.6, 0.6].map((x) => ({ x, y: 0.28, z: -1.75 }));
const EXHAUST_LENGTH = 0.4;

const BLACK = 0x17191d;
const CARBON = 0x24272d;
const STEEL = 0x8d96a3;
const RIM = 0xd9dee4;
const UNDERSIDE = 0x7b8189;
const STRIPE = 0xf6f8fa;
const CAGE = 0xc6ccd4;
const ENGINE = 0x565d67;
const ENGINE_TOP = 0xc23a2e;
const SEAT = 0x8a2630;
const OVERALLS = 0x35598f;
const HELMET = 0xf2f4f6;
/** For the paint to tint. */
const PLAIN = 0xffffff;

export const WHEEL_RADIUS = 0.38;
export const SPOKES = 5;
export const WHEEL_WIDTH = 0.35;
export const WHEEL_X = 0.85;
export const WHEEL_Z = 1.1;
export type Position = [x: number, y: number, z: number];
type Point = [z: number, y: number];

/** Ready to be merged with others: a plain list of triangles in one colour. */
export function part(
  geometry: THREE.BufferGeometry,
  color: number,
  [x, y, z]: Position = [0, 0, 0],
) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute("uv");
  g.translate(x, y, z);
  const { r, g: green, b } = new THREE.Color(color);
  const count = g.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, green, b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export const box = (size: Position, color: number, at: Position) =>
  part(new THREE.BoxGeometry(...size), color, at);

/** A cylinder lying along z. */
export const tube = (
  radius: number,
  length: number,
  color: number,
  at: Position,
) =>
  part(
    new THREE.CylinderGeometry(radius, radius, length, 14).rotateX(Math.PI / 2),
    color,
    at,
  );

/** A bar from one place to another. */
export function strut(
  from: Position,
  to: Position,
  radius: number,
  color: number,
) {
  const a = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(a);
  const g = new THREE.CylinderGeometry(radius, radius, along.length(), 6);
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      along.clone().normalize(),
    ),
  );
  const middle = a.addScaledVector(along, 0.5);
  return part(g, color, [middle.x, middle.y, middle.z]);
}

/** A shape seen from the side, with rounded edges, centred on x = 0. */
function slab(shape: THREE.Shape, width: number, bevel: number) {
  return new THREE.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments: 12,
  }).translate(0, 0, bevel - width / 2).rotateY(-Math.PI / 2);
}

/** The top of the body, from the tail to the nose. */
const TOP: Point[] = [
  [-1.7, 0.8],
  [-1.62, 0.9],
  [-1.2, 0.93],
  [0.7, 0.92],
  [1.35, 0.83],
  [1.64, 0.68],
  [1.7, 0.56],
];
const ARCH_RADIUS = 0.43;

/** The bottom of the body. */
const LOW = 0.36;

/** The top of the body between two places. */
function topBetween(from: number, to: number): Point[] {
  const heightAt = (z: number) => {
    const i = TOP.findIndex(([end]) => end >= z);
    const [z1, y1] = TOP[Math.max(0, i - 1)];
    const [z2, y2] = TOP[i];
    return z2 === z1 ? y2 : y1 + (y2 - y1) * (z - z1) / (z2 - z1);
  };
  return [
    [from, heightAt(from)],
    ...TOP.filter(([z]) => z > from && z < to),
    [to, heightAt(to)],
  ];
}

const outline = (points: Point[]) =>
  new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));

/** Part of the side of the body, with room for any wheels. */
function sidePanel(from: number, to: number, x: number, width: number) {
  const shape = outline(topBetween(from, to));
  shape.lineTo(to, LOW);
  for (const z of [WHEEL_Z, -WHEEL_Z]) {
    if (z < from || z > to) continue;
    shape.lineTo(z + ARCH_RADIUS, LOW);
    shape.absarc(z, WHEEL_RADIUS, ARCH_RADIUS, 0, Math.PI, false);
    shape.lineTo(z - ARCH_RADIUS, LOW);
  }
  shape.lineTo(from, LOW);
  shape.closePath();
  return part(slab(shape, width, 0.03), PLAIN, [x, 0, 0]);
}

/** A thin lid along the top of the body. */
function lid(from: number, to: number) {
  const top = topBetween(from, to);
  const under = top.map(([z, y]): Point => [z, y - 0.05]).reverse();
  return part(slab(outline([...top, ...under]), 1.22, 0.012), PLAIN);
}

/** Two stripes along a lid. */
const stripes = (from: number, to: number) =>
  [-0.17, 0.17].flatMap((x) => {
    const path = topBetween(from, to);
    return path.slice(1).map(([z2, y2], i) => {
      const [z1, y1] = path[i];
      return part(
        new THREE.BoxGeometry(0.2, 0.012, Math.hypot(z2 - z1, y2 - y1) + 0.01)
          .rotateX(-Math.atan2(y2 - y1, z2 - z1)),
        STRIPE,
        [x, (y1 + y2) / 2 + 0.004, (z1 + z2) / 2],
      );
    });
  });

/** The black edge of a wheel arch. */
function flare(side: number, end: number) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.5, -0.05, Math.PI + 0.05, false);
  shape.absarc(0, 0, ARCH_RADIUS, Math.PI + 0.05, -0.05, true);
  shape.closePath();
  return part(slab(shape, 0.17, 0.02), CARBON, [
    side * 0.9,
    WHEEL_RADIUS,
    end * WHEEL_Z,
  ]);
}

/** The corners of the windows, on the left: front and back, from the bottom. */
const CABIN = {
  bottom: [[0.68, 0.88, 0.72], [0.68, 0.88, -1.42]] as Position[],
  top: [[0.53, 1.25, 0.12], [0.53, 1.25, -0.82]] as Position[],
};
/** Where the doors end. The pillar between the side windows starts there. */
const DOOR_FRONT = 0.6;
const DOOR_BACK = -0.6;
const mirrored = ([x, y, z]: Position): Position => [-x, y, z];

function pane(...[p, q, r, s]: Position[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([p, q, r, p, r, s].flat(), 3),
  );
  g.computeVertexNormals();
  return part(g, PLAIN);
}

/** What each part of a car is made of. */
export const KINDS = ["paint", "trim", "glass"] as const;
export type Kind = typeof KINDS[number];
type Shapes = Partial<Record<Kind, THREE.BufferGeometry[]>>;

function frame(): Shapes {
  const { bottom, top } = CABIN;
  const roof = outline([[-0.9, 1.22], [0.18, 1.22], [0.1, 1.3], [-0.82, 1.3]]);
  const sides = [-1, 1];
  const bar = (from: Position, to: Position) => strut(from, to, 0.028, CAGE);
  const cage = sides.flatMap((w) => [
    bar([w * 0.6, 0.42, -0.4], [w * 0.5, 1.2, -0.4]),
    bar([w * 0.5, 1.2, -0.4], [w * 0.5, 1.2, 0.08]),
    bar([w * 0.5, 1.2, 0.08], [w * 0.62, 0.86, 0.62]),
    bar([w * 0.62, 0.86, 0.62], [w * 0.62, 0.42, 0.66]),
    bar([w * 0.5, 1.2, -0.4], [w * 0.5, 0.75, -1.4]),
    // Across the doorway.
    bar([w * 0.64, 0.46, 0.62], [w * 0.62, 0.84, -0.38]),
    bar([w * 0.64, 0.46, -0.4], [w * 0.62, 0.84, 0.6]),
    // Along the bottom, and out to the nose.
    bar([w * 0.62, 0.42, -1.5], [w * 0.62, 0.42, 0.66]),
    bar([w * 0.46, 0.44, 0.66], [w * 0.46, 0.54, 1.56]),
    bar([w * 0.62, 0.84, 0.64], [w * 0.5, 0.6, 1.5]),
  ]);
  return {
    paint: [
      part(slab(roof, 1.14, 0.03), PLAIN),
      ...sides.flatMap((w) => [
        ...bottom.map(([x, y, z], i) =>
          strut(
            [w * x, y, z],
            [w * top[i][0], top[i][1], top[i][2]],
            0.04,
            PLAIN,
          )
        ),
        strut(
          [w * 0.68, 0.88, DOOR_BACK],
          [w * 0.53, 1.25, DOOR_BACK + 0.05],
          0.035,
          PLAIN,
        ),
        sidePanel(-1.66, -0.62, w * 0.74, 0.24),
      ]),
    ],
    trim: [
      ...cage,
      bar([-0.5, 1.2, -0.4], [0.5, 1.2, -0.4]),
      bar([-0.5, 1.2, 0.08], [0.5, 1.2, 0.08]),
      bar([-0.58, 0.5, -0.4], [0.5, 1.18, -0.4]),
      box([1.24, 0.05, 2.9], BLACK, [0, 0.39, 0]), // floor
      box([1.24, 0.04, 3.2], UNDERSIDE, [0, 0.34, 0]),
      box([1.6, 0.04, 1.2], UNDERSIDE, [0, 0.34, 0]),
      ...sides.map((w) => box([0.12, 0.09, 1.2], CARBON, [w * 0.88, 0.38, 0])),
      ...sides.map((w) => flare(w, -1)),
      // Under the bonnet.
      box([0.6, 0.28, 0.56], ENGINE, [0, 0.58, 1]),
      ...sides.map((w) =>
        box([0.17, 0.07, 0.5], ENGINE_TOP, [w * 0.17, 0.75, 1])
      ),
      ...sides.map((w) => tube(0.035, 0.5, STEEL, [w * 0.36, 0.62, 1])),
      box([1, 0.26, 0.06], STEEL, [0, 0.57, 1.44]), // radiator
      box([0.26, 0.2, 0.24], BLACK, [-0.46, 0.6, 0.86]), // battery
      box([1.3, 0.2, 0.08], BLACK, [0, 0.6, 1.56]),
      box([1.24, 0.46, 0.05], CARBON, [0, 0.63, 0.7]), // behind the engine
      // In the cabin.
      box([1.2, 0.12, 0.18], CARBON, [0, 0.83, 0.56]),
      ...sides.flatMap((w) => [
        box([0.42, 0.14, 0.46], SEAT, [w * 0.31, 0.48, -0.1]),
        box([0.42, 0.56, 0.1], SEAT, [w * 0.31, 0.76, -0.34]),
      ]),
      part(
        new THREE.TorusGeometry(0.12, 0.018, 6, 16).rotateX(-0.4),
        BLACK,
        [0.31, 0.86, 0.36],
      ),
      box([0.34, 0.34, 0.22], OVERALLS, [0.31, 0.72, -0.16]),
      ...[-0.17, 0.17].map((x) =>
        strut(
          [0.31 + x, 0.84, -0.12],
          [0.31 + x * 0.6, 0.86, 0.33],
          0.045,
          OVERALLS,
        )
      ),
      part(new THREE.SphereGeometry(0.145, 14, 10), HELMET, [
        0.31,
        1.03,
        -0.13,
      ]),
      box([0.2, 0.07, 0.08], BLACK, [0.31, 1.04, -0.02]),
      // In the boot.
      box([1.2, 0.4, 0.05], CARBON, [0, 0.6, -0.72]),
      tube(0.17, 0.5, SEAT, [0, 0.6, -1.1]),
      box([0.36, 0.2, 0.36], ENGINE, [0.4, 0.52, -1.15]),
      box([1.5, 0.2, 0.05], BLACK, [0, 0.7, -1.69]), // around the tail lights
      ...EXHAUSTS.flatMap(({ x, y, z }) => [
        tube(0.11, EXHAUST_LENGTH, STEEL, [x, y, z + EXHAUST_LENGTH / 2]),
        tube(0.08, 0.01, BLACK, [x, y, z - 0.003]),
      ]),
    ],
  };
}

/** Everything that comes off. For the left and right, side is 1 or -1. */
const door = (side: number): Shapes => ({
  paint: [
    sidePanel(DOOR_BACK, DOOR_FRONT, side * 0.8, 0.11),
    // In to the window, or there would be a gap.
    box([0.14, 0.05, DOOR_FRONT - DOOR_BACK], PLAIN, [
      side * 0.71,
      0.89,
      (DOOR_FRONT + DOOR_BACK) / 2,
    ]),
    box([0.2, 0.11, 0.12], PLAIN, [side * 0.8, 0.99, 0.5]), // mirror
  ],
  trim: [box([0.02, 0.035, 0.16], BLACK, [side * 0.86, 0.78, -0.42])],
});
const wing = (side: number): Shapes => ({
  paint: [sidePanel(0.62, 1.64, side * 0.74, 0.24)],
  trim: [flare(side, 1)],
});
function sideWindow(side: number): Shapes {
  const { bottom: [a, b], top: [c, d] } = CABIN;
  return {
    glass: [
      side > 0
        ? pane(a, b, d, c)
        : pane(mirrored(b), mirrored(a), mirrored(c), mirrored(d)),
    ],
  };
}
const SHAPES = {
  windowLeft: sideWindow(1),
  windowRight: sideWindow(-1),
  windscreen: {
    glass: [
      pane(
        mirrored(CABIN.bottom[0]),
        CABIN.bottom[0],
        CABIN.top[0],
        mirrored(CABIN.top[0]),
      ),
    ],
  },
  rearWindow: {
    glass: [
      pane(
        CABIN.bottom[1],
        mirrored(CABIN.bottom[1]),
        mirrored(CABIN.top[1]),
        CABIN.top[1],
      ),
    ],
  },
  bonnet: {
    paint: [lid(0.74, 1.64)],
    trim: [
      ...stripes(0.76, 1.63),
      ...[-1, 1].map((w) =>
        box([0.22, 0.02, 0.3], BLACK, [w * 0.46, 0.885, 1.02])
      ),
    ],
  },
  boot: { paint: [lid(-1.7, -1.3)], trim: stripes(-1.62, -1.44) },
  doorLeft: door(1),
  doorRight: door(-1),
  wingLeft: wing(1),
  wingRight: wing(-1),
  frontBumper: {
    paint: [
      part(
        slab(
          outline([[1.5, 0.62], [1.66, 0.62], [1.71, 0.56], [1.68, LOW], [
            1.5,
            LOW,
          ]]),
          1.74,
          0.02,
        ),
        PLAIN,
      ),
    ],
    trim: [
      box([1.7, 0.04, 0.3], CARBON, [0, 0.35, 1.62]), // splitter
      box([0.8, 0.16, 0.05], BLACK, [0, 0.5, 1.7]), // grille
      box([0.84, 0.03, 0.06], STEEL, [0, 0.5, 1.7]),
      ...[-1, 1].map((w) =>
        box([0.24, 0.14, 0.06], BLACK, [w * 0.6, 0.48, 1.69])
      ),
    ],
  },
  rearBumper: {
    paint: [
      part(
        slab(
          outline([[-1.7, 0.6], [-1.56, 0.6], [-1.56, 0.42], [-1.7, 0.42]]),
          1.72,
          0.02,
        ),
        PLAIN,
      ),
    ],
    trim: [
      box([1.5, 0.08, 0.1], CARBON, [0, 0.42, -1.67]),
      ...[-0.3, -0.1, 0.1, 0.3].map((x) =>
        box([0.03, 0.14, 0.32], CARBON, [x, 0.35, -1.62])
      ),
    ],
  },
  spoiler: {
    paint: [box([1.76, 0.05, 0.36], PLAIN, [0, 1.24, -1.62])],
    trim: [-1, 1].flatMap((w) => [
      box([0.04, 0.2, 0.38], CARBON, [w * 0.87, 1.2, -1.62]),
      box([0.06, 0.32, 0.12], CARBON, [w * 0.5, 1.07, -1.6]),
    ]),
  },
} satisfies Record<string, Shapes>;

export type Panel = keyof typeof SHAPES;
export const PANELS = Object.keys(SHAPES) as Panel[];

/**
 * All of one kind in one shape, so that a whole car is quick to draw. Lists
 * which corners belong to each panel, so that they can be left out.
 */
function assemble(kind: Kind) {
  const all: [Panel | null, Shapes][] = [
    [null, frame()],
    ...PANELS.map((p): [Panel, Shapes] => [p, SHAPES[p]]),
  ];
  const ranges = new Map<Panel | null, { start: number; count: number }>();
  const shapes: THREE.BufferGeometry[] = [];
  let start = 0;
  for (const [panel, { [kind]: some }] of all) {
    if (!some) continue;
    const count = some.reduce(
      (n, g) => n + g.getAttribute("position").count,
      0,
    );
    ranges.set(panel, { start, count });
    shapes.push(...some);
    start += count;
  }
  return { geometry: mergeGeometries(shapes), ranges };
}
const WHOLE = {
  paint: assemble("paint"),
  trim: assemble("trim"),
  glass: assemble("glass"),
};

/** One kind of a car's parts, of which panels can be taken off. */
export function createBody(kind: Kind) {
  const { geometry: whole, ranges } = WHOLE[kind];
  const geometry = new THREE.BufferGeometry();
  // Only the list of corners to draw is this car's own.
  for (const name in whole.attributes) {
    geometry.setAttribute(name, whole.attributes[name]);
  }
  const { count } = whole.getAttribute("position");
  const corners = new THREE.BufferAttribute(new Uint32Array(count), 1);
  geometry.setIndex(corners);
  return {
    geometry,
    showWithout(lost: Set<Panel>) {
      let next = 0;
      for (const [panel, { start, count }] of ranges) {
        if (panel && lost.has(panel)) continue;
        for (let i = 0; i < count; i++) corners.setX(next++, start + i);
      }
      corners.needsUpdate = true;
      geometry.setDrawRange(0, next);
    },
  };
}

/** Everything in one shape, wheels too, for when it's all in one color. */
export function createWholeCar() {
  const wheels = [-1, 1].flatMap((side) =>
    [-1, 1].map((end) =>
      WHEEL.clone().rotateY(side < 0 ? Math.PI : 0)
        .translate(side * WHEEL_X, WHEEL_RADIUS, end * WHEEL_Z)
    )
  );
  return mergeGeometries([
    ...KINDS.map((kind) => WHOLE[kind].geometry),
    ...wheels,
  ]);
}

/** A panel by itself, around its own middle. */
function loosePiece(panel: Panel) {
  const shapes: Shapes = SHAPES[panel];
  const bounds = new THREE.Box3();
  const merged = KINDS.flatMap((kind) => {
    const some = shapes[kind];
    if (!some) return [];
    const geometry = mergeGeometries(some);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    return [{ kind, geometry }];
  });
  const middle = bounds.getCenter(new THREE.Vector3());
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  for (const { geometry } of merged) {
    geometry.translate(-middle.x, -middle.y, -middle.z);
  }
  return { parts: merged, middle, half };
}
export const LOOSE = Object.fromEntries(
  PANELS.map((p) => [p, loosePiece(p)]),
) as Record<Panel, ReturnType<typeof loosePiece>>;

/** Lying along x, with the rim facing +x. */
function wheelShape() {
  const half = WHEEL_WIDTH / 2;
  const profile = [
    [0.27, -half],
    [0.35, -half],
    [WHEEL_RADIUS, -half + 0.04],
    [WHEEL_RADIUS, half - 0.04],
    [0.35, half],
    [0.27, half],
    [0.26, half - 0.1],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  // From spinning about y to spinning about x, with +y becoming +x.
  const lay = (g: THREE.BufferGeometry) => g.rotateZ(-Math.PI / 2);
  const spokes = Array.from({ length: SPOKES }, (_, i) => i).flatMap((i) =>
    [-0.16, 0.16].map((apart) =>
      part(
        new THREE.BoxGeometry(0.05, 0.25, 0.05).translate(0, 0.14, 0)
          .rotateX(i * Math.PI * 2 / SPOKES + apart),
        RIM,
        [half - 0.04, 0, 0],
      )
    )
  );
  return mergeGeometries([
    part(lay(new THREE.LatheGeometry(profile, 22)), BLACK),
    part(
      lay(new THREE.CylinderGeometry(0.28, 0.28, WHEEL_WIDTH - 0.14, 18)),
      0x30343b,
    ),
    part(
      lay(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 16)),
      STEEL, // brake disc
      [half - 0.07, 0, 0],
    ),
    part(
      new THREE.TorusGeometry(0.26, 0.022, 6, 22).rotateY(Math.PI / 2),
      RIM,
      [half - 0.01, 0, 0],
    ),
    ...spokes,
    part(lay(new THREE.CylinderGeometry(0.05, 0.06, 0.07, 10)), RIM, [
      half - 0.02,
      0,
      0,
    ]),
  ]);
}

export const WHEEL = wheelShape();
