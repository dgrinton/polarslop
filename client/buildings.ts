/** The buildings of Tokyo, in a few shapes, and the bridges between them. */
// @ts-types="@types/three"
import * as THREE from "three";
import { CLOSED_ROADS, FREEWAY, STREET } from "../shared/freeway.ts";
import { Boxes, luck, type Place } from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import { NOT_REFLECTED } from "./scene.ts";

const WALLS = [0x5f6678, 0x6d6878, 0x4c5468, 0x726c70, 0x434a60, 0x5f566e];
const ROOF = 0x4a4e5c;
const DARK = 0x23262f;
const STEEL = 0x8b93a0;
const RED = 0xff3b30;
/** Of the lines of light along their edges. */
const ACCENTS = [0x28e0ff, 0xff3fa4, 0xff9a3c, 0x9a6bff, 0x4dffb0];
/** How many of them have those. */
const WITH_LINES = 0.4;

/** Higher than this, they're towers, which come in other shapes. */
const TALL = 42;
const FLOOR = 3.3;
/** Only those this near the road have things on their walls. */
const DETAILED_UNTIL = 80;

/** How many neighbours have a bridge between them: over a street, or a gap. */
const BRIDGES_OVER_STREET = 0.85;
const BRIDGES_IN_BLOCK = 0.3;
const BRIDGE = { wide: 3.6, high: 3.2 };
/** They stay this far from the middle of a road, and this far off the street. */
const BRIDGE_CLEAR = 17;
const BRIDGE_LOWEST = 6;

/** How walls look. The numbers are for the shader. */
const WALL = { flats: 0, offices: 1, glass: 2, braced: 3, armor: 4 };
const CAPSULE = 5;
const WALKWAY = 6;
/** And roofs. */
const TOP = { plain: 0, pad: 1, solar: 2, skylight: 3, lines: 4 };

export const GLSL_LUCK = `
  float luck(vec2 at) {
    return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
  }`;

