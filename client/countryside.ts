/**
 * The mountains outside Tokyo: forests, rice fields, a village and a shrine. The
 * lie of the land is in shared/countryside.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CITY_END, PADDIES, paddyAt, SHRINE } from "../shared/countryside.ts";
import {
  CLIFFS,
  COUNTRYSIDE,
  FREEWAY,
  freewayPlace,
  halfRoadAt,
  parapetsAt,
  STREET,
} from "../shared/freeway.ts";
import {
  Boxes,
  luck,
  pictures,
  type Place,
  Quads,
  SIGN_FONT,
} from "./boxes.ts";
import { isUnderMonster } from "./giants.ts";
import { seeThrough } from "./kit.ts";
import { isMirrored } from "./mirror.ts";
import { DRAWN_NOISE, noisePicture } from "./noise_picture.ts";
import { NOT_REFLECTED } from "./scene.ts";

const RED = 0xd8351f;
const DARK_WOOD = 0x3a2a24;
const PLASTER = 0xd9d2c0;
const STONE = 0x85877f;
const WARM = 0xffc06a;
const ROOF_TILE = 0x3c4450;
const RAIL = 0xd5dade;

/** The land is drawn in squares this wide near the road, and wider further off. */
const SQUARE = 4;
const NEAR_LAND = { west: -540, east: 170, south: -790 };
const WIDENING = 1.22;
const LAND_ENDS = 620;
/** The steps of the rice fields need smaller squares. */
const FIELD_SQUARE = 1.6;
/** Beside the road it's drawn in strips instead, which follow its edge. */
const STRIPS = [0.02, 1, 3, 6, 10, 15];
const SLICE = 2;

const smooth = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const groundAt = COUNTRYSIDE.groundAt;
const headingAt = (progress: number) => FREEWAY.at(progress).heading;
/** This far out from the edge of the road, on the left (-1) or right (1). */
const beside = (progress: number, way: number, out: number) =>
  freewayPlace({ progress, aside: way * (halfRoadAt(progress) + out) });
/** How far something is from the edge of the road. */
function offRoad(x: number, z: number) {
  const { progress, aside } = FREEWAY.beside(x, z);
  return Math.abs(aside) - halfRoadAt(progress);
}

const glsl = (color: number) => {
  const { r, g, b } = new THREE.Color(color);
  return `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;
};

/** Grass, rock where it's steep, and rice where that grows. */
function landMaterial() {
  const material = new THREE.MeshLambertMaterial({
    ...{ flatShading: true, side: THREE.DoubleSide },
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noisePicture = { value: noisePicture() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLand;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvLand = position;",
      );
    const paddies = PADDIES.map(({ x, z, radius }) =>
      `max(0.0, 1.0 - smoothstep(${(radius - 14).toFixed(1)}, ${
        radius.toFixed(1)
      }, distance(vLand.xz, vec2(${x.toFixed(1)}, ${z.toFixed(1)}))))`
    ).reduce((a, b) => `max(${a}, ${b})`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${DRAWN_NOISE}\nvarying vec3 vLand;`,
      )
      .replace(
        "#include <color_fragment>",
        `vec3 facing = normalize(cross(dFdx(vLand), dFdy(vLand)));
        float up = abs(facing.y);
        float rough = clouds(vLand.xz * 0.11);
        float fine = clouds(vLand.xz * 0.7 + 3.0);
        vec3 grass = mix(${glsl(0x4a6a42)}, ${glsl(0x7c9654)}, rough) *
          (0.7 + 0.5 * fine);
        vec3 rock = ${glsl(0x6d6a70)} * (0.55 + 0.7 *
          clouds(vec2(vLand.x + vLand.z, vLand.y * 2.0) * 0.35));
        vec3 land = mix(rock, grass, smoothstep(0.62, 0.8, up));
        float paddy = smoothstep(0.5, 0.75, ${paddies}) *
          smoothstep(0.95, 0.985, up);
        // Each field is at its own height, and split up by low banks.
        float level = floor(vLand.y / 1.7 + 0.2);
        vec2 field = vec2(vLand.x * 0.9 + vLand.z * 0.3,
          vLand.z * 0.9 - vLand.x * 0.3) + level * 7.0;
        vec2 plot = fract(field / vec2(24.0, 31.0));
        vec2 id = floor(field / vec2(24.0, 31.0)) + level * 3.0;
        vec2 away = min(plot, 1.0 - plot) * vec2(24.0, 31.0);
        float bank = 1.0 - smoothstep(0.35, 0.6, min(away.x, away.y));
        float kind = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
        float pixel = length(fwidth(field));
        vec2 tuft = abs(fract(field / vec2(0.5, 0.32)) - 0.5);
        float rice = mix(1.0 - smoothstep(0.2, 0.34, length(tuft)), 0.34,
          smoothstep(0.05, 0.2, pixel));
        rice *= kind < 0.35 ? 0.35 : 1.0;
        vec3 water = mix(${glsl(0x39406b)}, ${glsl(0x8f7fb5)},
          smoothstep(0.35, 0.75, clouds(vLand.xz * 0.05 + 7.0)));
        vec3 green = kind > 0.75 ? ${glsl(0xd6ba50)} : ${glsl(0x8fcb55)};
        vec3 flooded = mix(water, green, rice);
        land = mix(land, mix(flooded, grass, bank), paddy);
        diffuseColor.rgb = land;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // The sky is reflected between the rice.
        totalEmissiveRadiance += paddy * (1.0 - bank) * (1.0 - rice) *
          0.35 * water;`,
      );
  };
  return material;
}

