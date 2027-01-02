/** The lake round the mountain, with ice along its shores, and its dam. */
// @ts-types="@types/three"
import * as THREE from "three";
import { LAKE, landHeight, VALLEY } from "../shared/mountain.ts";
import { Boxes, type Place } from "./boxes.ts";
import { glsl, withShader } from "./mountain.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** About the middle of the mountain. Hills stand in a ring round that. */
const MIDDLE = { x: 40, z: 50 };
const RING = 425;
/** They come closer where the dam is, and it's this far off. */
const TO_DAM = 365;
/** How far off the other side of them is, and into how many parts they're cut. */
const HILLS_DEEP = 270;
const ROWS = 14;
const PARTS = 180;

/**
 * The dam closes a gap in the hills, straight ahead for those who come to the
 * end of the first straight.
 */
const DAM_AT = Math.atan2(-255, 280);
/** Half of the gap, as an angle, and where the hills are as high as usual. */
const GAP = { from: 0.16, to: 0.25 };
const DAM_HALF = 0.27;
/** How far it reaches above the water, and how thick it is there. */
const DAM_HIGH = 18;
const DAM_THICK = 7;
/** How high the middle of its gates is. */
const GATE = DAM_HIGH - 6;

/** The water is cut into squares this wide. */
const SQUARE = 6;

const CONCRETE = 0xa7b0b4;
const DARK_CONCRETE = 0x7d878d;
const STEEL = 0x3d5a6b;
const SNOW = 0xf3f8fb;
const WARM = 0xffd58a;

/** For the ripples, in seconds. */
const time = { value: 0 };