const glsl = (color: number) => {
  const { r, g, b } = new THREE.Color(color);
  return `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;
};

/** vStyle: how the walls look, the roof, a number of its own, and its accent. */
const LOOK = `
  float seed = vStyle.z;
  vec3 accent = vec3(0.0);
  ${
  ACCENTS.map((color, i) =>
    `if (abs(vStyle.w - ${i + 1}.0) < 0.5) accent = ${glsl(color)};`
  ).join("\n  ")
}
  // How many metres there are in a pixel, along a wall, and up it.
  float fine = length(fwidth(vLocal.xz));
  float fineUp = fwidth(vLocal.y);
  if (vFacing.y > 0.5) {
    vec2 at = vLocal.xz;
    vec2 rim = vHalf.xz - abs(at);
    float edge = min(rim.x, rim.y);
    #ifdef ROUND
      edge = vHalf.x - length(at);
    #endif
    bool isSloped = vFacing.y < 0.99;
    float top = vStyle.y;
    vec2 panel = at / vec2(1.7, 2.5);
    vec2 in_ = min(fract(panel), 1.0 - fract(panel)) * vec2(1.7, 2.5);
    float seams = 1.0 - smoothstep(0.05, 0.12 + fine, min(in_.x, in_.y));
    seams *= 1.0 - smoothstep(0.3, 1.2, fine);
    float some = luck(floor(panel) + seed * 31.0);
    float inside = step(1.1, edge);
    if (isSloped || top == ${TOP.solar}.0 || top == ${TOP.skylight}.0) {
      bool isGlass = top == ${TOP.skylight}.0;
      vec3 sheet = mix(vec3(0.03, 0.06, 0.16), vec3(0.06, 0.11, 0.26), some);
      diffuseColor.rgb = mix(diffuseColor.rgb,
        mix(sheet, vec3(0.3, 0.33, 0.4), seams), inside);
      float on = step(isGlass ? 0.45 : 0.9, some);
      vec3 tint = mix(vec3(1.0, 0.72, 0.4), vec3(0.45, 0.8, 1.0),
        step(0.5, seed));
      totalEmissiveRadiance += inside * (1.0 - seams) *
        (on * 0.5 * tint + vec3(0.015, 0.03, 0.07));
    } else if (top == ${TOP.pad}.0) {
      // Somewhere to land.
      float far = length(at);
      float size = min(vHalf.x, vHalf.z) * 0.78;
      float blur = 0.06 + fine;
      float ring = 1.0 - smoothstep(0.14, 0.14 + blur, abs(far - size));
      float inner = 1.0 - smoothstep(0.08, 0.08 + blur, abs(far - size * 0.72));
      vec2 h = abs(at);
      float letter = max(
        (1.0 - smoothstep(0.3, 0.3 + blur, abs(h.x - 1.5))) * step(h.y, 2.3),
        (1.0 - smoothstep(0.3, 0.3 + blur, h.y)) * step(h.x, 1.5));
      diffuseColor.rgb *= 1.0 - 0.45 * step(far, size);
      // Lamps go round it.
      float turn = atan(at.y, at.x) / 6.2832;
      float lamp = 0.35 + 0.65 * step(0.6, fract(turn * 12.0 + time * 0.7));
      vec3 color = vStyle.w < 0.5 ? vec3(1.0, 0.75, 0.2) : accent;
      totalEmissiveRadiance += color * (ring * lamp + 0.35 * inner) +
        0.5 * letter * vec3(1.0, 0.95, 0.85);
    } else if (top == ${TOP.lines}.0) {
      // Hatches, with light round some of them.
      vec2 plate = at / 4.2 + seed * 5.0;
      vec2 off = min(fract(plate), 1.0 - fract(plate)) * 4.2;
      float in2 = min(off.x, off.y);
      float which = luck(floor(plate) + seed * 17.0);
      diffuseColor.rgb *= 0.75 + 0.5 * which;
      float line = (1.0 - smoothstep(0.05, 0.1 + fine, abs(in2 - 0.45))) *
        step(0.68, which) * inside;
      vec3 color = vStyle.w < 0.5 ? vec3(0.5, 0.75, 1.0) : accent;
      totalEmissiveRadiance += 0.7 * line * color;
    } else {
      diffuseColor.rgb *= 0.8 + 0.3 * some * inside - 0.2 * seams;
    }
    totalEmissiveRadiance += accent * 0.9 * step(seed, 0.7) *
      (1.0 - smoothstep(0.16, 0.2 + fine, abs(edge - 0.3)));
  } else if (abs(vFacing.y) < 0.5) {
    bool isX = abs(vFacing.x) > 0.5;
    float u = isX ? vLocal.z : vLocal.x;
    float halfWide = isX ? vHalf.z : vHalf.x;
    #ifdef ROUND
      u = atan(vLocal.z, vLocal.x) * vHalf.x;
      halfWide = 1000.0;
    #endif
    float v = vSpot.y - float(${STREET});
    float look = vStyle.x;
    float side = seed + dot(vFacing.xz, vec2(0.31, 0.17));
    #ifdef ROUND
      side = seed;
    #endif
    if (look == ${CAPSULE}.0) {
      // One round window, and a seam round the edge.
      float far = length(vec2(u, vLocal.y));
      float blur = 0.04 + fine;
      float pane = 1.0 - smoothstep(0.72, 0.72 + blur, far);
      float frame = (1.0 - smoothstep(0.95, 0.95 + blur, far)) - pane;
      float isOn = step(0.45, seed);
      diffuseColor.rgb *= 1.0 - 0.55 * frame - 0.7 * pane;
      totalEmissiveRadiance += pane * isOn *
        mix(vec3(1.0, 0.68, 0.32), vec3(0.5, 0.85, 1.0), step(0.8, seed));
    } else if (look == ${WALKWAY}.0) {
      // Glass all along, with frames, and people going over.
      float up = vLocal.y / (2.0 * vHalf.y) + 0.5;
      float glass = smoothstep(0.2, 0.25, up) *
        (1.0 - smoothstep(0.8, 0.85, up)) * step(0.5, vHalf.z - abs(u));
      float post = 1.0 - smoothstep(0.08, 0.13 + fine,
        abs(fract(u / 2.0) - 0.5) * 2.0);
      float walk = u / 1.3 + time * (isX && vFacing.x > 0.0 ? 0.7 : -0.7);
      float someone = step(0.72, luck(vec2(floor(walk), seed * 50.0))) *
        (1.0 - smoothstep(0.17, 0.25, abs(fract(walk) - 0.5))) *
        (1.0 - smoothstep(0.6, 0.64, up));
      vec3 tint = mix(vec3(1.0, 0.76, 0.45), vec3(0.55, 0.88, 1.0),
        step(0.5, seed));
      totalEmissiveRadiance += 0.72 * glass * (1.0 - 0.8 * post) *
        (1.0 - 0.75 * someone) * tint;
    } else {
      // Panes are this wide and high, and this much of each is wall.
      vec2 size = vec2(2.7, ${FLOOR});
      vec2 wall = vec2(0.14, 0.24);
      float byFloor = 0.0;
      if (look == ${WALL.offices}.0) {
        size.x = 5.4;
        wall = vec2(0.015, 0.3);
        byFloor = 0.55;
      } else if (look == ${WALL.glass}.0) {
        size = vec2(1.35, ${(FLOOR * 2).toFixed(1)});
        wall = vec2(0.1, 0.03);
        byFloor = 0.25;
      } else if (look == ${WALL.armor}.0) {
        size = vec2(1.8, ${(FLOOR * 1.5).toFixed(2)});
        wall = vec2(0.32, 0.12);
      }
      vec2 pane = vec2(u, v) / size;
      vec2 cell = floor(pane);
      vec2 in_ = fract(pane);
      vec2 blur = vec2(fine, fineUp) / size;
      vec2 open = smoothstep(wall - blur, wall + blur, in_) *
        (1.0 - smoothstep(1.0 - wall - blur, 1.0 - wall + blur, in_));
      float chance = luck(cell + 17.0 * side);
      float whole = luck(vec2(cell.y, side * 91.0));
      float isLit = step(look == ${WALL.armor}.0 ? 0.74 : 0.6,
        mix(chance, whole, byFloor));
      float glass = open.x * open.y;
      float mask = mix(glass * isLit, 0.16,
        smoothstep(0.35, 0.9, max(blur.x, blur.y)));
      vec3 tint = mix(vec3(1.0, 0.72, 0.38), vec3(0.6, 0.84, 1.0),
        step(0.55, luck(vec2(seed, 3.0)) * 0.7 + 0.3 * luck(cell)));
      // Something's on the ceiling, and people have furniture.
      float room = 0.75 + 0.4 * smoothstep(0.55, 0.8, in_.y) -
        0.35 * step(in_.y, 0.3 + 0.3 * luck(cell + 5.0)) *
        step(0.5, luck(vec2(floor(u / 0.7), cell.y)));
      totalEmissiveRadiance += mask * room * tint * (0.45 + 0.45 * chance);
      diffuseColor.rgb *= 1.0 - 0.5 * glass;
      float near = 1.0 - smoothstep(0.25, 0.9, fine);
      // Where one panel of the wall meets the next.
      float joint = 1.0 - smoothstep(0.04, 0.08 + fineUp,
        abs(fract(v / size.y + 0.5) - 0.5) * size.y);
      diffuseColor.rgb *= 1.0 - 0.35 * joint * near;
      if (look == ${WALL.braced}.0) {
        // Big steel crosses from corner to corner.
        float tall = 2.0 * min(halfWide, 12.0);
        vec2 cross_ = vec2(u / (2.0 * min(halfWide, 12.0)) + 0.5, v / tall);
        vec2 on = abs(fract(cross_) - 0.5);
        float far = abs(on.x - on.y) * tall * 0.7;
        float brace = 1.0 - smoothstep(0.38, 0.42 + fine, far);
        float middle = 1.0 - smoothstep(0.05, 0.09 + fine, far);
        totalEmissiveRadiance *= 1.0 - brace;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.22, 0.28), brace);
        totalEmissiveRadiance += 0.75 * middle * accent;
      } else if (look == ${WALL.armor}.0) {
        // Light runs up channels in the wall.
        float channel = floor(u / 3.6);
        float off = abs(fract(u / 3.6) - 0.5) * 3.6;
        float line = (1.0 - smoothstep(0.06, 0.1 + fine, off)) *
          step(0.55, luck(vec2(channel, side * 13.0)));
        float pulse = fract(v / 26.0 - time * 0.22 + luck(vec2(channel, seed)));
        vec3 color = vStyle.w < 0.5 ? vec3(0.35, 0.65, 1.0) : accent;
        totalEmissiveRadiance += line * color *
          (0.12 + 1.1 * smoothstep(0.72, 1.0, pulse));
      }
      // Lines of light up the corners, and round the top.
      float corner = halfWide - abs(u);
      float below = vHalf.y - vLocal.y;
      // Some have only one of those.
      float trim = max(step(0.35, seed) *
        (1.0 - smoothstep(0.14, 0.18 + fine, abs(corner - 0.25))),
        step(seed, 0.7) *
        (1.0 - smoothstep(0.14, 0.18 + fineUp, abs(below - 0.35))));
      totalEmissiveRadiance = mix(totalEmissiveRadiance, accent,
        trim * step(0.5, vStyle.w));
      // Shops on the ground floor.
      float shop = step(v, 3.6) * step(0.6, v);
      totalEmissiveRadiance += shop * 0.55 * mix(vec3(1.0, 0.5, 0.75),
        vec3(1.0, 0.85, 0.5), luck(vec2(floor(u / 6.0), side)));
    }
  }`;

function material(time: { value: number }, isRound = false) {
  const made = seeThrough(new THREE.MeshLambertMaterial());
  if (isRound) made.defines = { ROUND: "" };
  // Or else it takes it to be the same as others that start with seeThrough.
  made.customProgramCacheKey = () => `buildings ${isRound}`;
  const before = made.onBeforeCompile;
  made.onBeforeCompile = (shader, renderer) => {
    before.call(made, shader, renderer);
    shader.uniforms.time = time;
    // Flat, as luck() makes noise of the slightest difference between pixels.
    const passed = (flat: string) => `
      varying vec3 vSpot;
      varying vec3 vLocal;
      ${flat} vec3 vFacing;
      ${flat} vec3 vHalf;
      ${flat} vec4 vStyle;`;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nattribute vec4 style;${passed("flat varying")}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz),
          length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSpot = (instanceMatrix * vec4(position, 1.0)).xyz;
        vLocal = position * size;
        vHalf = size / 2.0;
        vFacing = normal;
        vStyle = style;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float time;${
          passed("flat varying")
        }\n${GLSL_LUCK}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\n${LOOK}`,
      );
  };
  return made;
}