/** Evenly near the road, and then further and further apart. */
function spread(from: number, to: number, least: number, most: number) {
  const list: number[] = [];
  for (let at = from; at <= to; at += SQUARE) list.push(at);
  for (let step = SQUARE, at = from; at > least;) {
    at -= step *= WIDENING;
    list.unshift(at);
  }
  for (let step = SQUARE, at = list.at(-1)!; at < most;) {
    at += step *= WIDENING;
    list.push(at);
  }
  return list;
}

function buildLand(material: THREE.Material) {
  const { west, east, south } = NEAR_LAND;
  return buildSquares(
    spread(west, east, west - LAND_ENDS, east + LAND_ENDS),
    spread(south, CITY_END, south - LAND_ENDS, CITY_END),
    // Below the rice fields too: they're drawn on their own.
    (x, z) => paddyAt(x, z) > 0.3 ? 2.5 : 0,
    material,
  );
}

function buildField(
  { x, z, radius }: typeof PADDIES[number],
  material: THREE.Material,
) {
  const count = Math.ceil(2 * radius / FIELD_SQUARE);
  const list = (middle: number) =>
    Array.from(
      { length: count + 1 },
      (_, i) => middle + (2 * i / count - 1) * radius,
    );
  return buildSquares(
    list(x),
    list(z).filter((z) => z < CITY_END),
    (a, b) => Math.hypot(a - x, b - z) > radius - 4 ? 1 : 0,
    material,
  );
}

/**
 * Land that's level with the street would flicker, so it goes below that. It does
 * so bit by bit from a metre up, or its edge would be jagged.
 */
const offStreet = (y: number) => y - 0.5 * Math.max(0, 1 - (y - STREET));

