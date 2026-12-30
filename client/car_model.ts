/** What cars look like: a little rally car, facing +z. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MAX_HEALTH } from "../shared/world.ts";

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

const WHEEL_RADIUS = 0.38;
const WHEEL_WIDTH = 0.35;
const WHEEL_X = 0.85;
const WHEEL_Z = 1.1;
/** How far the front wheels turn, in radians, and how quickly they get there. */
const STEER_ANGLE = 0.45;
const STEER_SPEED = 14;

type Position = [x: number, y: number, z: number];
type Point = [z: number, y: number];

/** Ready to be merged with others: a plain list of triangles in one colour. */
function part(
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

const box = (size: Position, color: number, at: Position) =>
  part(new THREE.BoxGeometry(...size), color, at);

/** A cylinder lying along z. */
const tube = (radius: number, length: number, color: number, at: Position) =>
  part(
    new THREE.CylinderGeometry(radius, radius, length, 14).rotateX(Math.PI / 2),
    color,
    at,
  );

/** A bar from one place to another. */
function strut(from: Position, to: Position, radius: number, color: number) {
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

function bodyGeometry() {
  const shape = new THREE.Shape();
  TOP.forEach(([z, y], i) => i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y));
  const low = 0.36;
  shape.lineTo(1.68, low);
  for (const z of [WHEEL_Z, -WHEEL_Z]) {
    shape.lineTo(z + ARCH_RADIUS, low);
    shape.absarc(z, WHEEL_RADIUS, ARCH_RADIUS, 0, Math.PI, false);
    shape.lineTo(z - ARCH_RADIUS, low);
  }
  shape.lineTo(-1.66, 0.46);
  shape.closePath();
  return part(slab(shape, 1.72, 0.06), 0xffffff);
}

/** The corners of the windows, on the left: front and back, from the bottom. */
const CABIN = {
  bottom: [[0.68, 0.88, 0.72], [0.68, 0.88, -1.42]] as Position[],
  top: [[0.53, 1.25, 0.12], [0.53, 1.25, -0.82]] as Position[],
};
const mirrored = ([x, y, z]: Position): Position => [-x, y, z];

function glassGeometry() {
  const { bottom: [a, b], top: [c, d] } = CABIN;
  const quad = (p: Position, q: Position, r: Position, s: Position) =>
    [p, q, r, p, r, s].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([
      ...quad(a, b, d, c), // left
      ...quad(mirrored(b), mirrored(a), mirrored(c), mirrored(d)), // right
      ...quad(mirrored(a), a, c, mirrored(c)), // windscreen
      ...quad(b, mirrored(b), mirrored(d), d), // back
    ], 3),
  );
  g.computeVertexNormals();
  return g;
}

/** Two stripes that follow the top of the body, but not under the cabin. */
function stripes() {
  const paths: Point[][] = [
    [[0.76, 0.915], ...TOP.slice(4, 6)],
    [[-1.62, 0.9], [-1.44, 0.912]],
  ];
  return [-0.17, 0.17].flatMap((x) =>
    paths.flatMap((path) =>
      path.slice(1).map(([z2, y2], i) => {
        const [z1, y1] = path[i];
        const length = Math.hypot(z2 - z1, y2 - y1);
        return part(
          new THREE.BoxGeometry(0.2, 0.012, length + 0.01)
            .rotateX(-Math.atan2(y2 - y1, z2 - z1)),
          STRIPE,
          [x, (y1 + y2) / 2 + 0.004, (z1 + z2) / 2],
        );
      })
    )
  );
}

/** Everything in the car's own colour. White, for the material to tint. */
function paintGeometry() {
  const roof = new THREE.Shape([
    new THREE.Vector2(-0.9, 1.22),
    new THREE.Vector2(0.18, 1.22),
    new THREE.Vector2(0.1, 1.3),
    new THREE.Vector2(-0.82, 1.3),
  ]);
  const { bottom, top } = CABIN;
  const pillars = bottom.flatMap((from, i) => [
    strut(from, top[i], 0.04, 0xffffff),
    strut(mirrored(from), mirrored(top[i]), 0.04, 0xffffff),
  ]);
  const middle = [1, -1].map((way) =>
    strut([way * 0.68, 0.88, -0.35], [way * 0.53, 1.25, -0.35], 0.035, 0xffffff)
  );
  const mirrors = [-1, 1].map((way) =>
    box([0.2, 0.11, 0.12], 0xffffff, [way * 0.8, 0.99, 0.5])
  );
  return mergeGeometries([
    bodyGeometry(),
    part(slab(roof, 1.14, 0.03), 0xffffff),
    ...pillars,
    ...middle,
    ...mirrors,
    box([1.76, 0.05, 0.36], 0xffffff, [0, 1.24, -1.62]), // wing
  ]);
}