type Style = [wall: number, top: number, seed: number, accent: number];

/** One shape, many times over, each with a style of its own. */
class Shapes {
  #matrices: THREE.Matrix4[] = [];
  #colors: THREE.Color[] = [];
  #styles: number[] = [];
  #object = new THREE.Object3D();

  add(
    size: Place,
    at: Place,
    color: number,
    style: Style,
    { heading = 0, pitch = 0 } = {},
  ) {
    const object = this.#object;
    object.position.set(...at);
    object.rotation.set(pitch, heading, 0, "YXZ");
    object.scale.set(...size);
    object.updateMatrix();
    this.#matrices.push(object.matrix.clone());
    this.#colors.push(new THREE.Color(color));
    this.#styles.push(...style);
  }

  build(shape: THREE.BufferGeometry, look: THREE.Material) {
    shape.setAttribute(
      "style",
      new THREE.InstancedBufferAttribute(new Float32Array(this.#styles), 4),
    );
    const mesh = new THREE.InstancedMesh(shape, look, this.#matrices.length);
    this.#matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    this.#colors.forEach((color, i) => mesh.setColorAt(i, color));
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  }
}

/** Flat faces, each given by its corners, counterclockwise from outside. */
function solid(faces: Place[][]) {
  const points = faces.flatMap((face) =>
    face.slice(2).flatMap((_, i) => [face[0], face[i + 1], face[i + 2]])
  );
  const shape = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points.flat(), 3),
  );
  shape.computeVertexNormals();
  return shape;
}
const H = 0.5;
/** Slopes down towards the front, which is +z. */
const wedge = () =>
  solid([
    [[-H, -H, H], [H, -H, H], [H, H, -H], [-H, H, -H]],
    [[H, -H, -H], [-H, -H, -H], [-H, H, -H], [H, H, -H]],
    [[H, -H, H], [H, -H, -H], [H, H, -H]],
    [[-H, -H, -H], [-H, -H, H], [-H, H, -H]],
  ]);
/** Slopes down both ways from the middle. */
const gable = () =>
  solid([
    [[-H, -H, H], [H, -H, H], [H, H, 0], [-H, H, 0]],
    [[H, -H, -H], [-H, -H, -H], [-H, H, 0], [H, H, 0]],
    [[H, -H, H], [H, -H, -H], [H, H, 0]],
    [[-H, -H, -H], [-H, -H, H], [-H, H, 0]],
  ]);

/** Where one may stand, and how high. */
export interface Lot {
  i: number;
  j: number;
  x: number;
  z: number;
  wide: number;
  long: number;
  height: number;
  /** From the middle of the freeway. */
  far: number;
  /** The way its front faces: along x or z. */
  front: readonly [x: number, z: number];
}
/** One that's been built. */
interface Building extends Lot {
  /** Up to where its walls go straight up. */
  walls: number;
  style: Style;
  /** Whether there's nothing in the way on its walls, and on its roof. */
  hasPlainWalls: boolean;
  hasFlatRoof: boolean;
  /** On its front. */
  hasScreen: boolean;
}

export class Buildings {
  #boxes = new Shapes();
  #wedges = new Shapes();
  #gables = new Shapes();
  #rounds = new Shapes();
  #solid = new Boxes();
  #glow = new Boxes();
  #all = new Map<string, Building>();