function buildSquares(
  xs: number[],
  zs: number[],
  lower: (x: number, z: number) => number,
  material: THREE.Material,
) {
  const places: number[] = [];
  for (const z of zs) {
    for (const x of xs) {
      let y = groundAt(x, z) - lower(x, z);
      const { progress, aside } = FREEWAY.beside(x, z);
      const out = Math.abs(aside) - halfRoadAt(progress);
      // Below the strips, and below the road.
      y -= 1.2 * (1 - smooth(10, 15, out));
      if (out < 5) y = Math.min(y, FREEWAY.heightAt(progress).y - 1.5);
      places.push(x, offStreet(y), z);
    }
  }
  const faces: number[] = [];
  const row = xs.length;
  for (let j = 1; j < zs.length; j++) {
    for (let i = 1; i < row; i++) {
      const [a, b] = [(j - 1) * row + i - 1, j * row + i - 1];
      faces.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(places, 3))
    .setIndex(faces);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

const { from: FROM, to: TO } = COUNTRYSIDE;
/** The ground beside the road, and the stone walls that hold it up, or back. */
function buildVerges(material: THREE.Material) {
  const land = new Quads();
  const walls = new Quads();
  const count = Math.round((TO - FROM) / SLICE);
  const at = (n: number) => FROM + (TO - FROM) * n / count;
  const grounded = (progress: number, way: number, out: number): Place => {
    const { x, z } = beside(progress, way, out);
    return [x, offStreet(groundAt(x, z)), z];
  };
  for (const way of [-1, 1]) {
    for (let n = 0; n < count; n++) {
      const [p, q] = [at(n), at(n + 1)];
      const rows = STRIPS.map((out) => [
        grounded(p, way, out),
        grounded(q, way, out),
      ]);
      for (let i = 1; i < rows.length; i++) {
        const [[a, d], [b, c]] = [rows[i - 1], rows[i]];
        land.add(way > 0 ? [a, b, c, d] : [d, c, b, a]);
      }
      const edge = (progress: number): Place => {
        const { x, y, z } = beside(progress, way, 0);
        return [x, y - 0.05, z];
      };
      const [low, far] = [edge(p), edge(q)];
      const [top, farTop] = rows[0];
      walls.add([low, far, farTop, top], undefined, [
        [p, low[1], 0],
        [q, far[1], 0],
        [q, farTop[1], 0],
        [p, top[1], 0],
      ]);
    }
  }
  const verges = land.build(material);
  const stones = walls.build(stoneMaterial());
  verges.receiveShadow = stones.receiveShadow = true;
  return [verges, stones];
}

/** extras: metres along the wall, and up. */
function stoneMaterial() {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noisePicture = { value: noisePicture() };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 extras;\nvarying vec2 vWall;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvWall = extras.xy;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${DRAWN_NOISE}\nvarying vec2 vWall;`,
      )
      .replace(
        "#include <color_fragment>",
        `float row = floor(vWall.y / 0.55);
        vec2 stone = vec2(vWall.x / 0.95 + 0.5 * mod(row, 2.0) +
          0.3 * noise(vec2(row * 3.1, 1.0)), vWall.y / 0.55);
        vec2 joint = min(fract(stone), 1.0 - fract(stone)) * vec2(0.95, 0.55);
        float blur = length(fwidth(vWall));
        float gap = (1.0 - smoothstep(0.03, 0.08 + blur,
          min(joint.x, joint.y))) * (1.0 - smoothstep(0.3, 1.0, blur));
        float shade = fract(sin(dot(floor(stone), vec2(12.9898, 78.233))) *
          43758.5453);
        vec3 wall = ${glsl(0x8b8a84)} * (0.6 + 0.35 * shade);
        float moss = smoothstep(0.45, 0.7, clouds(vWall * 0.5));
        wall = mix(wall, ${glsl(0x56703f)}, 0.6 * moss);
        diffuseColor.rgb = wall * (1.0 - 0.6 * gap);`,
      );
  };
  return material;
}

/** A shape in several colours, drawn many times over. */
class Copies {
  #matrices: THREE.Matrix4[] = [];
  #object = new THREE.Object3D();

  add(at: Place, { size = [1, 1, 1] as Place, heading = 0 } = {}) {
    this.#object.position.set(...at);
    this.#object.rotation.set(0, heading, 0);
    this.#object.scale.set(...size);
    this.#object.updateMatrix();
    this.#matrices.push(this.#object.matrix.clone());
  }

  build(shape: THREE.BufferGeometry, hasShadow = false) {
    const mesh = new THREE.InstancedMesh(
      shape,
      seeThrough(
        new THREE.MeshLambertMaterial({
          ...{ vertexColors: true, side: THREE.DoubleSide, flatShading: true },
        }),
      ),
      this.#matrices.length,
    );
    this.#matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = hasShadow;
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  }
}

function colored(shape: THREE.BufferGeometry, color: number) {
  const g = shape.index ? shape.toNonIndexed() : shape;
  const { r, g: green, b } = new THREE.Color(color);
  const count = g.getAttribute("position").count;
  const colors = Array.from({ length: count }, () => [r, green, b]).flat();
  g.deleteAttribute("uv");
  return g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

/** One metre high: they're scaled. */
const cedar = () =>
  mergeGeometries([
    colored(
      new THREE.CylinderGeometry(0.02, 0.03, 0.3, 5).translate(0, 0.15, 0),
      0x4a352b,
    ),
    ...[[0.2, 0.24, 0.45], [0.42, 0.19, 0.38], [0.64, 0.13, 0.36]].map((
      [from, wide, high],
      i,
    ) =>
      colored(
        new THREE.ConeGeometry(wide, high, 7).rotateY(i).translate(
          0,
          from + high / 2,
          0,
        ),
        [0x24453a, 0x2c5240, 0x376249][i],
      )
    ),
  ]);
/** In blossom. */
const cherry = () =>
  mergeGeometries([
    colored(
      new THREE.CylinderGeometry(0.03, 0.06, 0.5, 5).translate(0, 0.25, 0),
      0x4a3434,
    ),
    ...[[0, 0.68, 0, 0.32], [0.22, 0.58, 0.1, 0.22], [-0.2, 0.6, -0.12, 0.24], [
      0.02,
      0.56,
      -0.24,
      0.2,
    ]].map(([x, y, z, wide], i) =>
      colored(
        new THREE.IcosahedronGeometry(wide, 1).scale(1, 0.75, 1)
          .translate(x, y, z),
        [0xf3a9c4, 0xe88fb2, 0xf8c3d4, 0xea9abb][i],
      )
    ),
  ]);

/** A roof with two slopes: from -0.5 to 0.5 each way, and 1 high. */
function prism() {
  const [a, b] = [[-0.5, 0], [0.5, 0]];
  const places = [-0.5, 0.5].flatMap((z) => [
    [a[0], 0, z],
    [b[0], 0, z],
    [0, 1, z],
  ]);
  return new THREE.BufferGeometry()
    .setAttribute(
      "position",
      new THREE.Float32BufferAttribute(places.flat(), 3),
    )
    .setIndex([
      0,
      2,
      1,
      3,
      4,
      5,
      0,
      3,
      5,
      0,
      5,
      2,
      1,
      2,
      5,
      1,
      5,
      4,
      0,
      1,
      4,
      0,
      4,
      3,
    ]);
}
/** A roof that sweeps out at the bottom: 1 wide at its edge, and 1 high. */
function sweptRoof() {
  const shape = new THREE.LatheGeometry(
    [[0.707, 0], [0.707, 0.07], [0.48, 0.2], [0.27, 0.48], [0.13, 1], [0, 1]]
      .map(([x, y]) => new THREE.Vector2(x, y)),
    4,
  );
  return shape.rotateY(Math.PI / 4);
}

/** What the buildings are made of. Everything of a kind is drawn together. */
class Builder {
  readonly solid = new Boxes();
  readonly glow = new Boxes();
  readonly thatch = new Copies();
  readonly tiles = new Copies();

  /** Places things round a spot: right, up and forward from it. */
  at([x, y, z]: Place, heading: number) {
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const place = (right: number, up: number, ahead: number): Place => [
      x - right * cos + ahead * sin,
      y + up,
      z + right * sin + ahead * cos,
    ];
    const box = (boxes: Boxes) =>
    (
      size: Place,
      spot: Place,
      color: number,
      turn: { pitch?: number; roll?: number } = {},
    ) => boxes.add(size, place(...spot), color, { heading, ...turn });
    const roof = (copies: Copies) => (size: Place, spot: Place, turn = 0) =>
      copies.add(place(...spot), { size, heading: heading + turn });
    return {
      place,
      solid: box(this.solid),
      glow: box(this.glow),
      thatch: roof(this.thatch),
      tiles: roof(this.tiles),
    };
  }

  build() {
    const frames = this.solid.build(
      seeThrough(new THREE.MeshLambertMaterial()),
    );
    frames.castShadow = true;
    return [
      frames,
      this.glow.build(seeThrough(new THREE.MeshBasicMaterial())),
      this.thatch.build(colored(prism(), 0x8a7350), true),
      this.tiles.build(colored(sweptRoof(), ROOF_TILE), true),
    ];
  }
}
type Site = ReturnType<Builder["at"]>;

/** Posts, a bent lintel and a straight one. */
function addTorii(site: Site, wide: number, high: number) {
  const thick = 0.055 * high + 0.12;
  const half = wide / 2;
  for (const x of [-half, half]) {
    site.solid([thick, high, thick], [x, high / 2, 0], RED);
    site.solid(
      [thick * 1.5, thick * 1.3, thick * 1.5],
      [x, thick * 0.6, 0],
      0x26242a,
    );
  }
  const over = half + high * 0.16;
  site.solid([2 * half + 0.1 * high, thick * 0.9, thick * 0.7], [
    ...[0, high * 0.8, 0] as const,
  ], RED);
  site.solid([thick * 0.8, high * 0.16, thick * 0.6], [0, high * 0.9, 0], RED);
  for (const side of [-1, 1]) {
    // Its ends turn up a little.
    const roll = side * 0.055;
    const middle = side * over / 2;
    const up = high + over * 0.02;
    site.solid([over, thick, thick * 1.1], [middle, up, 0], RED, { roll });
    site.solid(
      [over * 1.04, thick * 0.5, thick * 1.5],
      [
        middle,
        up + thick * 0.72,
        0,
      ],
      0x26242a,
      { roll },
    );
  }
}

/** With a light in it. */
function addStoneLantern(site: Site) {
  site.solid([0.7, 0.25, 0.7], [0, 0.12, 0], STONE);
  site.solid([0.28, 1, 0.28], [0, 0.7, 0], STONE);
  site.solid([0.62, 0.16, 0.62], [0, 1.26, 0], STONE);
  site.glow([0.4, 0.42, 0.4], [0, 1.55, 0], WARM);
  site.solid([0.85, 0.16, 0.85], [0, 1.84, 0], STONE);
  site.solid([0.4, 0.2, 0.4], [0, 2, 0], STONE);
}

/** A farmhouse, with a steep thatched roof or a tiled one. */
function addHouse(site: Site, seed: number) {
  const wide = 6.5 + 2 * luck(seed, 1);
  const long = 8.5 + 3 * luck(seed, 2);
  const high = 2.9;
  // Down into the slope.
  site.solid([wide + 0.8, 6, long + 0.8], [0, -2.7, 0], STONE);
  site.solid([wide, high, long], [0, 0.3 + high / 2, 0], PLASTER);
  site.solid([wide + 0.08, 0.8, long + 0.08], [0, 0.7, 0], DARK_WOOD);
  for (const x of [-1, 1]) {
    for (let i = 0; i <= 4; i++) {
      site.solid([0.16, high, 0.2], [
        ...[
          x * (wide / 2 + 0.02),
          0.3 + high / 2,
          (i / 4 - 0.5) * long,
        ] as const,
      ], DARK_WOOD);
      // Paper screens, with someone at home behind most of them.
      if (i === 4 || luck(seed, i, x) < 0.35) continue;
      site.glow([0.06, 1.5, long / 4 - 0.5], [
        ...[x * (wide / 2 + 0.02), 1.9, ((i + 0.5) / 4 - 0.5) * long] as const,
      ], luck(seed, i, 7) < 0.5 ? 0xffc878 : 0xe8a452);
    }
  }
  if (luck(seed, 3) < 0.65) {
    const roof = 5.6 + luck(seed, 4);
    site.thatch([wide + 2.4, roof, long + 1.6], [0, high, 0]);
    site.solid([0.7, 0.4, long + 1.8], [0, high + roof - 0.1, 0], DARK_WOOD);
    for (const z of [-1, 1]) {
      site.glow(
        [1.1, 1, 0.06],
        [0, high + 1.5, z * (long / 2 + 0.72)],
        0xffbe68,
      );
    }
  } else {
    site.tiles([wide + 2, 3, long + 2], [0, high + 0.2, 0]);
  }
}

const clearOf = (x: number, z: number, others: Place[], far: number) =>
  others.every(([a, , b]) => Math.hypot(a - x, b - z) > far);

/** Along the road through the rice fields, and up to where it gets steep. */
const VILLAGE = { from: 1575, to: 1800, houses: 46 };
function addVillage(builder: Builder) {
  const houses: Place[] = [];
  for (let n = 0; n < 400 && houses.length < VILLAGE.houses; n++) {
    const progress = VILLAGE.from +
      (VILLAGE.to - VILLAGE.from) * luck(n, 11);
    const way = luck(n, 12) < 0.5 ? -1 : 1;
    const out = 11 + 34 * luck(n, 13) ** 1.5;
    const { x, z } = beside(progress, way, out);
    if (offRoad(x, z) < 10 || !clearOf(x, z, houses, 14)) continue;
    if (isUnderMonster(x, z)) continue;
    const y = groundAt(x, z);
    const near = [[-4, -4], [4, -4], [-4, 4], [4, 4]].map(([a, b]) =>
      groundAt(x + a, z + b)
    );
    if (Math.max(...near) - Math.min(...near) > 3.5) continue;
    houses.push([x, Math.max(y, ...near) - 0.3, z]);
    const heading = headingAt(progress) + (luck(n, 14) < 0.3 ? Math.PI / 2 : 0);
    addHouse(builder.at(houses.at(-1)!, heading + 0.3 * luck(n, 15)), n);
  }
  // Paper lanterns on lines across the road.
  for (let progress = 1592; progress < 1790; progress += 33) {
    const { x, y, z, heading } = FREEWAY.at(progress);
    const site = builder.at([x, y, z], heading);
    const half = halfRoadAt(progress) + 0.9;
    for (const side of [-1, 1]) {
      site.solid([0.2, 13, 0.2], [side * half, 2.5, 0], DARK_WOOD);
    }
    for (let i = 0; i < 9; i++) {
      const on = i / 8 * 2 - 1;
      const up = 7.9 + 0.9 * on * on;
      site.solid(
        [half / 4 + 0.1, 0.05, 0.05],
        [
          ...[on * half * 8 / 9, up + 0.4, 0] as const,
        ],
        DARK_WOOD,
        { roll: 0 },
      );
      if (i === 0 || i === 8) continue;
      site.glow(
        [0.5, 0.62, 0.5],
        [on * half * 0.95, up, 0],
        i % 2 ? 0xff5a3c : 0xffd9a0,
      );
    }
  }
  return houses;
}

/** Five storeys, each smaller than the one below. */
function addPagoda(site: Site) {
  site.solid([10, 5, 10], [0, -2, 0], STONE);
  let up = 0.5;
  for (let i = 0; i < 5; i++) {
    const wide = 6.6 - 0.75 * i;
    const high = 3.1 - 0.15 * i;
    site.solid([wide, high, wide], [0, up + high / 2, 0], RED);
    site.solid([wide + 1.3, 0.22, wide + 1.3], [0, up + 0.1, 0], DARK_WOOD);
    for (const [x, z] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const size: Place = x ? [0.08, 1.5, wide * 0.5] : [wide * 0.5, 1.5, 0.08];
      site.glow(size, [x * wide / 2, up + 1.5, z * wide / 2], 0xffc878);
    }
    site.tiles([wide + 4, 2.1, wide + 4], [0, up + high - 0.1, 0]);
    up += high + 0.75;
  }
  site.solid([0.25, 7, 0.25], [0, up + 3, 0], 0xc9a24a);
  for (let i = 0; i < 5; i++) {
    site.solid([1 - 0.12 * i, 0.12, 1 - 0.12 * i], [
      ...[0, up + 2 + 0.8 * i, 0] as const,
    ], 0xc9a24a);
  }
}

/** A bear in stone, to watch over the steps. */
function addGuardian(site: Site, way: number) {
  const white = 0xdfe3e6;
  site.solid([1.5, 1.4, 2], [0, 0.7, 0], STONE);
  site.solid([0.95, 1.5, 1.05], [0, 2.1, -0.2], white);
  site.solid([0.85, 0.75, 0.85], [0.1 * way, 3.1, 0.15], white);
  site.solid([0.4, 0.32, 0.4], [0.1 * way, 2.98, 0.7], white);
  site.solid([0.18, 0.14, 0.1], [0.1 * way, 3.06, 0.92], 0x26242a);
  for (const x of [-0.3, 0.3]) {
    site.solid([0.3, 0.9, 0.35], [x, 1.85, 0.5], white);
    site.solid([0.24, 0.24, 0.16], [0.1 * way + x, 3.55, 0.05], white);
    site.solid([0.1, 0.12, 0.06], [0.1 * way + x * 0.6, 3.25, 0.6], 0x26242a);
  }
  // A red bib.
  site.solid([0.8, 0.5, 0.12], [0, 2.55, 0.42], RED);
}

function addShrine(builder: Builder) {
  const { x, y, z } = SHRINE;
  const road = FREEWAY.at(FREEWAY.beside(x, z).progress);
  // It faces the road.
  const heading = Math.atan2(road.x - x, road.z - z);
  const site = builder.at([x, y, z], heading);
  // The hall: on a raised floor, with a wide roof.
  site.solid([17, 3, 12], [0, -0.3, -7], STONE);
  site.solid([14.5, 0.3, 10], [0, 1.6, -7], DARK_WOOD);
  site.solid([11, 4, 7], [0, 3.6, -7.5], RED);
  site.solid([11.1, 0.35, 7.1], [0, 2.1, -7.5], DARK_WOOD);
  for (let i = -2; i <= 2; i++) {
    site.solid([0.4, 4.2, 0.4], [i * 3, 3.6, -2.7], RED);
    if (i < 2) {
      site.glow([2, 2.6, 0.1], [(i + 0.5) * 2.1 - 0.05 * i, 3.4, -3.95], WARM);
    }
  }
  site.tiles([20, 5.8, 15], [0, 5.5, -7]);
  site.solid([7, 0.7, 0.9], [0, 11.3, -7], DARK_WOOD);
  for (const side of [-1, 1]) {
    site.solid([0.3, 3, 0.3], [side * 3.2, 12, -7], 0xc9a24a, {
      roll: side * 0.6,
    });
  }
  // A rope with paper on it, and steps.
  site.solid([6.5, 0.4, 0.4], [0, 5, -2.4], 0xd8c48a);
  for (let i = -2; i <= 2; i++) {
    site.solid([0.35, 0.9, 0.05], [i * 1.3, 4.4, -2.3], 0xffffff);
  }
  for (let i = 0; i < 4; i++) {
    site.solid([5, 0.4, 0.7], [0, 1.45 - 0.4 * i, -1.4 + 0.65 * i], STONE);
  }
  addTorii(builder.at(site.place(0, 0, 20), heading), 7.5, 7);
  for (const side of [-1, 1]) {
    addGuardian(builder.at(site.place(side * 4.5, 0, 6), heading), side);
    for (let i = 0; i < 4; i++) {
      addStoneLantern(
        builder.at(site.place(side * 3.4, 0, 9 + 3.2 * i), heading),
      );
    }
  }
  const pagoda = site.place(20, 0, -4);
  addPagoda(builder.at(pagoda, heading));

  // Small gates, one after the other, up the hill behind it.
  let before = y;
  for (let i = 0; i < 26; i++) {
    const turn = 0.035 * i;
    const [a, , b] = site.place(
      -15 - 7 * Math.sin(turn * 2.4),
      0,
      4 - 2.1 * i,
    );
    const ground = groundAt(a, b);
    // Until it's too steep to walk.
    if (ground > before + 1.9) break;
    before = ground;
    const gate = builder.at([a, ground, b], heading + turn);
    addTorii(gate, 2.6, 3.4);
    if (i % 4 === 0) {
      addStoneLantern(builder.at(gate.place(2.4, 0, 0), heading));
    }
  }
}

/** Big gates over the road: on the way into the country, and to the shrine. */
const GATES = [1530, 2385, 2498];
function addGates(builder: Builder) {
  for (const progress of GATES) {
    const { x, y, z, heading } = FREEWAY.at(progress);
    // Down to the ground on both sides.
    const site = builder.at([x, y - 2.5, z], heading);
    addTorii(site, 2 * halfRoadAt(progress) + 2.2, 13.5);
  }
  // And one that stands in the water.
  const [x, z] = [-118, -432];
  addTorii(builder.at([x, groundAt(x, z) - 0.5, z], 0.5), 9, 10);
  for (let progress = 2390; progress < 2500; progress += 12) {
    for (const way of [-1, 1]) {
      if (COUNTRYSIDE.bankAt(progress, way < 0 ? "left" : "right") < 1) {
        continue;
      }
      const spot = beside(progress, way, 1.2);
      const place: Place = [spot.x, groundAt(spot.x, spot.z), spot.z];
      addStoneLantern(builder.at(place, headingAt(progress)));
    }
  }
}

/** Steel rails above a drop, and posts where there's none. */
function addRails(builder: Builder) {
  const sides = [["left", -1], ["right", 1]] as const;
  const from = Math.ceil(FROM);
  for (const [side, way] of sides) {
    const isRail = (progress: number) =>
      parapetsAt(progress)[side] &&
      COUNTRYSIDE.bankAt(progress, side) <= 0.5;
    for (let p = from; p + 3 <= TO; p += 3) {
      if (!isRail(p) || !isRail(p + 2.9)) continue;
      const at = (progress: number, up: number): Place => {
        const { x, y, z } = beside(progress, way, 0.12);
        return [x, y + up, z];
      };
      const { heading } = FREEWAY.at(p);
      builder.solid.add([0.16, 1.5, 0.16], at(p, 0.2), STONE, { heading });
      builder.solid.beam(at(p, 0.8), at(p + 3.05, 0.8), 0.26, RAIL);
      builder.solid.beam(at(p, 0.45), at(p + 3.05, 0.45), 0.12, RAIL);
    }
  }
  for (const { from, to, side } of CLIFFS) {
    const way = side === "left" ? -1 : 1;
    for (let p = from + 2; p < to; p += 6) {
      const { x, y, z } = beside(p, way, 0.15);
      const site = builder.at([x, y, z], headingAt(p));
      site.solid([0.16, 1, 0.16], [0, 0.4, 0], 0xf1f2ee);
      site.glow([0.18, 0.2, 0.18], [0, 0.75, 0], 0xff5a3c);
    }
  }
}

/** The highest ground below a board, and just in front of it, where it'd hide it. */
function groundBelow(site: Site, half: number) {
  const spots = [-half, 0, half].flatMap((right) =>
    [0.3, -1, -2.5, -4].map((ahead) => site.place(right, 0, ahead))
  );
  return Math.max(...spots.map(([x, , z]) => groundAt(x, z)));
}

/** Boards with arrows round the tightest bends, and mirrors to see past them. */
const TIGHT = [
  { from: 1908, to: 1965, way: -1, point: 1 },
  { from: 2145, to: 2173, way: 1, point: -1 },
  { from: 2530, to: 2570, way: 1, point: -1 },
  { from: 2590, to: 2604, way: -1, point: 1 },
  { from: 2685, to: 2725, way: 1, point: -1 },
];
function buildArrows(builder: Builder) {
  const boards = new Quads();
  const arrow = (point: number) => (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#f2b61c";
    ctx.fillRect(-64, -64, 128, 128);
    ctx.strokeStyle = "#17181c";
    ctx.lineWidth = 30;
    // It has to point along the road, also when everything is mirrored.
    ctx.scale(isMirrored() ? -point : point, 1);
    ctx.beginPath();
    ctx.moveTo(-26, -46);
    ctx.lineTo(24, 0);
    ctx.lineTo(-26, 46);
    ctx.stroke();
  };
  const { texture, part } = pictures(128, 128, [arrow(-1), arrow(1)]);
  for (const { from, to, way, point } of TIGHT) {
    for (let p = from; p <= to; p += 7) {
      const { x, y, z } = beside(p, way, 0.5);
      const ground = Math.max(y, groundAt(x, z));
      // Towards those who come round the bend.
      const heading = headingAt(p - 9);
      const site = builder.at([x, ground, z], heading);
      const clear = groundBelow(site, 0.8) - ground + 1.2;
      const up = ground > y + 1 ? clear : Math.max(1.9, clear);
      site.solid([0.14, up + 0.6, 0.14], [0, up / 2, 0.06], STONE);
      boards.add([
        site.place(-0.8, up - 0.8, -0.05),
        site.place(0.8, up - 0.8, -0.05),
        site.place(0.8, up + 0.8, -0.05),
        site.place(-0.8, up + 0.8, -0.05),
      ], part(point < 0 ? 0 : 1));
    }
    const middle = (from + to) / 2;
    const spot = beside(middle, way, 1.6);
    const base = groundAt(spot.x, spot.z);
    const site = builder.at([spot.x, base, spot.z], headingAt(middle - 12));
    const up = Math.max(4, spot.y - base + 4);
    site.solid([0.18, up, 0.18], [0, up / 2, 0], 0xff7a1a);
    site.solid([1.5, 1.5, 0.12], [0, up, 0], 0xff7a1a);
    site.glow([1.2, 1.2, 0.05], [0, up, -0.08], 0x8f9ac8);
  }
  return boards.build(
    seeThrough(new THREE.MeshBasicMaterial({ map: texture })),
  );
}

/** Lamps on wooden poles, with wires from one to the next. */
export const POLE_GAP = 42;
export const POLES_FROM = 1515;
function addPoles(builder: Builder) {
  let last: Place | null = null;
  for (let p = POLES_FROM; p < 3040; p += POLE_GAP) {
    // Wires never hang over the road.
    const { x, z } = beside(p, -1, 2.6);
    const road = FREEWAY.at(p);
    const ground = groundAt(x, z);
    const top = road.y + 8.5;
    const site = builder.at([x, road.y, z], road.heading);
    const high = top - ground + 1;
    site.solid([0.28, high, 0.28], [0, top - road.y - high / 2, 0], 0x5a4638);
    site.solid([0.12, 0.12, 1.8], [0, 8, 0], 0x5a4638);
    site.solid([2.6, 0.1, 0.1], [1.2, 6.6, 0], 0x5a4638);
    site.glow([0.6, 0.16, 0.4], [2.5, 6.5, 0], 0xffdfa0);
    const end = site.place(0, 8.1, 0);
    const from = last;
    const isClear = from && [0.25, 0.5, 0.75].every((part) =>
      offRoad(
        from[0] + (end[0] - from[0]) * part,
        from[2] + (end[2] - from[2]) * part,
      ) > 0.5
    );
    if (isClear) builder.solid.beam(from, end, 0.05, 0x1c1e22);
    last = end;
  }
}

/** Scarecrows, and heaps of straw. */
function addFarming(builder: Builder) {
  for (let n = 0, count = 0; n < 300 && count < 16; n++) {
    const { x: cx, z: cz, radius } = PADDIES[n % PADDIES.length];
    const [x, z] = [
      cx + (luck(n, 31) - 0.5) * 2 * radius,
      cz + (luck(n, 32) - 0.5) * 2 * radius,
    ];
    if (paddyAt(x, z) < 0.9 || offRoad(x, z) < 9) continue;
    count++;
    const site = builder.at([x, groundAt(x, z), z], 6 * luck(n, 33));
    site.solid([0.12, 2.3, 0.12], [0, 1.1, 0], DARK_WOOD);
    site.solid([1.9, 0.12, 0.12], [0, 1.6, 0], DARK_WOOD);
    site.solid([1, 0.9, 0.3], [0, 1.35, 0], count % 2 ? 0x8a3a3a : 0x3a5a8a);
    site.solid([0.42, 0.42, 0.42], [0, 2.1, 0], 0xe8dcc0);
    site.solid([1, 0.1, 1], [0, 2.36, 0], 0xc9a860);
    site.solid([0.5, 0.25, 0.5], [0, 2.5, 0], 0xc9a860);
  }
}

/** One in each square of this size at most, where there's room. */
const TREE_GAP = 8;
/** They keep this far from the edge of the road. */
const TREES_FROM = 7.5;
function buildTrees(houses: Place[]) {
  const cedars = new Copies();
  const cherries = new Copies();
  const { west, east, south } = NEAR_LAND;
  for (let i = west - 60; i < east + 60; i += TREE_GAP) {
    for (let j = south - 40; j < CITY_END - 14; j += TREE_GAP) {
      const x = i + TREE_GAP * luck(i, j, 1);
      const z = j + TREE_GAP * luck(i, j, 2);
      const out = offRoad(x, z);
      if (out < TREES_FROM || out > 150) continue;
      if (paddyAt(x, z) > 0.05 || !clearOf(x, z, houses, 9)) continue;
      if (isUnderMonster(x, z)) continue;
      const toShrine = Math.hypot(x - SHRINE.x, z - SHRINE.z);
      const size = 0.7 + 0.6 * luck(i, j, 3);
      const y = groundAt(x, z);
      const heading = 6 * luck(i, j, 4);
      if (toShrine < SHRINE.radius + 5) {
        // Only blossom round the edge of it, and not in front.
        if (toShrine < SHRINE.radius - 5 || z > SHRINE.z + 8) continue;
        const high = 8 * size;
        cherries.add([x, y - 0.2, z], { size: [high, high, high], heading });
        continue;
      }
      const isThin = z > -470;
      if (luck(i, j, 5) < (isThin ? 0.75 : 0.28 + out / 400)) continue;
      if (luck(i, j, 6) < (isThin ? 0.45 : 0.04)) {
        const high = 8 * size;
        cherries.add([x, y - 0.2, z], { size: [high, high, high], heading });
      } else {
        const high = 13 * size;
        const wide = high * (0.8 + 0.4 * luck(i, j, 7));
        cedars.add([x, y - 0.4, z], { size: [wide, high, wide], heading });
      }
    }
  }
  return [cedars.build(cedar()), cherries.build(cherry())];
}

/** What the signs at the side of the road say. */
const SIGNS = [
  { progress: 1500, way: 1, text: ["白熊村", "Shirokuma Village"] },
  { progress: 1815, way: 1, text: ["急カーブ", "STEEP & WINDING"] },
  { progress: 2375, way: 1, text: ["氷熊神社", "Ice Bear Shrine"] },
  { progress: 2514, way: 1, text: ["猿に注意", "SNOW MONKEYS"] },
  { progress: 2960, way: -1, text: ["東京", "Tokyo 5 km"] },
];
function buildSigns(builder: Builder) {
  const boards = new Quads();
  const { texture, part } = pictures(
    256,
    160,
    SIGNS.map(({ text: [big, small] }) => (ctx) => {
      ctx.fillStyle = "#5a3a26";
      ctx.fillRect(-128, -80, 256, 160);
      ctx.strokeStyle = ctx.fillStyle = "#f6ead0";
      ctx.lineWidth = 6;
      ctx.strokeRect(-119, -71, 238, 142);
      ctx.font = `900 72px ${SIGN_FONT}`;
      ctx.fillText(big, 0, -20, 220);
      ctx.font = "700 27px sans-serif";
      ctx.fillText(small, 0, 42, 220);
    }),
  );
  SIGNS.forEach(({ progress, way }, i) => {
    const { x, y, z } = beside(progress, way, 2.8);
    const site = builder.at([x, y, z], headingAt(progress));
    const low = Math.max(2.3, groundBelow(site, 2) - y + 0.7);
    const top = low + 2.5;
    for (const side of [-1.3, 1.3]) {
      const [a, , b] = site.place(side, 0, 0.1);
      const from = groundAt(a, b) - y - 0.5;
      site.solid(
        [0.18, top - from, 0.18],
        [side, (top + from) / 2, 0.1],
        DARK_WOOD,
      );
    }
    site.solid([4.2, 2.7, 0.14], [0, (low + top) / 2, 0.02], DARK_WOOD);
    boards.add([
      site.place(-2, low, -0.08),
      site.place(2, low, -0.08),
      site.place(2, top, -0.08),
      site.place(-2, top, -0.08),
    ], part(i));
  });
  return boards.build(
    seeThrough(new THREE.MeshBasicMaterial({ map: texture })),
  );
}

export function buildCountryside() {
  const builder = new Builder();
  const land = landMaterial();
  const houses = addVillage(builder);
  addShrine(builder);
  addGates(builder);
  addRails(builder);
  addPoles(builder);
  addFarming(builder);
  const arrows = buildArrows(builder);
  const signs = buildSigns(builder);
  return [
    buildLand(land),
    ...PADDIES.map((field) => buildField(field, land)),
    ...buildVerges(land),
    ...buildTrees(houses),
    arrows,
    signs,
    ...builder.build(),
  ];
}
