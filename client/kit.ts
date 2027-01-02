/**
 * For building scenery out of many simple parts that are drawn together. They
 * all share one picture, with patches for the surfaces of containers and such.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Position } from "./car_parts.ts";
import { onMirror } from "./mirror.ts";
import { lampLit } from "./night.ts";
import { wharf } from "./scene.ts";

const WIDTH = 1024;
const HEIGHT = 1024;
type Patch = [x: number, y: number, wide: number, high: number];
/** In pixels of the picture, from its top left. */
const PATCHES = {
  plain: [900, 400, 40, 40],
  ribs: [0, 0, 512, 256],
  doors: [512, 0, 256, 256],
  shutter: [768, 0, 256, 256],
  planks: [0, 256, 512, 256],
  name: [512, 256, 360, 90],
  boards: [0, 512, 512, 256],
  rubble: [512, 512, 512, 256],
  iron: [0, 768, 512, 256],
} satisfies Record<string, Patch>;
export type Surface = keyof typeof PATCHES;
/** Behind the ship's name, in the colour of its hull. */
export const HULL = 0x24425f;

function picture() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d")!;
  const fill = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  fill("#fff", 0, 0, WIDTH, HEIGHT);
  // Ribs, lit from one side.
  const ribs = 22;
  for (let i = 0; i < ribs; i++) {
    const w = 512 / ribs;
    const x = i * w;
    fill("#8d8d8d", x, 0, w * 0.18, 256);
    fill("#d9d9d9", x + w * 0.18, 0, w * 0.3, 256);
    fill("#fff", x + w * 0.48, 0, w * 0.2, 256);
    fill("#b4b4b4", x + w * 0.68, 0, w * 0.32, 256);
  }
  // Rust and dirt running down.
  for (let i = 0; i < 70; i++) {
    const x = (i * 73) % 512;
    const top = 14 + (i * 41) % 120;
    fill("rgba(70,45,30,0.13)", x, top, 2 + i % 4, 40 + (i * 29) % 90);
  }
  const frame = (x: number, w: number) => {
    fill("#c8c8c8", x, 0, w, 14);
    fill("#a5a5a5", x, 242, w, 14);
    fill("#bdbdbd", x, 0, 9, 256);
    fill("#bdbdbd", x + w - 9, 0, 9, 256);
  };
  frame(0, 512);
  fill("#e4e4e4", 512, 0, 256, 256);
  for (const door of [0, 1]) {
    const x = 524 + door * 119;
    fill("#cfcfcf", x, 16, 113, 224);
    for (const y of [70, 128, 186]) fill("#b2b2b2", x + 4, y, 105, 5);
    for (const bar of [26, 82]) {
      fill("#777", x + bar, 14, 6, 230);
      fill("#555", x + bar - 5, 140, 16, 12);
    }
  }
  frame(512, 256);
  fill("#555", 638, 14, 4, 228);
  for (let y = 0; y < 256; y += 16) {
    fill("#e9e9e9", 768, y, 256, 10);
    fill("#9b9b9b", 768, y + 10, 256, 6);
  }
  for (let i = 0; i < 16; i++) {
    const shade = 205 + (i * 37) % 46;
    fill(`rgb(${shade},${shade},${shade})`, i * 32, 256, 32, 256);
    fill("#6d6d6d", i * 32, 256, 2, 256);
  }
  // Weatherboards, each in the shadow of the one above.
  const boards = 16;
  for (let i = 0; i < boards; i++) {
    const y = 512 + i * 16;
    const shade = 222 + (i * 29) % 28;
    fill(`rgb(${shade},${shade},${shade})`, 0, y, 512, 16);
    fill("#6f6f6f", 0, y, 512, 3);
    fill("#fff", 0, y + 13, 512, 2);
    fill("#a0a0a0", (i * 197) % 500, y + 3, 2, 13);
  }
  // Stones of all sizes, with gaps in between.
  ctx.save();
  ctx.beginPath();
  ctx.rect(512, 512, 512, 256);
  ctx.clip();
  fill("#6c6762", 512, 512, 512, 256);
  for (let row = 0; row < 9; row++) {
    for (let i = -1; i < 14; i++) {
      const n = (row * 53 + i * 97 + 300) % 101;
      const shade = 185 + n * 7 % 70;
      const warm = n % 3 * 8;
      ctx.fillStyle = `rgb(${shade},${shade - warm},${shade - 2 * warm})`;
      ctx.beginPath();
      ctx.ellipse(
        512 + (i + 0.5 * (row % 2)) * 40 + n % 9,
        512 + row * 30 + 12 + n % 7,
        ...[
          18 + n % 6,
          13 + n % 4,
          (n % 11 - 5) * 0.06,
          0,
          Math.PI * 2,
        ] as const,
      );
      ctx.fill();
    }
  }
  ctx.restore();
  // Corrugated iron, in sheets.
  const waves = 32;
  for (let i = 0; i < waves; i++) {
    const x = i * 16;
    fill("#a2a2a2", x, 768, 4, 256);
    fill("#dcdcdc", x + 4, 768, 4, 256);
    fill("#fff", x + 8, 768, 4, 256);
    fill("#c6c6c6", x + 12, 768, 4, 256);
    if (i % 8 === 0) fill("#8a8a8a", x, 768, 2, 256);
  }
  ctx.font = "900 62px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const texture = new THREE.CanvasTexture(canvas);
  onMirror((mirrored) => {
    fill("#24425f", 504, 256, 376, 98);
    ctx.fillStyle = "#e8eef2";
    ctx.save();
    ctx.translate(692, 304);
    if (mirrored) ctx.scale(-1, 1);
    ctx.fillText("POLAR SLOP", 0, 0, 340);
    ctx.restore();
    texture.needsUpdate = true;
  });
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * How far from the camera the cars are. Scenery nearer than that would hide
 * them, so it's drawn with holes in it, until it's gone.
 */