  add(lot: Lot): Building {
    const { i, j, x, z, wide, long, height, far, front } = lot;
    const pick = (n: number) => luck(i, j, n);
    const wall = WALLS[Math.floor(pick(3) * WALLS.length)];
    const accent = pick(30) < WITH_LINES
      ? 1 + Math.floor(pick(31) * ACCENTS.length)
      : 0;
    const walls = Math.floor(pick(32) * 5);
    const style: Style = [
      walls,
      1 + Math.floor(pick(33) * 4),
      pick(34),
      accent,
    ];
    const building: Building = {
      ...{ ...lot, walls: height, style },
      ...{ hasPlainWalls: true, hasFlatRoof: false, hasScreen: false },
    };
    this.#all.set(`${i} ${j}`, building);
    const heading = Math.atan2(front[0], front[1]);
    // The sides swap when it's turned.
    const [across, deep] = front[0] ? [long, wide] : [wide, long];
    const box = (w: number, from: number, to: number, l: number) =>
      this.#boxes.add(
        [w, to - from, l],
        [x, STREET + (from + to) / 2, z],
        wall,
        style,
      );
    const slope = (shapes: Shapes, from: number, high: number, part = 1) =>
      shapes.add(
        [across * part, high, deep * part],
        [x, STREET + from + high / 2, z],
        wall,
        style,
        { heading },
      );
    const shape = pick(35);

