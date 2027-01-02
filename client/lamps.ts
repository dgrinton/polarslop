/**
 * Lamps for night mode: posts and floodlights that are only there at night, and
 * the light around these and others. What they light up is in night.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { edgesAt, LODGE, PASS, TOWN } from "../shared/mountain.ts";
import { rightOf } from "../shared/guide.ts";
import { HALF_WIDTH, OVAL, ovalPlace } from "../shared/speedway.ts";
import {
  ARCH_HEIGHT,
  ARCHES,
  POST_WIDTH,
  SEA_LEVEL,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  type TrackName,
  TURN_RADIUS,
} from "../shared/track.ts";
import { JETTIES, JETTY_WIDTH, QUAY } from "../shared/wharf.ts";
import { Boxes, type Place } from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import { MOST_LAMPS, setPools } from "./night.ts";
import { camera, NOT_REFLECTED, scene } from "./scene.ts";
import { FLOODLIGHTS, ROOF_LAMPS } from "./stadium.ts";

/** The colour and brightness of the light that falls on things. */
const SODIUM = { color: 0xffb765, strength: 0.5 };
const WARM = { color: 0xffc88a, strength: 0.5 };
const FLOOD = { color: 0xe6eeff, strength: 0.6 };
/** On the ice out at sea, from far apart. */
const ICY_FLOOD = { color: 0xd8e8ff, strength: 0.2 };

/** From one lamp post in the town to the next, and how high they are. */
const TOWN_GAP = 17;
const TOWN_HIGH = 4.6;
/** How many floodlights there are round the frozen speedway. */
const MASTS = 20;
const MAST_HIGH = 15;
const MAST_OUT = 5;

const STEEL = 0x3a444c;
const RED = 0xff5040;

/** One after dark. Its bulb is somewhere, and what it lights up is below that. */
class Site {
  readonly #solid = new Boxes();
  readonly #lit = new Boxes();
  readonly #places: number[] = [];
  readonly #sizes: number[] = [];
  readonly #colors: number[] = [];
  readonly pools: THREE.Vector4[] = [];
  readonly light: THREE.Color;
  readonly #color: number;

  constructor({ color, strength }: { color: number; strength: number }) {
    this.#color = color;
    this.light = new THREE.Color(color).multiplyScalar(strength);
  }

  /** The glow around a lamp, this far across. */
  glow(at: Place, size: number, color = this.#color) {
    this.#places.push(...at);
    this.#sizes.push(size);
    this.#colors.push(...new THREE.Color(color).toArray());
  }

  pool([x, y, z]: Place, reach: number) {
    this.pools.push(new THREE.Vector4(x, y, z, reach));
  }

  post(size: Place, at: Place, heading = 0) {
    this.#solid.add(size, at, STEEL, { heading });
  }

  head(size: Place, at: Place, heading = 0) {
    const pale = new THREE.Color(this.#color).lerp(
      new THREE.Color(1, 1, 1),
      0.5,
    );
    this.#lit.add(size, at, pale.getHex(), { heading });
  }