/** Between two angles, the shorter way round. */
const between = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function smooth(from: number, to: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** How far off the hills are in some direction, more or less. */
const ringAt = (angle: number) =>
  TO_DAM + (RING - TO_DAM) * smooth(0.3, 1, between(angle, DAM_AT));

/** Where the hills come out of the water, in that direction. */
const shoreAt = (angle: number) =>
  ringAt(angle) - 12 + 10 * Math.sin(5 * angle + 1) + 6 * Math.sin(11 * angle);

/** How high the hills are, this far from the middle. */
function hillAt(angle: number, away: number) {
  const back = Math.max(0, away - shoreAt(angle));
  const most = 105 + 24 * Math.sin(3 * angle + 2) + 13 * Math.sin(7 * angle);
  const rough = Math.sin(away * 0.07 + 9 * angle) *
      Math.sin(23 * angle + away * 0.02) +
    0.5 * Math.sin(away * 0.15 + 41 * angle);
  const high = LAKE - 6 + most * (1 - Math.exp(-back / 60)) +
    Math.min(9, back * 0.12) * rough;
  const isHill = smooth(GAP.from, GAP.to, between(angle, DAM_AT));
  return VALLEY - 4 + (high - VALLEY + 4) * isHill;
}

/** How far the water reaches: up to the dam, or under the hills. */
function endOfWater(angle: number) {
  const off = between(angle, DAM_AT);
  return off < DAM_HALF ? TO_DAM / Math.cos(off) : ringAt(angle) + 20;
}

/** Ice along the shores and floes further out, on dark water. */
function buildWater() {
  const points: number[] = [];
  const depths: number[] = [];
  const count = Math.ceil((RING + 20) / SQUARE);
  const corners = new Map<number, [place: Place, depth: number]>();
  // Those past the end of it are moved there, or left out if all four are.
  const cornerAt = (i: number, j: number) => {
    const key = i * 10000 + j;
    let corner = corners.get(key);
    if (corner) return corner;
    const [dx, dz] = [i * SQUARE, j * SQUARE];
    const away = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const part = Math.min(1, endOfWater(angle) / Math.max(1, away));
    const [x, z] = [MIDDLE.x + dx * part, MIDDLE.z + dz * part];
    const bed = Math.max(landHeight(x, z), hillAt(angle, away * part));
    corner = [[x, LAKE, z], LAKE - bed];
    corners.set(key, corner);
    return corner;
  };
  const isPast = (i: number, j: number) =>
    Math.hypot(i, j) * SQUARE > endOfWater(Math.atan2(i, j));
  for (let i = -count; i < count; i++) {
    for (let j = -count; j < count; j++) {
      const four = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]] as const;
      if (four.every(([a, b]) => isPast(a, b))) continue;
      const [a, b, c, d] = four.map(([a, b]) => cornerAt(a, b));
      // Nor inside the mountain.
      if ([a, b, c, d].every(([, depth]) => depth < -1)) continue;
      for (const [place, depth] of [a, b, c, c, b, d]) {
        points.push(...place);
        depths.push(depth);
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("depth", new THREE.Float32BufferAttribute(depths, 1));
  geometry.computeVertexNormals();
  const material = withShader(
    new THREE.MeshStandardMaterial(),
    {
      declare: `
        attribute float depth;
        varying float vDepth;
        varying vec3 vPlace;`,
      set: "vDepth = depth;\nvPlace = position;",
    },
    {
      declare: `
        uniform float time;
        varying float vDepth;
        varying vec3 vPlace;
        float frozen = 0.0;`,
      color: `
        vec2 flatAt = vPlace.xz;
        float patches = clouds(flatAt * 0.11);
        float fine = clouds(flatAt * 0.8);
        // A sheet along the shore.
        float sheet = smoothstep(-0.35, 0.35,
          4.6 - vDepth + 9.0 * (patches - 0.5) + 2.0 * (fine - 0.5));
        // Floes, where there are any.
        float floes = smoothstep(0.02, 0.06, noise(flatAt * 0.17) - 0.56
          + 0.12 * (fine - 0.5)) * smoothstep(0.46, 0.56, clouds(flatAt * 0.021));
        frozen = max(sheet, floes);
        float ripples = clouds(flatAt * 0.45 + vec2(0.11, 0.07) * time)
          + clouds(flatAt * 0.7 - vec2(0.05, 0.12) * time) - 1.0;
        vec3 water = mix(${glsl(0x17435a)}, ${glsl(0x2f6c84)},
          clamp(0.45 + 1.1 * ripples, 0.0, 1.0));
        float crack = 1.0 - smoothstep(0.012, 0.04,
          abs(noise(flatAt * 0.13 + 7.0) - 0.5));
        vec3 ice = mix(${glsl(0xb4d8e6)}, ${glsl(0xeaf4f9)},
          smoothstep(0.35, 0.65, fine));
        ice = mix(ice, ${glsl(0x6fa3ba)}, 0.6 * crack);
        diffuseColor.rgb = mix(water, ice, frozen);`,
      roughness: "mix(0.3, 0.75, frozen)",
    },
  );
  const change = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    shader.uniforms.time = time;
    change.call(material, shader, renderer);
  };
  return new THREE.Mesh(geometry, material);
}

/** Snowy, with rock where they're steep, and woods lower down. */
function buildHills() {
  const points: number[] = [];
  const colors: number[] = [];
  const rows = Array.from(
    { length: ROWS + 1 },
    (_, row) =>
      Array.from({ length: PARTS }, (_, part) => {
        // Not in straight lines.
        const shake = row === 0 ? 0 : Math.sin(row * 12.9 + part * 78.2);
        const angle = (part + 0.35 * shake) / PARTS * 2 * Math.PI;
        const away = ringAt(angle) - 30 + HILLS_DEEP * (row / ROWS) ** 1.5 +
          3 * shake;
        return new THREE.Vector3(
          MIDDLE.x + Math.sin(angle) * away,
          hillAt(angle, away),
          MIDDLE.z + Math.cos(angle) * away,
        );
      }),
  );
  const [snow, rock, woods] = [0xeef4f8, 0x74808b, 0x62796f].map((c) =>
    new THREE.Color(c)
  );
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  const add = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    triangle.set(a, b, c).getNormal(normal);
    const grove = Math.sin(a.x * 0.05) * Math.sin(a.z * 0.043 + 1);
    const color = Math.abs(normal.y) < 0.62
      ? rock
      : a.y < LAKE + 62 && a.y > LAKE + 1 && grove > 0.1
      ? woods
      : snow;
    for (const { x, y, z } of [a, b, c]) {
      points.push(x, y, z);
      colors.push(color.r, color.g, color.b);
    }
  };
  for (let row = 0; row < ROWS; row++) {
    for (let part = 0; part < PARTS; part++) {
      const next = (part + 1) % PARTS;
      const [a, b] = [rows[row][part], rows[row][next]];
      const [c, d] = [rows[row + 1][part], rows[row + 1][next]];
      add(a, c, b);
      add(b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({
      ...{ vertexColors: true, side: THREE.DoubleSide },
    }),
  );
}

/** A straight concrete wall, with a road and the gates on top of it. */
function buildDam() {
  const [solid, glow] = [new Boxes(), new Boxes()];
  const [sin, cos] = [Math.sin(DAM_AT), Math.cos(DAM_AT)];
  /** Along it, up from the water, and away from the lake. */
  const add = (
    size: Place,
    [along, up, out]: Place,
    color: number,
    to = solid,
  ) =>
    to.add(
      size,
      [
        MIDDLE.x + sin * (TO_DAM + out) + cos * along,
        LAKE + up,
        MIDDLE.z + cos * (TO_DAM + out) - sin * along,
      ],
      color,
      { heading: DAM_AT },
    );
  const long = 2 * TO_DAM * Math.tan(DAM_HALF);
  const foot = LAKE - VALLEY + 6;
  const out = DAM_THICK / 2;
  add(
    [long, DAM_HIGH + foot, DAM_THICK],
    [0, (DAM_HIGH - foot) / 2, out],
    CONCRETE,
  );
  // It gets thicker further down, on the far side.
  for (const [down, more] of [[4, 3], [9, 7], [14, 12]]) {
    const high = DAM_HIGH - down + foot;
    add(
      [long, high, more],
      [0, high / 2 - foot, DAM_THICK + more / 2],
      CONCRETE,
    );
  }
  // Where the water has been, and the edge of the road along the top.
  add([long, 1.6, 0.3], [0, 0.8, -0.1], DARK_CONCRETE);
  for (const side of [-0.2, DAM_THICK + 0.2]) {
    add([long, 1.3, 0.5], [0, DAM_HIGH + 0.4, side], CONCRETE);
    add([long, 0.25, 0.7], [0, DAM_HIGH + 1.15, side], SNOW);
  }
  // Joints between the blocks that it's made of, and lamps.
  for (let along = -long / 2 + 8; along < long / 2; along += 12) {
    add([0.35, DAM_HIGH, 0.3], [along, DAM_HIGH / 2, -0.08], DARK_CONCRETE);
    add([0.25, 4, 0.25], [along, DAM_HIGH + 2, 0.4], STEEL);
    add([0.8, 0.5, 0.8], [along, DAM_HIGH + 4.2, 0.4], WARM, glow);
  }
  // Gates between towers, in the middle.
  for (let i = -2; i <= 2; i++) {
    const along = i * 13;
    add([3.4, DAM_HIGH + 9, 5], [along, (DAM_HIGH + 9) / 2, 0.4], CONCRETE);
    add([4.2, 0.6, 6], [along, DAM_HIGH + 9.2, 0.4], SNOW);
    add([1.2, 1.6, 0.2], [along, DAM_HIGH + 6, -2.2], WARM, glow);
    if (i === 2) continue;
    add([9.6, 7.5, 0.6], [along + 6.5, GATE, -0.6], STEEL);
    for (const up of [GATE - 2.2, GATE, GATE + 2.2]) {
      add([9.6, 0.35, 0.5], [along + 6.5, up, -1], DARK_CONCRETE);
    }
    add([10, 1.6, 2.4], [along + 6.5, DAM_HIGH + 7, 0.4], DARK_CONCRETE);
    add([10, 0.4, 2.8], [along + 6.5, DAM_HIGH + 8, 0.4], SNOW);
  }
  // The house of those who look after it, at one end.
  const end = -long / 2 + 26;
  add([11, 7, 8], [end, DAM_HIGH + 3.5, 5], 0xc9bfae);
  add([12, 0.8, 9], [end, DAM_HIGH + 7.3, 5], SNOW);
  for (const on of [-3.5, 0, 3.5]) {
    add([1.6, 1.6, 0.2], [end + on, DAM_HIGH + 4.5, 0.95], WARM, glow);
  }
  return [
    solid.build(new THREE.MeshLambertMaterial()),
    glow.build(new THREE.MeshBasicMaterial()),
  ];
}

export function buildLake() {
  const all = [buildWater(), buildHills(), ...buildDam()];
  for (const mesh of all) mesh.layers.set(NOT_REFLECTED);
  return all;
}

/** For every frame. */
export function updateLake() {
  time.value = performance.now() / 1000 % 3600;
}