    if (height > TALL) {
      if (shape < 0.3) {
        // In steps, with a slanted top.
        const [first, second] = [height * 0.5, height * 0.8];
        box(wide, 0, first, long);
        box(wide * 0.78, first, second, long * 0.78);
        box(wide * 0.54, second, height, long * 0.54);
        slope(this.#wedges, height, 7, 0.54);
        this.#mast(x, height + 5, z, 12);
        building.walls = first;
      } else if (shape < 0.52) {
        const across = Math.min(wide, long);
        this.#rounds.add(
          [across, height, across],
          [x, STREET + height / 2, z],
          wall,
          [
            walls === WALL.braced ? WALL.glass : walls,
            TOP.pad,
            style[2],
            accent,
          ],
        );
        // Rings round it.
        for (const part of [0.45, 0.72, 0.96]) {
          this.#rounds.add(
            [across + 1.8, 0.9, across + 1.8],
            [x, STREET + height * part, z],
            DARK,
            [WALL.armor, TOP.plain, style[2], accent || 1],
          );
        }
        [building.wide, building.long] = [across, across];
        building.hasPlainWalls = false;
      } else if (shape < 0.76) {
        // Cut off at an angle.
        const high = 10 + 8 * pick(36);
        box(wide, 0, height - high, long);
        slope(this.#wedges, height - high, high);
        building.walls = height - high;
      } else {
        box(wide, 0, height, long);
        building.hasFlatRoof = true;
        this.#crown(building);
      }
    } else if (shape < 0.13 && height > 13 && far < 2 * DETAILED_UNTIL) {
      this.#capsules(building);
    } else if (shape < 0.42) {
      const high = Math.min(3 + 4 * pick(36), height * 0.4);
      box(wide, 0, height - high, long);
      slope(this.#wedges, height - high, high);
      building.walls = height - high;
    } else if (shape < 0.57) {
      const high = Math.min(3.5 + 2.5 * pick(36), height * 0.4);
      box(wide, 0, height - high, long);
      slope(this.#gables, height - high, high);
      building.walls = height - high;
    } else if (shape < 0.68) {
      // Like the teeth of a saw.
      const high = Math.min(3, height * 0.3);
      const teeth = 3;
      box(wide, 0, height - high, long);
      for (let n = 0; n < teeth; n++) {
        const off = ((n + 0.5) / teeth - 0.5) * deep;
        this.#wedges.add(
          [across, high, deep / teeth],
          [
            x + front[0] * off,
            STREET + height - high / 2,
            z + front[1] * off,
          ],
          wall,
          [walls, TOP.skylight, pick(40 + n), accent],
          { heading },
        );
      }
      building.walls = height - high;
    } else {
      box(wide, 0, height, long);
      building.hasFlatRoof = true;
      this.#clutter(building);
    }
    if (building.hasPlainWalls && far < DETAILED_UNTIL) this.#detail(building);
    return building;
  }