  build() {
    const glows = new THREE.Points(
      new THREE.BufferGeometry()
        .setAttribute(
          "position",
          new THREE.Float32BufferAttribute(this.#places, 3),
        )
        .setAttribute("size", new THREE.Float32BufferAttribute(this.#sizes, 1))
        .setAttribute(
          "tint",
          new THREE.Float32BufferAttribute(this.#colors, 3),
        ),
      glowMaterial,
    );
    glows.layers.set(NOT_REFLECTED);
    glows.renderOrder = 2;
    glows.onBeforeRender = (renderer) => {
      const { zoom, clear } = glowMaterial.uniforms;
      zoom.value = renderer.getDrawingBufferSize(screen).y / 2 /
        Math.tan(camera.fov * Math.PI / 360);
      const { near, far } = scene.fog as THREE.Fog;
      clear.value.set(near, far);
    };
    const all = new THREE.Group().add(
      this.#solid.build(seeThrough(new THREE.MeshLambertMaterial())),
      this.#lit.build(seeThrough(new THREE.MeshBasicMaterial())),
      glows,
    );
    scene.add(all);
    return all;
  }
}

const screen = new THREE.Vector2();
const glowMaterial = new THREE.ShaderMaterial({
  ...{ transparent: true, depthWrite: false },
  blending: THREE.AdditiveBlending,
  uniforms: { zoom: { value: 1 }, clear: { value: new THREE.Vector2() } },
  vertexShader: `
    attribute float size;
    attribute vec3 tint;
    uniform float zoom;
    uniform vec2 clear;
    varying vec3 vTint;
    void main() {
      vec4 seen = modelViewMatrix * vec4(position, 1.0);
      float depth = -seen.z;
      vTint = tint * (1.0 - smoothstep(clear.x, clear.y, depth));
      gl_PointSize = zoom * size / max(depth, 1.0);
      // Nearer than the lamp, or that would cut into it.
      seen.xyz *= 1.0 - min(0.5, 0.8 / length(seen.xyz));
      gl_Position = projectionMatrix * seen;
    }`,
  fragmentShader: `
    varying vec3 vTint;
    void main() {
      float inside = max(0.0, 1.0 - 2.0 * length(gl_PointCoord - 0.5));
      // Bright right round the lamp, and then a faint haze.
      float bright = 0.22 * inside * inside + 0.75 * pow(inside, 9.0);
      gl_FragColor = vec4(vTint * bright, 1.0);
      #include <colorspace_fragment>
    }`,
});

/** Street lights on the jetties and the quay are there by day too. */
function lightWharf() {
  const site = new Site(SODIUM);
  const edge = TURN_RADIUS + TRACK_HALF_WIDTH;
  for (const { side, z } of JETTIES) {
    for (const end of [-1, 1]) {
      const at = z + end * (JETTY_WIDTH / 2 - 0.3);
      site.glow([side * (edge - 0.2), 5.15, at], 4.5);
    }
    site.pool([side * (edge - 2.5), 0, z], 17);
  }
  for (let z = -STRAIGHT_HALF; z <= STRAIGHT_HALF; z += 25) {
    site.glow([QUAY.x2 + 0.2, 5.15, z], 4);
    site.pool([QUAY.x2 - 1, 1, z], 12);
  }
  // Under the cranes over the road, and red lights on top of them.
  for (const { x, z } of ARCHES) {
    for (const aside of [-3.2, 3.2]) {
      const at: Place = [x + aside, ARCH_HEIGHT - 0.1, z];
      site.head([1.3, 0.2, 0.6], at);
      site.glow([at[0], at[1] - 0.1, z], 5);
    }
    site.pool([x, 0, z], 21);
    const top = ARCH_HEIGHT + POST_WIDTH + 7.3;
    site.glow([x + Math.sign(x) * 3, top, z], 3, RED);
  }
  // In the sea between the straights, where the road turns round.
  for (const end of [-1, 1]) {
    const z = end * (STRAIGHT_HALF - 5);
    const high = 11;
    site.post([0.4, high - SEA_LEVEL, 0.4], [0, (high + SEA_LEVEL) / 2, z]);
    site.head([3, 0.9, 0.3], [0, high, z + end * 0.2]);
    site.glow([0, high, z + end * 0.4], 8);
    site.pool([0, 0, z + end * 14], 29);
  }
  return site;
}

/** Posts on both sides of the road through the town, and round the lodge. */
function lightMountain() {
  const site = new Site(WARM);
  const lodge = LODGE[(LODGE.length - 1) / 2].progress;
  const last = TOWN[TOWN.length - 1];
  const from = TOWN[0].at - TOWN[0].length / 2 - 6;
  const until = last.at + last.length / 2 + 6;
  const count = Math.round((until - from) / TOWN_GAP);
  for (let i = 0; i <= count; i++) {
    const progress = from + (until - from) * i / count;
    const { x, y, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    const { left, right: drop } = edgesAt(progress);
    // The lodge has its front on the right.
    const isLeft = i % 2 > 0 || Math.abs(progress - lodge) < 32;
    const side = isLeft ? -left.to - 0.25 : drop.to + 0.35;
    const inwards = isLeft ? 1 : -1;
    const at = (aside: number, up: number): Place => [
      x + right.x * aside,
      y + up,
      z + right.z * aside,
    ];
    site.post(
      [0.16, TOWN_HIGH + 2, 0.16],
      at(side, TOWN_HIGH / 2 - 1),
      heading,
    );
    site.post([1, 0.12, 0.12], at(side + inwards * 0.45, TOWN_HIGH), heading);
    const lamp = at(side + inwards * 0.85, TOWN_HIGH - 0.25);
    site.head([0.4, 0.45, 0.4], lamp, heading);
    site.glow(lamp, 5);
    site.pool(at(side + inwards * 3, 0.5), 16);
  }
  return site;
}

/** The floodlights behind the stands, and lamps along the edge of the roofs. */
function lightSpeedway() {
  const site = new Site(FLOOD);
  for (const { lamp, progress } of FLOODLIGHTS) {
    site.glow(lamp, 30);
    const { x, y, z } = ovalPlace({ progress, aside: 1 });
    site.pool([x, y, z], 30);
  }
  for (const { lamp, heading, progress, isBright } of ROOF_LAMPS) {
    site.head([0.5, 0.25, 2.6], lamp, heading);
    site.glow(lamp, 9);
    if (!isBright) continue;
    const { x, y, z } = ovalPlace({ progress, aside: 1 });
    site.pool([x, y, z], 30);
  }
  return site;
}

/** With ice there are no stands, so there are masts in the sea. */
function lightIce() {
  const site = new Site(ICY_FLOOD);
  for (let i = 0; i < MASTS; i++) {
    const progress = (i + 0.5) * OVAL.length / MASTS;
    const { heading } = OVAL.at(progress);
    const aside = HALF_WIDTH + MAST_OUT;
    const { x, y, z } = ovalPlace({ progress, aside });
    const top = y + MAST_HIGH;
    site.post([0.5, top - SEA_LEVEL, 0.5], [x, (top + SEA_LEVEL) / 2, z]);
    const right = rightOf(heading);
    const lamp: Place = [x - right.x * 0.4, top, z - right.z * 0.4];
    site.head([0.3, 1.6, 4], lamp, heading);
    site.glow(lamp, 20);
    const below = ovalPlace({ progress, aside: 2 });
    site.pool([below.x, below.y, below.z], 27);
  }
  return site;
}

const LIGHT = {
  wharf: lightWharf,
  mountain: lightMountain,
  speedway: lightSpeedway,
  ice: lightIce,
};
type Where = keyof typeof LIGHT;
const sites = new Map<Where, { site: Site; all: THREE.Object3D }>();
let current: Site | null = null;

/** Show those of one track, at night. For every frame. */
export function showLamps(track: TrackName, icy: boolean, isDark: boolean) {
  const where = !isDark || track === "freeway"
    ? null
    : track === "speedway" && icy
    ? "ice"
    : track;
  if (where && !sites.has(where)) {
    const site = LIGHT[where]();
    sites.set(where, { site, all: site.build() });
  }
  for (const [name, { all }] of sites) all.visible = name === where;
  const next = where && sites.get(where)!.site;
  if (current && !next) setPools([], current.light);
  current = next;
}

/** Call once the camera is in place. */
export function updateLamps() {
  if (!current) return;
  const { x, y, z } = camera.position;
  const away = (p: THREE.Vector4) => Math.hypot(p.x - x, p.y - y, p.z - z);
  const { pools, light } = current;
  const nearest = pools.length <= MOST_LAMPS
    ? pools
    : pools.toSorted((a, b) => away(a) - away(b));
  setPools(nearest, light);
}
