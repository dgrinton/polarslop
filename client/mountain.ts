/** What the mountain pass looks like. */
// @ts-types="@types/three"
import * as THREE from "three";
import { rightOf } from "../shared/guide.ts";
import {
  edgesAt,
  FACE,
  FAR,
  ICY_FROM,
  ICY_UNTIL,
  JAGGED,
  LAKE,
  landHeight,
  partOf,
  PASS,
  passHeightAt,
  ROADWORKS,
  TOP,
  VALLEY,
} from "../shared/mountain.ts";
import { isIcy, type TrackName } from "../shared/track.ts";
import { showFreeway } from "./freeway.ts";
import { buildLodge } from "./lodge.ts";
import { DRAWN_NOISE, noisePicture } from "./noise_picture.ts";
import {
  hideInFog,
  NOT_REFLECTED,
  onWharf,
  ROAD_COLORS,
  scene,
  showWeather,
  wharf,
} from "./scene.ts";
import { showSpeedway } from "./speedway.ts";
import { groomedAt } from "./pistes.ts";
import { buildBoulders, updateBoulders } from "./boulders.ts";
import { buildLake, updateLake } from "./lake.ts";
import { buildSkiTown, updateSkiTown } from "./ski_town.ts";
import { buildSnowPlough } from "./snow_plough.ts";
import { buildSnowGums, updateSnowGums } from "./snow_gums.ts";

/** From one slice of the road to the next, more or less. */
const SLICE = 2;
const SLICES = Math.round(PASS.length / SLICE);

const ROCK = 0x76828d;
const DARK_ROCK = 0x5b6773;
const DIRT = 0x6f665c;
const PAINT = 0xe8d9a0;
const YELLOW = 0xe8b02c;
/** Ice and asphalt are mixed over this much of the climb, in metres up. */
const BLEND = 2.4;
/** And over this much of the way down, in metres along the road. */
const BLEND_LENGTH = 40;

/** Then from its top to where the grid takes over, in even steps. */
const ABOVE = 3;
/** How far past the edge of the road the slope is cut, all the way along. */
const BELOW = [0, 1.2, 2.6, 5, 9.5, 14];

/**
 * The rest of the mountain is a grid this fine, in metres. It goes on under the
 * strips next to the road, and this far down there, so that there are no gaps.
 */
const GRID = 5;
const TUCKED = 5;
/** The strips reach this far from the middle, and a bit past where it's tucked. */
const STRIP = FAR + 2;
const MARGIN = 150;

/** Always the same number from 0 to 1 for the same place. */
function luck(a: number, b: number, c = 0) {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Replace parts of the shader of one of three's own materials. */
export function withShader<
  T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
>(
  material: T,
  vertex: { declare: string; set: string },
  fragment: { declare: string; color: string; roughness?: string },
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noisePicture = { value: noisePicture() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${vertex.declare}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\n${vertex.set}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${DRAWN_NOISE}\n${fragment.declare}`,
      )
      .replace("#include <color_fragment>", fragment.color)
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = ${fragment.roughness};`,
      );
  };
  return material;
}