/** Everything else that never changes. */
function trimGeometry() {
  const flare = new THREE.Shape();
  flare.absarc(0, 0, 0.5, -0.05, Math.PI + 0.05, false);
  flare.absarc(0, 0, ARCH_RADIUS, Math.PI + 0.05, -0.05, true);
  flare.closePath();
  const flares = [-1, 1].flatMap((side) =>
    [-1, 1].map((end) =>
      part(slab(flare, 0.17, 0.02), CARBON, [
        side * 0.9,
        WHEEL_RADIUS,
        end * WHEEL_Z,
      ])
    )
  );
  const sides = [-1, 1].flatMap((way) => [
    box([0.12, 0.09, 1.2], CARBON, [way * 0.88, 0.38, 0]), // skirts
    box([0.04, 0.2, 0.38], CARBON, [way * 0.87, 1.2, -1.62]), // wing ends
    box([0.06, 0.32, 0.12], CARBON, [way * 0.5, 1.07, -1.6]), // wing stands
    box([0.24, 0.16, 0.06], BLACK, [way * 0.56, 0.5, 1.69]), // brake ducts
    box([0.22, 0.02, 0.3], BLACK, [way * 0.5, 0.885, 1.02]), // bonnet vents
  ]);
  const fins = [-0.3, -0.1, 0.1, 0.3].map((x) =>
    box([0.03, 0.14, 0.32], CARBON, [x, 0.35, -1.62])
  );
  return mergeGeometries([
    ...stripes(),
    ...flares,
    ...sides,
    ...fins,
    box([1.2, 0.38, 2.8], BLACK, [0, 0.57, 0]), // behind the wheels
    box([1.24, 0.04, 3.3], UNDERSIDE, [0, 0.34, 0]),
    box([1.6, 0.04, 1.2], UNDERSIDE, [0, 0.34, 0]),
    box([1.7, 0.04, 0.3], CARBON, [0, 0.35, 1.62]), // splitter
    box([0.8, 0.18, 0.05], BLACK, [0, 0.52, 1.7]), // grille
    box([0.84, 0.03, 0.06], STEEL, [0, 0.52, 1.7]),
    box([1.5, 0.2, 0.05], BLACK, [0, 0.7, -1.69]), // around the tail lights
    box([1.5, 0.14, 0.1], CARBON, [0, 0.45, -1.65]), // rear bumper
    ...EXHAUSTS.map(({ x, y, z }) =>
      tube(0.11, EXHAUST_LENGTH, STEEL, [x, y, z + EXHAUST_LENGTH / 2])
    ),
    ...EXHAUSTS.map(({ x, y, z }) =>
      tube(0.08, 0.01, BLACK, [x, y, z - 0.003])
    ),
  ]);
}