  /** One that's only seen from far away. */
  addPlain(lot: Omit<Lot, "far" | "front">) {
    const { i, j, x, z, wide, long, height } = lot;
    const pick = (n: number) => luck(i, j, n);
    const wall = WALLS[Math.floor(pick(3) * WALLS.length)];
    const accent = pick(30) < WITH_LINES / 2
      ? 1 + Math.floor(pick(31) * ACCENTS.length)
      : 0;
    const style: Style = [
      Math.floor(pick(32) * 5),
      1 + Math.floor(pick(33) * 4),
      pick(34),
      accent,
    ];
    const size: Place = [wide, height, long];
    this.#boxes.add(size, [x, STREET + height / 2, z], wall, style);
    if (pick(35) > 0.4) return;
    const high = 3 + 5 * pick(36);
    const heading = Math.PI * Math.floor(2 * pick(37));
    const at: Place = [x, STREET + height + high / 2, z];
    this.#wedges.add([wide, high, long], at, wall, style, { heading });
  }

  #mast(x: number, from: number, z: number, high: number) {
    const y = STREET + from;
    this.#solid.add([0.35, high, 0.35], [x, y + high / 2, z], STEEL);
    this.#glow.add([0.7, 0.7, 0.7], [x, y + high, z], RED);
  }