/** A colour, for a shader. */
export function glsl(color: number) {
  const { r, g, b } = new THREE.Color(color);
  return `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;
}

/**
 * Snow lies wherever it isn't too steep. The rest is bare rock, in layers. None
 * of it shines, so it can do with simpler lighting.
 */
const landMaterial = withShader(
  new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }),
  {
    declare: `
      attribute vec2 groomed;
      varying vec3 vPlace;
      varying float vUp;
      varying vec2 vGroomed;`,
    set: "vPlace = position;\nvUp = normal.y;\nvGroomed = groomed;",
  },
  {
    // groomed: how far to the side of the middle of a piste, and how far
    // inside the edge of it.
    declare: `
      varying vec3 vPlace;
      varying float vUp;
      varying vec2 vGroomed;`,
    color: `
      vec2 flatAt = vPlace.xz;
      // Seen from above, or from the side where it's too steep for that, as it
      // would be stretched.
      float rough = mix(
        clouds(vec2((flatAt.x - flatAt.y) * 0.7, vPlace.y * 0.9)),
        clouds(flatAt * 0.9),
        smoothstep(0.3, 0.55, abs(vUp)));
      // Layers, tilted a little, and cracks across them.
      float layer = vPlace.y * 1.9 + flatAt.x * 0.16 + flatAt.y * 0.09
        + 1.6 * clouds(flatAt * 0.25);
      float streak = noise(vec2(layer, 3.0 + 0.15 * (flatAt.x - flatAt.y)));
      float crack = smoothstep(0.05, 0.16, abs(
        noise(vec2((flatAt.x + flatAt.y) * 0.8, vPlace.y * 0.5)) - 0.5));
      vec3 rock = mix(${glsl(DARK_ROCK)}, ${glsl(ROCK)},
        0.65 * streak + 0.35 * rough);
      rock *= mix(0.78, 1.0, crack);
      vec3 snow = ${glsl(ROAD_COLORS.snow)} * (0.94 + 0.06 * rough);
      float snowy = smoothstep(0.49, 0.57, abs(vUp) + 0.34 * (rough - 0.5));
      // A dusting in the cracks between layers.
      snowy = max(snowy, 0.5 * smoothstep(0.72, 0.9, streak * (0.6 + rough)));
      // Pistes are smooth, with the lines that the machines leave, and tracks.
      float piste = smoothstep(-0.5, 0.5, vGroomed.y + 1.2 * (rough - 0.5));
      float ridges = abs(fract(vGroomed.x * 1.4) - 0.5) * 2.0;
      ridges = mix(ridges, 0.5, smoothstep(0.15, 0.6, fwidth(vGroomed.x * 1.4)));
      float tracks = smoothstep(0.44, 0.5,
        noise(vec2(vGroomed.x * 1.1, 0.06 * (flatAt.x + flatAt.y))));
      vec3 packed = ${glsl(0xdcebf6)} * (0.86 + 0.12 * ridges);
      packed = mix(packed, ${glsl(0xb9d2e6)}, 0.3 * tracks);
      diffuseColor.rgb = mix(mix(rock, snow, snowy), packed, piste);`,
  },
);

/** Cleared asphalt, icy further up, with snow blown over the sides of it. */
const roadMaterial = withShader(
  new THREE.MeshStandardMaterial(),
  {
    declare: `
      attribute vec4 across;
      attribute vec2 paved;
      varying vec2 vPaved;
      varying vec4 vAcross;
      varying vec3 vPlace;`,
    set: "vAcross = across;\nvPaved = paved;\nvPlace = position;",
  },
  {
    // across: how far to the right of the middle, how far that is from where the
    // snow starts on the left and on the right, and how far along the lap.
    // paved: how far inside the concrete, and how high the middle is.
    declare: `
      varying vec4 vAcross;
      varying vec2 vPaved;
      varying vec3 vPlace;
      float icy = 0.0;
      float snowy = 0.0;`,
    color: `
      vec2 flatAt = vPlace.xz;
      float patches = clouds(flatAt * 0.28);
      float fine = clouds(flatAt * 1.7);
      // First in patches, which join up further on.
      float cold = (vPaved.y - float(${ICY_FROM})) / float(${BLEND});
      if (vAcross.w > float(${TOP})) {
        cold = (float(${ICY_UNTIL}) - vAcross.w) / float(${BLEND_LENGTH});
      }
      icy = smoothstep(-0.09, 0.09,
        cold + 1.3 * (patches - 0.5) + 0.25 * (fine - 0.5));
      // Not on the concrete.
      icy *= step(vPaved.x, 0.0);
      float frost = smoothstep(-0.9, 0.2, cold + 0.8 * (fine - 0.5));
      float grain = hash(floor(flatAt * 9.0));
      vec3 tar = ${glsl(ROAD_COLORS.asphalt)}
        * (0.84 + 0.2 * patches + 0.12 * (grain - 0.5));
      tar = mix(tar, ${glsl(0x93a3ae)}, 0.45 * frost);
      float dash = step(abs(vAcross.x), 0.14) * step(fract(vAcross.w / 7.5), 0.4);
      tar = mix(tar, ${glsl(PAINT)}, dash * (0.6 + 0.3 * fine));
      // Slabs, with a painted line where they start.
      vec2 slab = abs(fract(vec2(vAcross.x, vAcross.w * 2.2) / 4.0) - 0.5);
      float joint = smoothstep(0.485, 0.495, max(slab.x, slab.y));
      vec3 yard = ${glsl(ROAD_COLORS.concrete)}
        * (0.8 + 0.22 * patches + 0.1 * (grain - 0.5)) * (1.0 - 0.3 * joint);
      yard = mix(yard, ${glsl(YELLOW)},
        0.8 * step(vPaved.x, 0.3) * step(0.25, fine));
      tar = mix(tar, yard, step(0.0, vPaved.x));
      vec3 frozen = ${glsl(ROAD_COLORS.ice)}
        * (0.9 + 0.14 * clouds(flatAt * vec2(0.5, 0.9)));
      float outside = max(vAcross.y, vAcross.z);
      snowy = smoothstep(-0.25, 0.3, outside + 1.5 * (fine - 0.5));
      vec3 snow = ${glsl(ROAD_COLORS.snow)} * (0.92 + 0.1 * fine);
      diffuseColor.rgb = mix(mix(tar, frozen, icy), snow, snowy);`,
    roughness: "mix(mix(0.85, 0.25, icy), 0.95, snowy)",
  },
);

type Point = readonly [x: number, y: number, z: number];

/** The land is cut into squares this wide, and only those in sight are drawn. */
const SQUARE = 60;

/**
 * Triangles that each face their own way, or that are smooth where there's a
 * normal for each of their corners.
 */
function facets(points: number[], normals?: number[]) {
  const squares = new Map<string, { points: number[]; normals: number[] }>();
  for (let i = 0; i < points.length; i += 9) {
    const middle = (k: number) =>
      Math.floor(
        (points[i + k] + points[i + 3 + k] + points[i + 6 + k]) /
          3 / SQUARE,
      );
    const key = `${middle(0)} ${middle(2)}`;
    let square = squares.get(key);
    if (!square) squares.set(key, square = { points: [], normals: [] });
    for (let k = i; k < i + 9; k++) {
      square.points.push(points[k]);
      if (normals) square.normals.push(normals[k]);
    }
  }
  return [...squares.values()].map(facetsIn);
}

function facetsIn(
  { points, normals }: { points: number[]; normals: number[] },
) {
  const geometry = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points, 3),
  );
  if (normals.length > 0) {
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(normals, 3),
    );
  } else geometry.computeVertexNormals();
  const groomed: number[] = [];
  for (let i = 0; i < points.length; i += 3) {
    groomed.push(...groomedAt(points[i], points[i + 2]));
  }
  geometry.setAttribute(
    "groomed",
    new THREE.Float32BufferAttribute(groomed, 2),
  );
  const mesh = new THREE.Mesh(geometry, landMaterial);
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

/** Fill in between two rows of points, which go round to where they started. */
function addBand(
  to: number[],
  from: Point[],
  until: Point[],
  normals?: number[],
) {
  for (let i = 0; i < from.length; i++) {
    const next = (i + 1) % from.length;
    const [a, b, c, d] = [from[i], until[i], from[next], until[next]];
    // Not all cut the same way, which would show.
    const corners = (i + from.length) % 2
      ? [a, b, c, c, b, d]
      : [a, b, d, a, d, c];
    for (const corner of corners) {
      to.push(...corner);
      normals?.push(...facingOf(corner));
    }
  }
}

const slices = Array.from({ length: SLICES }, (_, i) => {
  const progress = i * PASS.length / SLICES;
  const { left, right } = edgesAt(progress);
  // The barriers at the roadworks stand in front of the rock.
  const closed = -ROADWORKS.left! * partOf(ROADWORKS, progress).part;
  const at = PASS.at(progress);
  const side = rightOf(at.heading);
  const place = (aside: number, y: number, along = 0): Point => [
    at.x + side.x * aside + Math.sin(at.heading) * along,
    y,
    at.z + side.z * aside + Math.cos(at.heading) * along,
  ];
  const rock = left.to + closed;
  const heightAt = (aside: number) => passHeightAt({ progress, aside });
  // In the hairpin, halfway to the road on the other side.
  let most = STRIP;
  for (let out = rock + 1; out < STRIP; out += 0.25) {
    const [x, , z] = place(-out, 0);
    if (Math.abs(PASS.beside(x, z).aside) > out - 0.05) continue;
    // A bit over it, so that there's no crack.
    most = Math.min(STRIP, out + 0.6);
    break;
  }
  return { progress, heightAt, left, right, place, rock, most };
});

const landAt = ([x, , z]: Point): Point => [x, landHeight(x, z), z];

/**
 * Which way the land faces, going by this far around. Snow and rock go by that,
 * so if it were for each triangle, there would be straight lines between them.
 */
const AROUND = 2.5;
const facing = new Map<Point, Point>();
function facingOf(point: Point): Point {
  let normal = facing.get(point);
  if (normal) return normal;
  const [x, , z] = point;
  const here = landHeight(x, z);
  const side = Math.sign(PASS.beside(x, z).aside);
  // The other side of the road is something else entirely.
  const rise = (dx: number, dz: number) =>
    Math.sign(PASS.beside(x + dx, z + dz).aside) === side
      ? landHeight(x + dx, z + dz) - here
      : 0;
  const overX = (rise(AROUND, 0) - rise(-AROUND, 0)) / 2 / AROUND;
  const overZ = (rise(0, AROUND) - rise(0, -AROUND)) / 2 / AROUND;
  const length = Math.hypot(overX, 1, overZ);
  normal = [-overX / length, 1 / length, -overZ / length];
  facing.set(point, normal);
  return normal;
}

/** The rock on one side, and the top of the drop on the other. */
function buildSides() {
  // The rock, and the smooth land on either side of it.
  const points: number[] = [];
  const land: number[] = [];
  const normals: number[] = [];
  const face = FACE.map(([back, up], row) =>
    slices.map(({ heightAt, rock, place }, i) => {
      // Its foot is where cars hit it.
      const loose = row === 0 ? 0 : 1;
      return place(
        -rock - back - loose * JAGGED.back * luck(i, row),
        heightAt(-rock) + up + loose * JAGGED.up * (2 * luck(i, row, 1) - 1),
        loose * JAGGED.along * (2 * luck(i, row, 2) - 1),
      );
    })
  );
  const top = FACE[FACE.length - 1][0];
  const above = Array.from(
    { length: ABOVE },
    (_, i) =>
      slices.map(({ rock, place, most }) => {
        const from = Math.min(rock + top, most);
        return landAt(place(-from - (most - from) * (i + 1) / ABOVE, 0));
      }),
  );
  face.slice(1).forEach((row, i) => addBand(points, row, face[i]));
  above.forEach((row, i) =>
    addBand(land, row, i ? above[i - 1] : face[face.length - 1], normals)
  );

  const below = [
    ...BELOW.map((out, i) =>
      slices.map(({ heightAt, right, place }) => {
        // Where the road is widest, that would be past the end of the strip.
        const aside = Math.min(right.to + out, STRIP - 0.5);
        const spot = place(aside, heightAt(right.to));
        return i === 0 ? spot : landAt(spot);
      })
    ),
    slices.map(({ place }) => landAt(place(STRIP, 0))),
  ];
  below.slice(1).forEach((row, i) => addBand(land, below[i], row, normals));
  return [...facets(points), ...facets(land, normals)];
}

/** Further out than any road goes. */
const NEVER = 99;

/** The road, as wide as it is everywhere. */
function buildRoad() {
  const points: number[] = [];
  const across: number[] = [];
  const paved: number[] = [];
  const faces: number[] = [];
  const parts = 6;
  // The last slice is the first one again, but a lap further on.
  for (let i = 0; i <= SLICES; i++) {
    const { progress, heightAt, left, right, rock, place } = slices[i % SLICES];
    for (let part = 0; part <= parts; part++) {
      const aside = -rock + (rock + right.to) * part / parts;
      points.push(...place(aside, heightAt(aside)));
      across.push(
        aside,
        -aside - left.cleared,
        aside - right.cleared,
        progress + (i === SLICES ? PASS.length : 0),
      );
      paved.push(aside - Math.min(NEVER, right.paved), heightAt(0));
      if (i === 0 || part === 0) continue;
      const here = i * (parts + 1) + part;
      const before = here - parts - 1;
      faces.push(before - 1, before, here - 1, here - 1, before, here);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("across", new THREE.Float32BufferAttribute(across, 4))
    .setAttribute("paved", new THREE.Float32BufferAttribute(paved, 2))
    .setIndex(faces);
  geometry.computeVertexNormals();
  if (geometry.getAttribute("normal").getY(0) < 0) {
    geometry.setIndex(faces.reverse());
    geometry.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geometry, roadMaterial);
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

/** The mountain further from the road, down to the lake. */
function buildLand() {
  const range = (pick: (slice: Point) => number) => {
    const all = slices.map(({ place }) => pick(place(0, 0)));
    return [Math.min(...all) - MARGIN, Math.max(...all) + MARGIN];
  };
  const [x1, x2] = range(([x]) => x);
  const [z1, z2] = range(([, , z]) => z);
  // Deep enough under the road, its sides and the edge of the grid's squares.
  const tucked = STRIP - 1.5 * GRID;
  const columns = Math.ceil((x2 - x1) / GRID);
  const rows = Math.ceil((z2 - z1) / GRID);
  const isTucked = new Set<Point>();
  const corners = Array.from(
    { length: columns + 1 },
    (_, i) =>
      Array.from({ length: rows + 1 }, (_, j): Point => {
        const [x, z] = [x1 + i * GRID, z1 + j * GRID];
        const { progress, aside } = PASS.beside(x, z);
        if (Math.abs(aside) < tucked) {
          const y = passHeightAt({ progress, aside });
          const point: Point = [x, Math.min(y, landHeight(x, z)) - TUCKED, z];
          isTucked.add(point);
          return point;
        }
        const y = landHeight(x, z);
        const isSmooth = y <= VALLEY || Math.abs(aside) < STRIP + 2 * GRID ||
          groomedAt(x, z)[1] > -GRID;
        return [x, y + (isSmooth ? 0 : luck(i, j) - 0.5), z];
      }),
  );
  // Their neighbours tell which way they face, which is quicker to work out.
  for (let i = 0; i <= columns; i++) {
    for (let j = 0; j <= rows; j++) {
      const point = corners[i][j];
      const beside = [
        corners[i - 1]?.[j],
        corners[i + 1]?.[j],
        corners[i][j - 1],
        corners[i][j + 1],
      ];
      if (isTucked.has(point) || beside.some((p) => !p)) {
        facing.set(point, [0, 1, 0]);
      } else if (!beside.some((p) => isTucked.has(p))) {
        const [a, b, c, d] = beside.map(([, y]) => y);
        const [overX, overZ] = [(b - a) / 2 / GRID, (d - c) / 2 / GRID];
        const length = Math.hypot(overX, 1, overZ);
        facing.set(point, [-overX / length, 1 / length, -overZ / length]);
      }
    }
  }
  const points: number[] = [];
  const normals: number[] = [];
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const [a, b] = [corners[i][j], corners[i][j + 1]];
      const [c, d] = [corners[i + 1][j], corners[i + 1][j + 1]];
      // Too deep in the lake to be seen.
      if ([a, b, c, d].every(([, y]) => y < LAKE - 4)) continue;
      const cut = (i + j) % 2 ? [a, b, c, c, b, d] : [a, b, d, a, d, c];
      for (const corner of cut) {
        points.push(...corner);
        normals.push(...facingOf(corner));
      }
    }
  }
  return facets(points, normals);
}

/** Many of the same thing, standing along the road. */
function standing(
  geometry: THREE.BufferGeometry,
  places: {
    progress: number;
    aside: number;
    up: number;
    color: number;
    /** To the left of how the road goes there, in radians. */
    turn?: number;
  }[],
) {
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ roughness: 0.7 }),
    places.length,
  );
  const object = new THREE.Object3D();
  const color = new THREE.Color();
  places.forEach(({ progress, aside, up, color: paint, turn = 0 }, i) => {
    const { x, z, heading, slope } = PASS.at(progress);
    const y = passHeightAt({ progress, aside });
    const right = rightOf(heading);
    object.position.set(x + right.x * aside, y + up, z + right.z * aside);
    object.rotation.set(-Math.atan(slope), heading + turn, 0, "YXZ");
    object.updateMatrix();
    mesh.setMatrixAt(i, object.matrix);
    mesh.setColorAt(i, color.set(paint));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

const ORANGE = 0xf07a24;
const WHITE = 0xf2f4f5;
const BLACK = 0x23282d;

/** Poles that show where the edge is when it's all covered in snow. */
function buildPoles() {
  const gap = PASS.length / Math.round(PASS.length / 18);
  const poles = Array.from(
    { length: Math.round(PASS.length / gap) },
    (_, i) => {
      const progress = i * gap;
      return { progress, aside: edgesAt(progress).right.to + 0.35 };
    },
  );
  return [
    standing(
      new THREE.BoxGeometry(0.1, 2.6, 0.1),
      poles.map((p) => ({ ...p, up: 0.5, color: ORANGE })),
    ),
    standing(
      new THREE.BoxGeometry(0.12, 0.3, 0.12),
      poles.map((p) => ({ ...p, up: 1.5, color: WHITE })),
    ),
  ];
}

/** From one barrier to the next. */
const BARRIER_GAP = 1.9;

/**
 * Barriers along the closed lane, and what's going on behind them. The cones
 * are in cones.ts.
 */
function buildRoadworks() {
  const { at, length, ramp } = ROADWORKS;
  const half = length / 2 + ramp * 0.8;
  // End to end along the edge, which isn't straight along the road.
  const edge = Array.from({ length: Math.ceil(40 * half) + 1 }, (_, i) => {
    const progress = at - half + i / 20;
    const aside = -edgesAt(progress).left.to - 0.2;
    const { x, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    return {
      ...{ progress, aside, heading },
      ...{ x: x + right.x * aside, z: z + right.z * aside },
    };
  });
  const fence: Parameters<typeof standing>[1] = [];
  let [end, middle] = [edge[0], edge[0]];
  for (const next of edge) {
    const far = Math.hypot(next.x - end.x, next.z - end.z);
    if (far < BARRIER_GAP / 2) middle = next;
    if (far < BARRIER_GAP) continue;
    fence.push({
      progress: middle.progress,
      aside: middle.aside,
      up: 0.45,
      color: fence.length % 2 ? ORANGE : WHITE,
      turn: Math.atan2(next.x - end.x, next.z - end.z) - middle.heading,
    });
    end = middle = next;
  }
  const box = (w: number, h: number, l: number) =>
    new THREE.BoxGeometry(w, h, l);
  const one = (
    size: [number, number, number],
    [aside, up, on]: [number, number, number],
    color: number,
  ) => standing(box(...size), [{ progress: at + on, aside, up, color }]);
  // A digger, parked along the rock.
  const digger = -5.9;
  return [
    standing(box(0.35, 0.9, 1.8), fence),
    one([0.5, 0.6, 3], [digger - 0.7, 0.3, 0], BLACK),
    one([0.5, 0.6, 3], [digger + 0.7, 0.3, 0], BLACK),
    one([1.8, 0.9, 2.6], [digger, 1.1, -0.2], YELLOW),
    one([0.8, 1.1, 1.1], [digger + 0.45, 2, 0.4], BLACK),
    one([0.3, 0.35, 2.8], [digger - 0.4, 2.1, 2.2], YELLOW),
    one([0.28, 1.9, 0.3], [digger - 0.4, 1.3, 3.6], YELLOW),
    one([0.9, 0.6, 0.7], [digger - 0.4, 0.4, 3.5], BLACK),
    ...[-7, -5.2, 7, 9].map((on, i) =>
      one([1.5, 0.6 + 0.2 * i, 1.6], [digger - 0.3, 0.25, on], DIRT)
    ),
  ];
}

let mountain: THREE.Group | null = null;
let land: THREE.Mesh[] = [];

/** Show one track, and hide the other. For every frame. */
export function showTrack(track: TrackName) {
  onWharf.value = wharf.visible = track === "wharf";
  if (track === "mountain" && !mountain) {
    land = [...buildSides(), ...buildLand()];
    mountain = new THREE.Group().add(
      buildRoad(),
      ...land,
      ...buildPoles(),
      ...buildRoadworks(),
      ...buildLodge(),
      buildSnowPlough(),
      ...buildSkiTown(),
      ...buildBoulders(),
      ...buildSnowGums(),
      ...buildLake(),
    );
    scene.add(mountain);
  }
  showSpeedway(track === "speedway", isIcy());
  showFreeway(track === "freeway");
  showWeather(
    track === "freeway"
      ? "night"
      : track === "mountain"
      ? "alpine"
      : track !== "speedway"
      ? "snowy"
      : isIcy()
      ? "overcast"
      : "clear",
  );
  if (mountain) mountain.visible = track === "mountain";
  if (track !== "mountain") return;
  hideInFog(land);
  updateSnowGums();
  updateBoulders();
  updateSkiTown();
  updateLake();
}