/** Lying along x, with the rim facing +x. */
function wheelGeometry() {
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
  const spokes = [0, 1, 2, 3, 4].flatMap((i) =>
    [-0.16, 0.16].map((apart) =>
      part(
        new THREE.BoxGeometry(0.05, 0.25, 0.05).translate(0, 0.14, 0)
          .rotateX(i * Math.PI * 2 / 5 + apart),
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

interface Lamp {
  at: Position;
  isFront: boolean;
}
const LAMPS: Lamp[] = [
  { at: [-0.56, 0.68, 1.61], isFront: true },
  { at: [0.56, 0.68, 1.61], isFront: true },
  { at: [-0.5, 0.7, -1.72], isFront: false },
  { at: [0.5, 0.7, -1.72], isFront: false },
];
const HEADLIGHT = new THREE.Color(0xfff6d8);
const TAIL_LIGHT = new THREE.Color(0x7a0c0c);
const BRAKE_LIGHT = new THREE.Color(0xff2a1a);
const BROKEN = new THREE.Color(0x23262b);

/** The part of full health where each lamp fails, in some order per car. */
const FAILS_AT = [0.7, 0.5, 0.32, 0.15];
/** They flicker for this much before that. */
const FLICKERS_FOR = 0.13;
/** How much of that time they're out, and how often that changes. */
const FLICKER_OUT = 0.45;
const FLICKERS_PER_SECOND = 14;

const lampGeometry = (isFront: boolean) =>
  isFront
    ? new THREE.SphereGeometry(1, 14, 8).scale(0.2, 0.1, 0.12)
    : new THREE.BoxGeometry(0.42, 0.1, 0.05);

const shared = {
  paint: paintGeometry(),
  glass: glassGeometry(),
  trim: trimGeometry(),
  wheel: wheelGeometry(),
  lamps: [true, false].map(lampGeometry),
  beam: beamGeometry(),
};

/** A cone of light, brightest at the lamp. */
function beamGeometry() {
  const length = 5;
  const g = new THREE.CylinderGeometry(0.12, 1, length, 18, 1, true)
    .rotateX(-Math.PI / 2).translate(0, 0, length / 2);
  const position = g.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    colors.fill(position.getZ(i) < length / 2 ? 1 : 0, i * 3, i * 3 + 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // Down at the road a little.
  return g.rotateX(0.09);
}

/** A round glow, fading out. */
function glowTexture() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size + 0.5) / size * 2 - 1;
    const y = (Math.floor(i / size) + 0.5) / size * 2 - 1;
    const light = Math.max(0, 1 - Math.hypot(x, y)) ** 2 * 255;
    data.set([light, light, light, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A simple sky, horizon and ice, for shiny things to reflect. */
function surroundings() {
  const height = 32;
  const width = 64;
  const ice = new THREE.Color(0x9dbccb);
  const horizon = new THREE.Color(0xffffff);
  const sky = new THREE.Color(0x5d93bd);
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const up = (row + 0.5) / height * 2 - 1;
    const color = up < 0
      ? ice.clone().multiplyScalar(1 + up * 0.6)
      : horizon.clone().lerp(sky, Math.min(1, up * 2.2));
    const [r, g, b] = color.convertLinearToSRGB().toArray();
    for (let i = 0; i < width; i++) {
      data.set([r * 255, g * 255, b * 255, 255], (row * width + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const envMap = surroundings();
const trimMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.45,
  metalness: 0.2,
  envMap,
  envMapIntensity: 0.5,
});
const glassMaterial = new THREE.MeshStandardMaterial({
  color: 0x0c1218,
  roughness: 0.06,
  metalness: 0.5,
  envMap,
  envMapIntensity: 0.9,
});
const glowing = {
  blending: THREE.AdditiveBlending,
  transparent: true,
  depthWrite: false,
  fog: false,
};
const beamMaterial = new THREE.MeshBasicMaterial({
  ...glowing,
  color: HEADLIGHT,
  vertexColors: true,
  opacity: 0.12,
});
const brakeGlowMaterial = new THREE.SpriteMaterial({
  ...glowing,
  color: BRAKE_LIGHT,
  map: glowTexture(),
});

export interface CarState {
  color: number;
  isWrecked: boolean;
  health: number;
  /** From -1 (right) to 1 (left). */
  steer: number;
  isBraking: boolean;
  /** How far it rolled since last time, in metres. */
  rolled: number;
}

const WRECK_COLOR = 0x2b2826;

export function createCarModel(id: number) {
  const root = new THREE.Group();
  // Everything below is laid out from the ground up.
  const car = new THREE.Group();
  car.position.y = -PIVOT;
  root.add(car);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    car.add(m);
    return m;
  };
  const paint = new THREE.MeshPhysicalMaterial({
    roughness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMap,
    envMapIntensity: 0.4,
  });
  add(shared.paint, paint);
  add(shared.trim, trimMaterial);
  add(shared.glass, glassMaterial);

  const wheels = [-1, 1].flatMap((side) =>
    [-1, 1].map((end) => {
      const mount = new THREE.Group();
      mount.position.set(side * WHEEL_X, WHEEL_RADIUS, end * WHEEL_Z);
      const spinner = new THREE.Group();
      const wheel = add(shared.wheel, trimMaterial);
      if (side < 0) wheel.rotation.y = Math.PI;
      car.add(mount.add(spinner.add(wheel)));
      return { mount, spinner, isFront: end > 0 };
    })
  );

  const lamps = LAMPS.map(({ at, isFront }, i) => {
    const material = new THREE.MeshBasicMaterial();
    const lens = add(shared.lamps[isFront ? 0 : 1], material);
    lens.position.set(...at);
    lens.castShadow = false;
    const light = isFront
      ? new THREE.Mesh(shared.beam, beamMaterial)
      : new THREE.Sprite(brakeGlowMaterial);
    if (!isFront) light.scale.setScalar(0.95);
    light.position.set(at[0], at[1], at[2] + (isFront ? 0.1 : -0.08));
    car.add(light);
    // A different one goes first on each car.
    const failsAt = FAILS_AT[(i * 3 + id) % LAMPS.length] * MAX_HEALTH;
    return { material, light, isFront, failsAt };
  });

  let steer = 0;
  let angle = 0;
  return {
    root,
    update(state: CarState, dt: number) {
      paint.color.set(state.isWrecked ? WRECK_COLOR : state.color);
      steer += (state.steer - steer) * (1 - Math.exp(-STEER_SPEED * dt));
      angle = (angle + state.rolled / WHEEL_RADIUS) % (2 * Math.PI);
      for (const { mount, spinner, isFront } of wheels) {
        if (isFront) mount.rotation.y = steer * STEER_ANGLE;
        spinner.rotation.x = angle;
      }
      const moment = Math.floor(performance.now() / 1000 * FLICKERS_PER_SECOND);
      lamps.forEach(({ material, light, isFront, failsAt }, i) => {
        // Not really random, but it looks it.
        const chance =
          Math.abs(Math.sin(moment * 12.9898 + i * 78.233) * 43758) %
          1;
        const works = state.health > failsAt &&
          (state.health > failsAt + FLICKERS_FOR * MAX_HEALTH ||
            chance > FLICKER_OUT);
        light.visible = works && (isFront || state.isBraking);
        material.color.copy(
          !works
            ? BROKEN
            : isFront
            ? HEADLIGHT
            : state.isBraking
            ? BRAKE_LIGHT
            : TAIL_LIGHT,
        );
      });
    },
    dispose() {
      paint.dispose();
      for (const { material } of lamps) material.dispose();
    },
  };
}