  /** A ledge round a flat roof, and what's on it. */
  #clutter({ i, j, x, z, wide, long, height, style }: Building) {
    const top = STREET + height;
    for (const side of [-1, 1]) {
      const [a, b] = [side * (long / 2 - 0.15), side * (wide / 2 - 0.15)];
      this.#solid.add([wide, 0.5, 0.3], [x, top + 0.25, z + a], ROOF);
      this.#solid.add([0.3, 0.5, long], [x + b, top + 0.25, z], ROOF);
    }
    const isPad = style[1] === TOP.pad;
    for (let k = 0; k < (isPad ? 2 : 5); k++) {
      const [u, v] = isPad
        ? [k - 0.5, k - 0.5]
        : [luck(i, j, 4 + k) - 0.5, luck(i, j, 9 + k) - 0.5];
      const size: Place = [
        1.5 + 2 * luck(k, i, j),
        1.2 + k % 2,
        1.5 + 1.5 * luck(k, j, i),
      ];
      const at: Place = [
        x + u * (wide - 4),
        top + size[1] / 2,
        z + v * (long - 4),
      ];
      this.#solid.add(size, at, k % 3 ? STEEL : ROOF);
      // A fan on top, or a light on its side.
      const up = at[1] + size[1] / 2;
      this.#solid.add([size[0] * 0.6, 0.12, size[2] * 0.6], [
        ...[at[0], up + 0.05, at[2]] as const,
      ], DARK);
      if (k % 2 === 0) {
        this.#glow.add([size[0] + 0.06, 0.16, size[2] + 0.06], [
          ...[at[0], up - 0.35, at[2]] as const,
        ], ACCENTS[(k + i + 50) % ACCENTS.length]);
      }
    }
    if (luck(i, j, 37) < 0.4) {
      const [sx, sz] = [luck(i, j, 38) < 0.5 ? -1 : 1, 1];
      const [mx, mz] = [x + sx * (wide / 2 - 1), z + sz * (long / 2 - 1)];
      this.#mast(mx, height, mz, 5 + 4 * luck(i, j, 39));
      for (const up of [2.4, 3.4]) {
        this.#solid.add([1.6, 0.12, 0.12], [mx, top + up, mz], STEEL);
      }
    }
  }

  /** Fins on the corners of a tower, that go on above it. */
  #crown(building: Building) {
    const { x, z, wide, long, height, style } = building;
    this.#clutter(building);
    const color = ACCENTS[(style[3] || 1) - 1];
    const high = 9;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const [a, b] = [x + sx * wide / 2, z + sz * long / 2];
        const y = STREET + height + high / 2 - 8;
        this.#solid.add([1.1, high + 16, 1.1], [a, y, b], DARK);
        this.#glow.add([0.3, high + 14, 0.3], [
          ...[a + sx * 0.5, y, b + sz * 0.5] as const,
        ], color);
      }
    }
    this.#mast(x, height, z, 16);
  }

  /** Rooms like boxes, plugged into the sides of a core. */
  #capsules(building: Building) {
    const { i, j, x, z, wide, long, height, style } = building;
    const [w, l] = [wide - 5, long - 5];
    const mid = STREET + height / 2;
    this.#boxes.add([w, height, l], [x, mid, z], DARK, [
      ...[WALL.armor, TOP.lines, style[2], style[3]] as const,
    ]);
    const [high, across] = [2.7, 3];
    const levels = Math.floor((height - 4.5) / high);
    for (let level = 0; level < levels; level++) {
      const y = STREET + 4.5 + (level + 0.5) * high;
      for (let face = 0; face < 4; face++) {
        const isX = face % 2 === 0;
        const way = face < 2 ? 1 : -1;
        const length = isX ? l : w;
        const count = Math.floor(length / across);
        for (let n = 0; n < count; n++) {
          const who = luck(i * 7 + level, j * 5 + n, face);
          if (who < 0.12) continue;
          // They don't all stick out as far.
          const deep = 2 + 1.1 * luck(n + level, face, i + j);
          const off = (n - (count - 1) / 2) * across;
          const out = way * ((isX ? w : l) / 2 + deep / 2);
          const size: Place = [across - 0.25, high - 0.25, deep];
          this.#boxes.add(
            size,
            [x + (isX ? out : off), y, z + (isX ? off : out)],
            who > 0.9 ? 0xb4583c : 0x9ca2ac,
            [CAPSULE, TOP.plain, luck(n, level, face + i), 0],
            { heading: Math.atan2(isX ? way : 0, isX ? 0 : way) },
          );
        }
      }
    }
    const top = STREET + height;
    this.#solid.add([w * 0.5, 3, l * 0.5], [x, top + 1.5, z], ROOF);
    this.#mast(x, height + 3, z, 6);
    building.hasPlainWalls = false;
  }

  /** Pipes, balconies and machines on its walls, other than the front. */
  #detail({ i, j, x, z, wide, long, walls, front, style }: Building) {
    for (const way of [-1, 1]) {
      // The sides are to the left and right of the front.
      const [nx, nz] = [front[1] * way, front[0] * way];
      const out = (nx ? wide : long) / 2;
      const half = (nx ? long : wide) / 2;
      const at = (along: number, up: number, off: number): Place => [
        x + nx * (out + off) + Math.abs(nz) * along,
        STREET + up,
        z + nz * (out + off) + Math.abs(nx) * along,
      ];
      const size = (along: number, up: number, thick: number): Place =>
        nx ? [thick, up, along] : [along, up, thick];
      const color = WALLS[(i + j + 60) % WALLS.length];
      if (style[0] === WALL.flats) {
        for (let up = FLOOR; up < walls - 1; up += FLOOR) {
          this.#solid.add(size(half * 1.3, 0.2, 1.1), at(0, up, 0.5), ROOF);
          this.#solid.add(
            size(half * 1.3, 0.9, 0.1),
            at(0, up + 0.5, 1),
            color,
          );
        }
      } else {
        // Steel ribs, and a machine or two.
        for (const part of [-0.33, 0.33]) {
          const spot = at(part * 2 * half, walls / 2, 0.2);
          this.#solid.add(size(0.5, walls, 0.5), spot, DARK);
        }
        for (let k = 0; k < 3; k++) {
          const up = 4.5 + luck(i, j, 50 + k) * (walls - 6);
          if (up > walls - 1) continue;
          const spot = at((luck(i, j, 55 + k) - 0.5) * half, up, 0.5);
          this.#solid.add(size(1.8, 1.3, 1), spot, STEEL);
        }
      }
      const pipe = (0.8 + 0.1 * luck(i, way, j)) * half;
      this.#solid.add(size(0.3, walls, 0.3), at(pipe, walls / 2, 0.25), STEEL);
    }
  }

  /** Call this when they're all there. */
  addBridges() {
    for (const a of this.#all.values()) {
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        const b = this.#all.get(`${a.i + di} ${a.j + dj}`);
        if (!b) continue;
        // The first lot of a pair is next to the second, and then there's a street.
        const isOverStreet = (di ? a.i : a.j) % 2 !== 0;
        const most = isOverStreet ? BRIDGES_OVER_STREET : BRIDGES_IN_BLOCK;
        if (luck(a.i, a.j, 60 + di) < most) this.#join(a, b, di, dj);
      }
    }
  }

  #join(a: Building, b: Building, di: number, dj: number) {
    const isCapsule = (one: Building) =>
      !one.hasPlainWalls && one.height <= TALL;
    if (isCapsule(a) || isCapsule(b)) return;
    const facing = ({ front }: Building) => front[0] * di + front[1] * dj;
    if (a.hasScreen && facing(a) > 0) return;
    if (b.hasScreen && facing(b) < 0) return;
    const reach = (one: Building) => (di ? one.wide : one.long) / 2 - 0.4;
    const [ax, az] = [a.x + di * reach(a), a.z + dj * reach(a)];
    const [bx, bz] = [b.x - di * reach(b), b.z - dj * reach(b)];
    const length = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t <= 1; t += 0.1) {
      if (!isClear(ax + (bx - ax) * t, az + (bz - az) * t)) return;
    }
    const pick = (n: number) => luck(a.i, a.j, n + di);
    const most = Math.min(a.walls, b.walls) - BRIDGE.high / 2 - 2.2;
    const count = most > 45 ? 3 : most > 24 ? 2 : 1;
    for (let n = 0; n < count; n++) {
      const up = most - 4 * pick(62) - n * (9 + 6 * pick(64));
      if (up < BRIDGE_LOWEST) return;
      // Some go up to another floor.
      const climb = length > 12 && pick(66 + 2 * n) < 0.35
        ? Math.min(FLOOR, up - BRIDGE_LOWEST)
        : 0;
      const [low, high] = pick(70) < 0.5 ? [up - climb, up] : [up, up - climb];
      this.#bridge(
        [ax, STREET + low, az],
        [bx, STREET + high, bz],
        [WALKWAY, TOP.skylight, pick(72 + n), a.style[3] || 1],
      );
    }
  }

  #bridge(from: Place, to: Place, style: Style) {
    const [dx, dy, dz] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const flat = Math.hypot(dx, dz);
    const turn = { heading: Math.atan2(dx, dz), pitch: -Math.atan2(dy, flat) };
    const { wide, high } = BRIDGE;
    const at = (t: number, up = 0, right = 0): Place => [
      from[0] + dx * t - right * dz / flat,
      from[1] + dy * t + up,
      from[2] + dz * t + right * dx / flat,
    ];
    const length = Math.hypot(flat, dy);
    this.#boxes.add([wide, high, length], at(0.5), ROOF, style, turn);
    // Frames round it, and light below.
    const frames = Math.max(2, Math.round(length / 4.5));
    for (let n = 0; n <= frames; n++) {
      const t = 0.03 + 0.94 * n / frames;
      this.#solid.add([wide + 0.5, high + 0.5, 0.35], at(t), DARK, turn);
    }
    const color = ACCENTS[style[3] - 1];
    for (const side of [-1, 1]) {
      const [a, b] = [0, 1].map((t) => at(t, -high / 2 - 0.1, side * wide / 2));
      this.#glow.beam(a, b, 0.22, color);
      if (length < 12) continue;
      // Steel underneath, deepest in the middle.
      const low = at(0.5, -high / 2 - 2.2, side * wide * 0.3);
      for (const end of [0.02, 0.98]) {
        const spot = at(end, -high / 2, side * wide * 0.3);
        this.#solid.beam(spot, low, 0.3, STEEL);
      }
    }
  }

  build(time: { value: number }) {
    const look = material(time);
    return [
      this.#boxes.build(new THREE.BoxGeometry(1, 1, 1), look),
      this.#wedges.build(wedge(), look),
      this.#gables.build(gable(), look),
      this.#rounds.build(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
        material(time, true),
      ),
      this.#solid.build(seeThrough(new THREE.MeshLambertMaterial())),
      this.#glow.build(seeThrough(new THREE.MeshBasicMaterial())),
    ];
  }
}

/** Whether a bridge there is clear of the freeway, and of closed roads. */
function isClear(x: number, z: number) {
  if (Math.abs(FREEWAY.beside(x, z).aside) < BRIDGE_CLEAR) return false;
  return CLOSED_ROADS.every((road) => {
    const spot = road.beside(x, z);
    return !spot || Math.abs(spot.out) > BRIDGE_CLEAR ||
      spot.along > road.length + BRIDGE_CLEAR;
  });
}
