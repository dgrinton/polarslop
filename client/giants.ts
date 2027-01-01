/**
 * Two giants near the freeway, each bigger than any building in the city: one
 * asleep on a hillside, and a machine being repaired in a yard in town. Both lie
 * down, as the camera never sees anything that's higher up than itself.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { COUNTRYSIDE, STREET } from "../shared/freeway.ts";
import { Boxes, luck, pictures, type Place, SIGN_FONT } from "./boxes.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** Shapes in several colours, that are drawn together. */
class Parts {
  #shapes: THREE.BufferGeometry[] = [];

  add(shape: THREE.BufferGeometry, color: number) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute("uv");
    const count = g.getAttribute("position").count;
    const { r, g: green, b } = new THREE.Color(color);
    const colors = Array.from({ length: count }, () => [r, green, b]).flat();
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.deleteAttribute("normal");
    g.computeVertexNormals();
    this.#shapes.push(g);
  }

  build(material: THREE.Material) {
    const mesh = new THREE.Mesh(mergeGeometries(this.#shapes), material);
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  }
}

const painted = () =>
  new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
const shining = () =>
  new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

// ---- The monster

/**
 * From its nose to the tip of its tail, which is curled round in front of it:
 * where it lies, and half as wide and as high as it is there.
 */
const SPINE: [x: number, z: number, wide: number, high: number][] = [
  [-32, -661, 3.5, 3],
  [-29, -655, 5.5, 4.6],
  [-25, -648, 7.2, 6.4],
  [-19, -641, 7.6, 7.4],
  [-10, -633, 8.5, 9],
  [-2, -622, 12, 13],
  [4, -606, 16, 17],
  [7, -587, 18.5, 20],
  [6, -567, 17, 18],
  [0, -548, 13, 14],
  [-11, -534, 10.5, 11],
  [-25, -529, 8.5, 9],
  [-38, -535, 7, 7.5],
  [-45, -549, 5.8, 6],
  [-47, -566, 4.6, 4.8],
  [-46, -584, 3.5, 3.6],
  [-44, -601, 2.3, 2.4],
  [-43, -615, 0.5, 0.5],
];
const SKIN = 0x59655f;
const HIDE = 0x4b5650;
const CLAW = 0xb9b29c;
/** So many slices, and corners round each of them. */
const SLICES = 120;
const ROUND = 16;
/** Its back glows as it breathes. In seconds, and metres. */
const BREATH = 7;
const SWELL = 0.025;
/** It peeps every so often, for this long. */
const PEEP_EVERY = 12;
const PEEP = 4;

const line = new THREE.CatmullRomCurve3(
  SPINE.map(([x, z]) => new THREE.Vector3(x, 0, z)),
);
/** How wide and high it is, from its nose (0) to its tail (1). */
function girthAt(t: number) {
  const on = Math.min(SPINE.length - 1.001, t * (SPINE.length - 1));
  const i = Math.floor(on);
  const mix = (n: 2 | 3) =>
    SPINE[i][n] + (SPINE[i + 1][n] - SPINE[i][n]) * (on - i);
  return { wide: mix(2), high: mix(3) };
}

/** Where its middle is, resting on the ground, and which ways it goes. */
function spineAt(t: number) {
  const { wide, high } = girthAt(t);
  const at = line.getPoint(t);
  const along = line.getTangent(t);
  const right = new THREE.Vector3(along.z, 0, -along.x);
  // Evened out, as it's too stiff to follow every dip.
  let ground = 0;
  for (let n = -4; n <= 4; n++) {
    const p = line.getPoint(Math.max(0, Math.min(1, t + n * 0.012)));
    ground += COUNTRYSIDE.groundAt(p.x, p.z) / 9;
  }
  at.y = ground + high * 0.55;
  return { at, along, right, wide, high };
}

/** Whether a tree or a house there would stick out of it. */
export const isUnderMonster = (() => {
  const spots = Array.from({ length: 60 }, (_, i) => {
    const { x, z } = line.getPoint(i / 59);
    return { x, z, far: girthAt(i / 59).wide + 5 };
  });
  return (x: number, z: number) =>
    spots.some((s) => Math.hypot(x - s.x, z - s.z) < s.far);
})();

/** A lumpy tube. Each ring is a middle, and how far it goes across and up. */
function tube(
  rings: { at: THREE.Vector3; across: THREE.Vector3; up: THREE.Vector3 }[],
  rough = 0.07,
) {
  const points: number[] = [];
  const faces: number[] = [];
  rings.forEach(({ at, across, up }, i) => {
    for (let j = 0; j < ROUND; j++) {
      const angle = j / ROUND * 2 * Math.PI;
      const bump = 1 + rough * (2 * luck(i, j, at.x) - 1);
      const p = at.clone()
        .addScaledVector(across, Math.cos(angle) * bump)
        .addScaledVector(up, Math.sin(angle) * bump);
      points.push(p.x, p.y, p.z);
      if (i === 0) continue;
      const [a, b] = [(i - 1) * ROUND, i * ROUND];
      const k = (j + 1) % ROUND;
      faces.push(a + j, a + k, b + j, b + j, a + k, b + k);
    }
  });
  // Close both ends.
  const last = (rings.length - 1) * ROUND;
  for (let j = 2; j < ROUND; j++) {
    faces.push(0, j, j - 1, last, last + j - 1, last + j);
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setIndex(faces);
}

/** A leg or an arm, bent at each of its places, and this thick there. */
function limb(places: [...Place, thick: number][]) {
  const curve = new THREE.CatmullRomCurve3(
    places.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  const count = 14;
  return tube(
    Array.from({ length: count + 1 }, (_, i) => {
      const t = i / count;
      const on = Math.min(places.length - 1.001, t * (places.length - 1));
      const n = Math.floor(on);
      const thick = places[n][3] + (places[n + 1][3] - places[n][3]) * (on - n);
      const along = curve.getTangent(t);
      const across = new THREE.Vector3(0, 1, 0).cross(along).normalize();
      const up = along.clone().cross(across);
      return {
        at: curve.getPoint(t),
        across: across.multiplyScalar(thick),
        up: up.multiplyScalar(thick),
      };
    }),
  );
}

/** A jagged leaf, one metre high. */
function plate() {
  const side = [
    [0.3, 0],
    [0.36, 0.2],
    [0.5, 0.3],
    [0.36, 0.38],
    [0.42, 0.58],
    [0.25, 0.6],
    [0.2, 0.8],
    [0.1, 0.82],
  ];
  const mirrored = side.map(([x, y]) => [-x * 0.85, y * 0.94]).reverse();
  const shape = new THREE.Shape(
    [...side, [0.05, 1], ...mirrored].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  return new THREE.ExtrudeGeometry(shape, {
    ...{ depth: 0.05, bevelEnabled: true, bevelSegments: 1 },
    ...{ bevelSize: 0.03, bevelThickness: 0.04 },
  }).translate(0, 0, -0.025);
}

const glowingPlates = new THREE.MeshLambertMaterial({
  ...{ vertexColors: true, side: THREE.DoubleSide, emissive: 0x1478ff },
});

/** What moves. */
const moving: { monster?: THREE.Group; lids?: THREE.Mesh; time: number } = {
  time: 0,
};

function buildMonster() {
  const skin = new Parts();
  const plates = new Parts();
  const eyes = new Parts();
  skin.add(
    tube(Array.from({ length: SLICES + 1 }, (_, i) => {
      const { at, right, wide, high } = spineAt(i / SLICES);
      const up = new THREE.Vector3(0, high, 0);
      return { at, across: right.clone().multiplyScalar(wide), up };
    })),
    SKIN,
  );

  // Three rows of plates, the biggest in the middle of its back.
  const turn = new THREE.Matrix4();
  for (let n = 0; n < 25; n++) {
    const t = 0.2 + n * 0.026;
    const { at, along, right, wide, high } = spineAt(t);
    const size = 3 + 19 * Math.exp(-(((t - 0.43) / 0.15) ** 2));
    for (const side of [-1, 0, 1]) {
      const s = side ? size * 0.5 : size * (n % 2 ? 0.82 : 1);
      const lean = side * 0.4;
      const up = new THREE.Vector3(0, Math.cos(lean), 0)
        .addScaledVector(right, Math.sin(lean));
      const forward = along.clone().negate();
      turn.makeBasis(forward, up, forward.clone().cross(up));
      const foot = at.clone().addScaledVector(up, high * 0.93)
        .addScaledVector(right, side * wide * 0.28);
      const shape = plate().scale(s, s, s).applyMatrix4(turn);
      plates.add(
        shape.translate(foot.x, foot.y, foot.z),
        side ? 0x7c867c : 0xa3ab9c,
      );
    }
  }

  // Places beside it, this far forward and aside, and above its middle.
  const beside = (t: number, aside: number, up: number): Place => {
    const { at, right, wide, high } = spineAt(t);
    const p = at.clone().addScaledVector(right, aside * wide);
    return [p.x, p.y + up * high, p.z];
  };
  // On the side that faces the road. The other can't be seen.
  const WEST = Math.sign(-spineAt(0.4).right.x);
  /** A claw that points the same way as that part of a limb. */
  const addClaws = (foot: Place, way: number, size: number) => {
    for (const n of [-1, 0, 1]) {
      const angle = way + n * 0.45;
      const claw = new THREE.ConeGeometry(size * 0.28, size, 5)
        .rotateX(Math.PI / 2 + 0.25).rotateY(angle);
      const reach = size * 1.1;
      skin.add(
        claw.translate(
          foot[0] + Math.sin(angle) * reach,
          foot[1],
          foot[2] + Math.cos(angle) * reach,
        ),
        CLAW,
      );
    }
  };
  const leg = (
    hip: number,
    [knee, ankle, toes]: [number, number, number][],
    thick: [number, number, number, number],
    claw: number,
  ) => {
    const places = [[hip, WEST * 0.55, 0.1], knee, ankle, toes]
      .map(([t, aside, up], i) =>
        [...beside(t, aside * (i ? WEST : 1), up), thick[i]] as [
          ...Place,
          number,
        ]
      );
    skin.add(limb(places), HIDE);
    const [from, to] = [places[2], places[3]];
    const way = Math.atan2(to[0] - from[0], to[2] - from[2]);
    addClaws([to[0], to[1], to[2]], way, claw);
  };
  leg(0.5, [[0.43, 1.35, 0.1], [0.47, 1.6, -0.4], [0.4, 1.8, -0.5]], [
    11,
    10,
    6,
    4.5,
  ], 6);
  leg(0.31, [[0.34, 1.35, -0.1], [0.3, 1.7, -0.35], [0.26, 1.9, -0.45]], [
    5.5,
    4.5,
    3.4,
    2.8,
  ], 4);

  // Its head: brows, cheeks, nostrils and teeth.
  for (const side of [-1, 1]) {
    const spot = (t: number, aside: number, up: number) =>
      beside(t, side * aside, up);
    skin.add(
      limb([
        [...spot(0.05, 0.5, 0.75), 0.9],
        [...spot(0.1, 0.62, 0.95), 1.9],
        [...spot(0.16, 0.6, 0.9), 1.4],
      ]),
      HIDE,
    );
    skin.add(
      limb([
        [...spot(0.01, 0.75, -0.25), 0.9],
        [...spot(0.08, 0.95, -0.2), 1.3],
        [...spot(0.16, 0.95, -0.05), 2.2],
      ]),
      HIDE,
    );
    const [x, y, z] = spot(0.003, 0.45, 0.6);
    skin.add(
      new THREE.IcosahedronGeometry(0.7, 0).translate(x, y, z),
      0x111514,
    );
    for (let n = 0; n < 9; n++) {
      const [x, y, z] = spot(0.005 + n * 0.014, 1.02, -0.02);
      const size = n % 3 ? 1.3 : 2.1;
      skin.add(
        new THREE.ConeGeometry(size * 0.3, size, 4).rotateX(Math.PI)
          .translate(x, y, z),
        0xd8d2bc,
      );
    }
    const eye = spot(0.105, 0.93, 0.42);
    eyes.add(
      new THREE.IcosahedronGeometry(1.25, 1).translate(...eye),
      0xffa21f,
    );
  }
  const monster = new THREE.Group();
  const lids = eyes.build(shining());
  monster.add(skin.build(painted()), plates.build(glowingPlates), lids);
  moving.monster = monster;
  moving.lids = lids;
  return monster;
}

/** Breathe, and now and then open an eye. */
export function updateGiants(dt: number) {
  const { monster, lids } = moving;
  if (!monster || !lids) return;
  moving.time = (moving.time + dt) % (BREATH * PEEP_EVERY);
  const breath = 0.5 - 0.5 * Math.cos(moving.time / BREATH * 2 * Math.PI);
  // From the ground below it, more or less.
  const ground = COUNTRYSIDE.groundAt(SPINE[7][0], SPINE[7][1]);
  monster.scale.y = 1 + SWELL * breath;
  monster.position.y = -ground * SWELL * breath;
  glowingPlates.emissiveIntensity = 0.04 + 0.6 * breath ** 2;
  lids.visible = moving.time % PEEP_EVERY < PEEP;
}

// ---- The machine

/** Where its yard is, over two blocks by four, and half its size. */
export const YARD = { x: 216, z: -216, wide: 47.5, long: 101.5 };
/** The yard is above the streets, which go on below it. */
const YARD_HEIGHT = 2.5;
const PAINT = 0xd9dde4;
const BLUE = 0x2b57b8;
const CRIMSON = 0xc4302b;
const GOLD = 0xf0b429;
const JOINT = 0x3a3f4b;
const STEEL = 0xd98a2b;
/** How far its chest has been lifted up off the ground. */
const LIFTED = 0.3;
/** From its heels to its hips. It's twice that to the top of its head. */
const HIPS = 84;

/** A box that gets narrower, or wider, towards its top. */
function block(
  [wide, deep]: [number, number],
  [topWide, topDeep]: [number, number],
  high: number,
  [x, y, z]: Place,
  shift = 0,
) {
  const g = new THREE.BoxGeometry(1, high, 1);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const isTop = p.getY(i) > 0;
    p.setX(i, p.getX(i) * (isTop ? topWide : wide));
    p.setZ(i, p.getZ(i) * (isTop ? topDeep : deep) + (isTop ? shift : 0));
  }
  return g.translate(x, y + high / 2, z);
}

/** Made standing up, facing +z, and then laid on its back with its head south. */
function buildMachine() {
  const legs = [new Parts(), new Parts()] as const;
  const body = [new Parts(), new Parts()] as const;
  for (const s of [-1, 1]) {
    const [solid, glow] = legs;
    const x = s * 13;
    solid.add(block([14, 27], [11, 15], 9, [x, 0, 4], -4), CRIMSON);
    solid.add(block([9, 9], [9, 9], 6, [x, 8, 0]), JOINT);
    solid.add(block([14, 17], [11, 13], 30, [x, 11, 0]), PAINT);
    solid.add(block([7, 4], [9, 3], 24, [x, 15, 8.5], -1.5), BLUE);
    solid.add(block([10, 10], [10, 10], 9, [x, 39, 0]), JOINT);
    solid.add(block([11, 6], [7, 3], 11, [x, 39, 7]), GOLD);
    solid.add(block([11, 12], [14, 16], 32, [x, 46, 0]), PAINT);
    solid.add(block([3, 1.5], [3, 1.5], 20, [x, 52, 7.6]), BLUE);
    solid.add(block([10, 10], [10, 10], 9, [x * 0.9, 76, 0]), JOINT);
    for (const y of [22, 26, 30]) {
      solid.add(block([8, 2], [8, 2], 1.6, [x, y, -8]), JOINT);
    }
    glow.add(block([1, 0.6], [1, 0.6], 18, [x + s * 6.3, 18, 4]), 0x35d6ff);
  }
  const [solid, glow] = body;
  // From here on, up from its hips.
  solid.add(block([20, 15], [24, 16], 10, [0, -4, 0]), PAINT);
  solid.add(block([9, 4], [7, 3], 15, [0, -9, 8.5]), CRIMSON);
  for (const s of [-1, 1]) {
    solid.add(block([12, 3], [10, 2], 15, [s * 12, -11, 8.5]), PAINT);
  }
  solid.add(block([18, 13], [16, 12], 9, [0, 5, 0]), JOINT);
  solid.add(block([22, 16], [26, 18], 10, [0, 12, 0]), CRIMSON);
  solid.add(block([28, 19], [40, 22], 20, [0, 21, 0]), BLUE);
  solid.add(block([40, 22], [26, 15], 7, [0, 41, 0]), PAINT);
  for (const s of [-1, 1]) {
    // Vents, and the panels of its chest.
    solid.add(block([11, 3], [13, 2], 9, [s * 11.5, 30, 11]), GOLD);
    for (const y of [31.5, 34, 36.5]) {
      solid.add(block([9, 1], [9, 1], 1.2, [s * 11.5, y, 12.6]), JOINT);
    }
    // Arms, a little way off its sides.
    const x = s * 30;
    solid.add(block([8, 8], [8, 8], 8, [s * 23, 32, 0]), JOINT);
    solid.add(block([15, 20], [18, 17], 19, [x, 27, 0]), PAINT);
    solid.add(block([16, 21], [16, 21], 2.5, [x, 29, 0]), CRIMSON);
    solid.add(block([9, 9], [10, 10], 19, [x + s, 10, 0]), JOINT);
    solid.add(block([13, 14], [11, 12], 24, [x + s * 2, -12, 1]), PAINT);
    solid.add(block([3, 9], [3, 7], 18, [x + s * 8.5, -9, 1]), BLUE);
    solid.add(block([8, 9], [10, 10], 10, [x + s * 2, -21, 1]), JOINT);
    for (const n of [-1.5, -0.5, 0.5, 1.5]) {
      const finger: Place = [x + s * 2 + n * 2.3, -28, 2.5 - Math.abs(n)];
      solid.add(block([1.8, 2], [2, 3], 8, finger), JOINT);
    }
    // What it flies with.
    solid.add(block([9, 8], [11, 7], 28, [s * 9, 14, -13]), JOINT);
  }
  // A light in its chest, and its head: like a bear's, with a visor.
  solid.add(
    new THREE.CylinderGeometry(5.4, 5.4, 3, 8).rotateX(Math.PI / 2)
      .translate(0, 27, 11),
    PAINT,
  );
  glow.add(
    new THREE.CylinderGeometry(3.8, 3.8, 1, 8).rotateX(Math.PI / 2)
      .translate(0, 27, 12.8),
    0x35d6ff,
  );
  solid.add(block([8, 8], [8, 8], 6, [0, 46, 0]), JOINT);
  solid.add(block([13, 15], [17, 17], 9, [0, 51, 0]), PAINT);
  solid.add(block([17, 17], [13, 13], 10, [0, 60, 0]), PAINT);
  solid.add(block([9, 8], [7, 4], 7, [0, 51, 9]), PAINT);
  solid.add(block([4, 2], [5, 2], 2.6, [0, 55, 12.4]), JOINT);
  solid.add(block([17.4, 4], [16, 4], 4.6, [0, 59.4, 7.2]), JOINT);
  for (const s of [-1, 1]) {
    glow.add(block([5, 1], [5.6, 1], 2, [s * 4, 60.6, 9.2], -0.3), 0xffe27a);
    solid.add(
      new THREE.CylinderGeometry(3.6, 3.6, 4, 10).rotateX(Math.PI / 2)
        .translate(s * 7.5, 69.5, 0),
      PAINT,
    );
    solid.add(
      new THREE.CylinderGeometry(2.2, 2.2, 1, 10).rotateX(Math.PI / 2)
        .translate(s * 7.5, 69.5, 2.3),
      CRIMSON,
    );
  }
  solid.add(block([2.4, 6], [1, 2], 14, [0, 65, 1], -4), CRIMSON);

  const upper = new THREE.Group().add(
    solid.build(painted()),
    glow.build(shining()),
  );
  upper.position.y = HIPS;
  upper.rotation.x = LIFTED;
  const machine = new THREE.Group().add(
    upper,
    legs[0].build(painted()),
    legs[1].build(shining()),
  );
  machine.rotation.x = -Math.PI / 2;
  machine.position.set(YARD.x, STREET + YARD_HEIGHT + 9.5, YARD.z + 76);
  return machine;
}

/** The ground it lies on, and the cranes, lamps and steps round it. */
function buildYard() {
  const { x, z, wide, long } = YARD;
  const solid = new Boxes();
  const glow = new Boxes();
  const floor = STREET + YARD_HEIGHT;
  solid.add([2 * wide, 1, 2 * long], [x, floor - 0.5, z], 0x565c68);
  for (const s of [-1, 1]) {
    solid.add([1, 3, 2 * long], [x + s * wide, floor, z], 0x3a3f4b);
    solid.add([2 * wide, 3, 1], [x, floor, z + s * long], 0x3a3f4b);
    // Yellow lines on the floor.
    glow.add([0.8, 0.1, 2 * long - 12], [x + s * 42, floor + 0.1, z], 0x8a6a1c);
  }
  // Under its back and its legs.
  const rise = Math.tan(LIFTED);
  for (let n = 0; n < 4; n++) {
    const back = 14 + n * 9;
    const high = 1 + back * rise;
    solid.add(
      [30, high, 3],
      [x, floor + high / 2, z + 76 - HIPS - back],
      STEEL,
    );
  }
  for (const along of [18, 62]) {
    solid.add([40, 3, 4], [x, floor + 1.5, z + 76 - along], STEEL);
  }
  // Two cranes that go over it, on rails.
  const crane = (at: number, high: number, hook: number) => {
    for (const s of [-1, 1]) {
      const side = x + s * 43.5;
      for (const d of [-5, 5]) {
        const foot: Place = [side, floor, z + at + d];
        solid.beam(foot, [side, floor + high, z + at + d / 3], 1.5, STEEL);
      }
      for (const part of [0.33, 0.66]) {
        const y = floor + high * part;
        solid.add([1, 1, 9 - 6 * part], [side, y, z + at], STEEL);
      }
      solid.add([3, 2, 14], [side, floor + 1, z + at], 0x3a3f4b);
    }
    for (const d of [-2, 2]) {
      solid.add([92, 2.4, 1.2], [x, floor + high, z + at + d], STEEL);
      for (let n = -4; n <= 4; n++) {
        const lamp: Place = [x + n * 10, floor + high - 1.6, z + at + d];
        if (d > 0) glow.add([2, 0.4, 1], lamp, 0xfff1cf);
      }
    }
    solid.add([7, 3.5, 7], [x + hook, floor + high + 1, z + at], GOLD);
    solid.beam(
      [x + hook, floor + high, z + at],
      [x + hook, floor + high - 14, z + at],
      0.5,
      JOINT,
    );
    glow.add([1.2, 1.2, 1.2], [x + 44, floor + high + 2, z + at], 0xff3b30);
  };
  crane(46, 40, 13);
  crane(-34, 52, -30);
  // Scaffolding beside its legs.
  for (const s of [-1, 1]) {
    for (let n = 0; n < 6; n++) {
      const at = z + 20 + n * 9;
      solid.add([0.6, 20, 0.6], [x + s * 27, floor + 10, at], 0x8b93a0);
      solid.add([0.6, 20, 0.6], [x + s * 32, floor + 10, at], 0x8b93a0);
    }
    for (const up of [7, 13, 19]) {
      solid.add([6, 0.5, 46], [x + s * 29.5, floor + up, z + 42], 0x6d7480);
    }
    glow.add([0.4, 0.4, 44], [x + s * 26.6, floor + 19.5, z + 42], 0xffd28a);
  }
  // Crates, and trucks.
  for (let n = 0; n < 26; n++) {
    const side = luck(n, 1) < 0.5 ? -1 : 1;
    const size: Place = [3 + 2 * luck(n, 2), 2.6 + 3 * luck(n, 3), 7];
    solid.add(
      size,
      [
        x + side * (37 + 2 * luck(n, 4)),
        floor + size[1] / 2,
        z - 94 + 188 * luck(n, 5),
      ],
      [CRIMSON, BLUE, GOLD, 0x6d7480][n % 4],
      { heading: 0.3 * (luck(n, 6) - 0.5) },
    );
  }

  const { texture } = pictures(1024, 256, [(ctx) => {
    ctx.fillStyle = "#f0b429";
    ctx.fillRect(-512, -128, 1024, 256);
    ctx.fillStyle = "#1c1e22";
    ctx.fillRect(-496, -112, 992, 224);
    ctx.fillStyle = "#f0b429";
    ctx.font = `900 130px ${SIGN_FONT}`;
    ctx.fillText("整備中", 0, -30, 900);
    ctx.font = "900 56px sans-serif";
    ctx.fillText("POLAR UNIT 01 UNDER REPAIR", 0, 72, 900);
  }]);
  // Painted on the floor, by its feet.
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(56, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  sign.position.set(x, floor + 0.15, z + long - 12);
  sign.layers.set(NOT_REFLECTED);
  return [
    solid.build(new THREE.MeshLambertMaterial()),
    glow.build(new THREE.MeshBasicMaterial()),
    sign,
  ];
}

export const buildGiants = () => [
  buildMonster(),
  buildMachine(),
  ...buildYard(),
];