export const clearUntil = { value: 0 };
const FADE = 5;
/** Lower than this, it can't be in the way. */
const LOW = 0.2;

export function seeThrough<T extends THREE.Material>(material: T) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clearUntil = clearUntil;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vNear;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 placed = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          placed = instanceMatrix * placed;
        #endif
        vNear = vec2(-mvPosition.z, (modelMatrix * placed).y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float clearUntil;\nvarying vec2 vNear;",
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        if (vNear.y > float(${LOW})) {
          vec2 dots = floor(mod(gl_FragCoord.xy, 4.0));
          float order = mod(dots.x * 5.0 + dots.y * 7.0 + dots.x * dots.y * 3.0,
            16.0) / 16.0;
          if ((clearUntil - vNear.x) / float(${FADE}) > order + 0.03) discard;
        }`,
      );
  };
  return material;
}

const solidMaterial = lampLit(seeThrough(
  new THREE.MeshStandardMaterial({
    map: picture(),
    vertexColors: true,
    roughness: 0.75,
    metalness: 0.05,
    side: THREE.DoubleSide,
  }),
));
const litMaterial = seeThrough(
  new THREE.MeshBasicMaterial({ vertexColors: true }),
);

const SNOW = 0xf3f8fb;

/** Squeeze coordinates from 0 to 1 into a patch. */
function moveTo(
  uv: THREE.BufferAttribute,
  first: number,
  count: number,
  surface: Surface,
) {
  const [x, y, w, h] = PATCHES[surface];
  for (let i = first; i < first + count; i++) {
    // Some shapes have coordinates far outside 0 to 1.
    if (surface === "plain") uv.setXY(i, 0.5, 0.5);
    uv.setXY(
      i,
      (x + 1 + uv.getX(i) * (w - 2)) / WIDTH,
      1 - (y + 1 + (1 - uv.getY(i)) * (h - 2)) / HEIGHT,
    );
  }
}

export class Kit {
  readonly #solid: THREE.BufferGeometry[] = [];
  readonly #lit: THREE.BufferGeometry[] = [];

  /** Any shape, in one colour. */
  add(
    geometry: THREE.BufferGeometry,
    color: number,
    at: Position = [0, 0, 0],
    { surface = "plain", isLit = false, isMapped = false }: {
      surface?: Surface;
      isLit?: boolean;
      /** Its faces are on their patches already. */
      isMapped?: boolean;
    } = {},
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const count = g.getAttribute("position").count;
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    if (!isMapped) moveTo(uv, 0, count, surface);
    const { r, g: green, b } = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, green, b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.translate(...at);
    (isLit ? this.#lit : this.#solid).push(g);
  }

  box(
    size: Position,
    color: number,
    at: Position,
    options: Parameters<Kit["add"]>[3] = {},
  ) {
    this.add(new THREE.BoxGeometry(...size), color, at, options);
  }

  /** A box with one surface on its sides, others on its ends, and snow on top. */
  clad(
    size: Position,
    color: number,
    at: Position,
    { ends = "ribs", isAlongX = false, snow = 0.14, tilt = 0 }: {
      ends?: Surface;
      isAlongX?: boolean;
      snow?: number;
      /** Lifts its front end, before it's turned along x. */
      tilt?: number;
    } = {},
  ) {
    const [wide, high, long] = size;
    const turn = (g: THREE.BufferGeometry) => {
      if (tilt) g.rotateX(-tilt);
      return isAlongX ? g.rotateY(Math.PI / 2) : g;
    };
    const g = new THREE.BoxGeometry(wide, high, long).toNonIndexed();
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    // Six corners per face: both sides, the top and bottom, and the ends.
    (["ribs", "ribs", "plain", "plain", ends, ends] as const)
      .forEach((surface, i) => moveTo(uv, i * 6, 6, surface));
    this.add(turn(g), color, at, { isMapped: true });
    if (snow === 0) return;
    this.add(
      turn(
        new THREE.BoxGeometry(wide - 0.12, snow, long - 0.16)
          .translate(0, high / 2 + snow / 2, 0),
      ),
      SNOW,
      at,
    );
  }

  /** A square beam between two places. */
  beam(from: Position, to: Position, thick: number, color: number) {
    const a = new THREE.Vector3(...from);
    const way = new THREE.Vector3(...to).sub(a);
    const g = new THREE.BoxGeometry(thick, way.length(), thick);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        way.clone().normalize(),
      ),
    );
    a.addScaledVector(way, 0.5);
    this.add(g, color, [a.x, a.y, a.z]);
  }

  /** Two beams with zigzags in between, one above the other. */
  truss(
    from: Position,
    to: Position,
    high: number,
    thick: number,
    color: number,
  ) {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const count = Math.max(2, Math.round(a.distanceTo(b) / high / 1.3));
    const at = (i: number, up: boolean): Position => {
      const p = a.clone().lerp(b, i / count);
      return [p.x, p.y + (up ? high : 0), p.z];
    };
    this.beam(from, to, thick, color);
    this.beam(at(0, true), at(count, true), thick, color);
    for (let i = 0; i < count; i++) {
      this.beam(at(i, i % 2 > 0), at(i + 1, i % 2 === 0), thick * 0.6, color);
    }
  }

  /** A flat outline from above, as [x, z], from one height to another. */
  slab(
    outline: [x: number, z: number][],
    bottom: number,
    top: number,
    color: number,
    at: Position = [0, 0, 0],
    /** Left open. */
    hole?: [x: number, z: number][],
  ) {
    const flat = (points: [x: number, z: number][]) =>
      points.map(([x, z]) => new THREE.Vector2(x, -z));
    const shape = new THREE.Shape(flat(outline));
    if (hole) shape.holes.push(new THREE.Path(flat(hole)));
    const g = new THREE.ExtrudeGeometry(
      shape,
      { depth: top - bottom, bevelEnabled: false },
    ).rotateX(-Math.PI / 2).translate(0, bottom, 0);
    this.add(g, color, at);
  }

  /** Everything so far, as few objects. They're put into the scene. */
  build() {
    const group = new THREE.Group();
    const add = (
      parts: THREE.BufferGeometry[],
      material: THREE.Material,
      shadow: boolean,
    ) => {
      if (parts.length === 0) return;
      const m = new THREE.Mesh(mergeGeometries(parts), material);
      m.castShadow = m.receiveShadow = shadow;
      group.add(m);
    };
    add(this.#solid, solidMaterial, true);
    add(this.#lit, litMaterial, false);
    wharf.add(group);
    return group;
  }
}
