/**
 * Cones, barriers, drums and signs at the roadworks of the freeway, and the
 * cones at those on the mountain. Cars and explosions send them flying, and
 * they're put back for the next round. Like debris, they're only for show: they
 * don't slow cars down, and everyone sees them end up somewhere else.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAR_LENGTH, CAR_WIDTH } from "../shared/body.ts";
import {
  BYPASS,
  deckAt,
  FREEWAY,
  GAPS,
  HALF_ROAD,
  halfRoadAt,
  HOLES,
  SIDE_ROADS,
  WORKS,
} from "../shared/freeway.ts";
import { rightOf } from "../shared/guide.ts";
import { edgesAt, PASS, ROADWORKS } from "../shared/mountain.ts";
import { trackInUse, type TrackName } from "../shared/track.ts";
import type { Effect } from "../shared/world.ts";
import { luck, pictures, SIGN_FONT } from "./boxes.ts";
import { anyWay, move, type Piece, pushToEdge } from "./debris.ts";
import { isMirrored } from "./mirror.ts";
import type { Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";

/** Cars only nudge them when they're slower than this, in m/s. */
const KNOCK_SPEED = 5;
/** What's hit goes this much faster than the car, give or take. */
const THROWN = 0.95;
const THROWN_SPREAD = 0.35;
/** Upwards, and to the side it's hit on, for each m/s of the car. */
const UP = 0.16;
const MOST_UP = 7;
const SIDEWAYS = 0.22;
/** In radians per second. */
const SPIN = 11;
/** Not hit by the same car again right away, in seconds. */
const PAUSE = 0.25;
/** Explosions reach this far, and throw them this fast from close up. */
const BLAST_REACH = 9;
const BLAST_SPEED = 17;
/** Slower than this for this long, and they stay where they are. */
const REST_SPEED = 0.15;
const REST_SECONDS = 1;
/** Lamps are on for this part of every so many seconds. */
const BLINK_SECONDS = 1.1;
const BLINK_ON = 0.45;

/** How much of their colour shows even without any light. */
const GLOW = 0.45;

const ORANGE = 0xff6a1a;
const WHITE = 0xf4f5f2;
const BLACK = 0x22252a;
const STEEL = 0x9aa2aa;

/** A part of one: its shape, its colour, and where its middle is. */
type Part = [THREE.BufferGeometry, number, [number, number, number]];
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

/** Drawn from the middle of each, and facing those who drive towards it. */
function merged(parts: Part[]) {
  return mergeGeometries(parts.map(([shape, color, place]) => {
    const g = shape.toNonIndexed().translate(...place);
    const { r, g: green, b } = new THREE.Color(color);
    const count = g.getAttribute("position").count;
    const colors = Array.from({ length: count }, () => [r, green, b]).flat();
    return g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }));
}

const ring = (from: number, to: number, high: number) =>
  new THREE.CylinderGeometry(to, from, high, 12);

const coneShape = () =>
  merged([
    [box(0.46, 0.05, 0.46), ORANGE, [0, -0.36, 0]],
    [ring(0.18, 0.13, 0.26), ORANGE, [0, -0.21, 0]],
    [ring(0.13, 0.095, 0.17), WHITE, [0, 0.005, 0]],
    [ring(0.095, 0.065, 0.14), ORANGE, [0, 0.16, 0]],
    [ring(0.065, 0.045, 0.1), WHITE, [0, 0.28, 0]],
    [ring(0.045, 0.025, 0.06), ORANGE, [0, 0.36, 0]],
  ]);

const drumShape = () =>
  merged([
    [ring(0.33, 0.33, 0.08), BLACK, [0, -0.46, 0]],
    ...[ORANGE, WHITE, ORANGE, WHITE, ORANGE].map((color, i): Part => [
      ring(0.29 - 0.012 * i, 0.278 - 0.012 * i, 0.17),
      color,
      [0, -0.34 + 0.17 * i, 0],
    ]),
  ]);

/** Two boards in stripes, on a pair of legs. */
const barrierShape = () =>
  merged([
    ...[-0.75, 0.75].flatMap((x): Part[] => [
      [box(0.07, 1, 0.07), STEEL, [x, 0, 0]],
      [box(0.09, 0.07, 0.7), STEEL, [x, -0.47, 0]],
    ]),
    ...[0.3, -0.08].flatMap((y) =>
      Array.from({ length: 6 }, (_, i): Part => [
        box(0.3, 0.24, 0.06),
        i % 2 ? WHITE : ORANGE,
        [-0.75 + 0.3 * i, y, -0.05],
      ])
    ),
  ]);
const barrierLamps = () =>
  merged([-0.75, 0.75].map((x) => [
    new THREE.SphereGeometry(0.1, 8, 6),
    0xffa51f,
    [x, 0.56, 0],
  ]));

const signShape = () =>
  merged([
    [box(1.14, 1.14, 0.05), STEEL, [0, 0.3, 0.03]],
    [box(0.07, 1.7, 0.07), STEEL, [0, -0.05, 0.08]],
    [box(0.9, 0.07, 0.07), BLACK, [0, -0.86, 0.08]],
    [box(0.07, 0.07, 0.8), BLACK, [0, -0.86, 0.08]],
  ]);

/** What's on the signs: for roadworks, which way to go, and for the gaps. */
const FACES = { works: 0, left: 1, right: 2, danger: 3, closed: 4 };
function signPictures() {
  const arrow = (way: 1 | -1) => (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = "#1553b5";
    ctx.fillRect(-128, -128, 256, 256);
    ctx.fillStyle = "#ffffff";
    // Those don't read the same either way: they have to point to the road.
    ctx.scale(isMirrored() ? -way : way, 1);
    ctx.beginPath();
    for (
      const [x, y] of [[-95, -26], [5, -26], [5, -78], [98, 0], [5, 78], [
        5,
        26,
      ], [-95, 26]]
    ) ctx.lineTo(x, y);
    ctx.fill();
  };
  const words =
    (big: string, small: string, back: string, front: string) =>
    (ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = back;
      ctx.fillRect(-128, -128, 256, 256);
      ctx.strokeStyle = ctx.fillStyle = front;
      ctx.lineWidth = 9;
      ctx.strokeRect(-116, -116, 232, 232);
      ctx.font = `900 98px ${SIGN_FONT}`;
      [big.slice(0, 2), big.slice(2)].forEach((line, i) =>
        ctx.fillText(line, 0, -58 + 84 * i, 210)
      );
      ctx.font = "900 34px sans-serif";
      ctx.fillText(small, 0, 92, 205);
    };
  return pictures(256, 256, [
    words("工事中", "ROADWORKS", "#f7bd1e", "#1c1c1c"),
    arrow(-1),
    arrow(1),
    words("道路なし", "NO ROAD", "#c81e1e", "#ffffff"),
    words("通行止", "CLOSED", "#f4f5f2", "#c81e1e"),
  ]);
}

type Kind = "cone" | "drum" | "barrier" | "sign";
/** Half the size of each, for lying on the ground. */
const HALVES: Record<Kind, [number, number, number]> = {
  cone: [0.2, 0.385, 0.2],
  drum: [0.29, 0.5, 0.29],
  barrier: [0.9, 0.5, 0.1],
  sign: [0.57, 0.9, 0.09],
};
/** How far from its middle a car hits it. */
const WIDTHS: Record<Kind, number> = {
  cone: 0.2,
  drum: 0.3,
  barrier: 0.6,
  sign: 0.4,
};

interface Spot {
  kind: Kind;
  progress: number;
  aside: number;
  /** To the left of how the road goes, in radians. */
  turn?: number;
  face?: keyof typeof FACES;
}

/** Along the open edge of the one lane there is on the mountain. */
const PASS_CONE_GAP = 5.5;
const PASS_CONE_IN = 0.5;
function findPassSpots(): Spot[] {
  const { at, length, ramp } = ROADWORKS;
  const half = length / 2 + ramp * 0.8;
  const count = Math.round(2 * half / PASS_CONE_GAP);
  return Array.from({ length: count + 1 }, (_, i) => {
    const progress = at - half + 2 * half * i / count;
    const aside = edgesAt(progress).right.to - PASS_CONE_IN;
    return { kind: "cone", progress, aside, turn: luck(i, 5) - 0.5 };
  });
}

/** Where all of them stand on the freeway, at the start of every round. */
function findFreewaySpots() {
  const spots: Spot[] = [];
  const shake = (width: number) => (luck(spots.length, 5) - 0.5) * width;
  const add = (spot: Spot) =>
    spots.push({
      ...spot,
      aside: spot.aside + shake(0.15),
      turn: (spot.turn ?? 0) + shake(0.35),
    });
  /** In a line, from one place to another. */
  const line = (
    kind: Kind,
    [p, a]: [number, number],
    [q, b]: [number, number],
    gap: number,
  ) => {
    const count = Math.max(1, Math.round(Math.hypot(q - p, b - a) / gap));
    const turn = -Math.atan2(b - a, q - p) + Math.PI / 2;
    for (let i = 0; i <= count; i++) {
      add({
        ...{ kind, turn: kind === "barrier" ? turn : 0 },
        progress: p + (q - p) * i / count,
        aside: a + (b - a) * i / count,
      });
    }
  };
  /** Along open edges, this far in from them. */
  const IN = 0.5;
  for (const w of WORKS) {
    const half = w.length / 2 + w.ramp;
    for (let on = -half; on <= half; on += 4) {
      const progress = w.at + on;
      const { left, right } = deckAt(progress);
      const isIn = (aside: number) =>
        HOLES.every((h) =>
          Math.abs(progress - h.at - h.length / 2) > h.length / 2 + 0.5 ||
          aside < h.from - 0.3 || aside > h.to + 0.3
        );
      const kind = Math.round((on + half) / 4) % 5 === 4 ? "drum" : "cone";
      // Some have gone missing.
      if (w.open !== "right" && isIn(IN - left.to) && luck(progress) > 0.15) {
        add({ kind, progress, aside: IN - left.to });
      }
      if (w.open !== "left" && isIn(right.to - IN) && luck(progress) > 0.15) {
        add({ kind, progress, aside: right.to - IN });
      }
    }
    add({
      ...{ kind: "sign", face: "works", progress: w.at - half - 12 },
      aside: w.open === "left" ? 0.9 - HALF_ROAD : HALF_ROAD - 0.9,
    });
    // Away from whatever is missing.
    const [left, right] = [w.left ?? 0, w.right ?? 0];
    if (left < 0 && right >= 0) {
      const aside = 1 - HALF_ROAD;
      add({ kind: "sign", face: "right", progress: w.at - half + 1, aside });
    }
    if (right < 0 && left >= 0) {
      const aside = HALF_ROAD - 1;
      add({ kind: "sign", face: "left", progress: w.at - half + 1, aside });
    }
  }
  for (const { at, length, from, to } of HOLES) {
    const isLeft = from < -HALF_ROAD;
    const side = isLeft ? to + IN : from - IN;
    const far = isLeft ? 0.6 - HALF_ROAD : to;
    // Across the road towards the side of it, and then along that.
    line(
      "cone",
      [at - 20, isLeft ? far : HALF_ROAD - 0.6],
      [at - 2, side],
      2.6,
    );
    line("cone", [at + 1, side], [at + length, side], 3);
    line("barrier", [at - 1, far], [at - 1, isLeft ? to : from], 2);
    if (!isLeft) line("drum", [at, to + 0.3], [at + length, to + 0.3], 6);
    add({
      ...{ kind: "sign", face: isLeft ? "right" : "left" },
      ...{ progress: at - 2.5, aside: (Math.max(from, -HALF_ROAD) + to) / 2 },
    });
  }
  for (const { at, run } of GAPS) {
    // Right across the road: someone has to go first.
    const aside = HALF_ROAD - 1.3;
    line("barrier", [at - run - 2, -aside], [at - run - 2, aside], 2.2);
    for (const way of [-1, 1]) {
      const progress = at - run - 14;
      add({ kind: "sign", face: "danger", progress, aside: way * 5.9 });
      line("cone", [at - run + 4, way * 6.3], [at - 2, way * 6.3], 4);
    }
  }
  for (const { at, way, side, mouth } of SIDE_ROADS) {
    // In front of the barriers, and a few behind them.
    const out = side === "right" ? 1 : -1;
    const edge = out * (HALF_ROAD - IN);
    const end = at + way * mouth;
    line("cone", [at, edge], [end, edge], 4.5);
    line("drum", [end - way * 9, out * 8.6], [end - way * 3, out * 8.6], 3);
    const first = Math.min(at, end) - 3;
    const aside = out * (HALF_ROAD - 0.9);
    add({ kind: "sign", face: "closed", progress: first, aside });
  }
  for (const { from, to } of BYPASS.mouths) {
    for (let p = from; p < to; p += 3) {
      add({ kind: "cone", progress: p, aside: IN - halfRoadAt(p) });
    }
  }
  // Everyone has to take the off-ramp.
  const [{ from, to }] = BYPASS.mouths;
  for (const part of [0.2, 0.5, 0.8]) {
    const progress = from + (to - from) * part;
    const aside = 1.3 - halfRoadAt(progress);
    add({ kind: "sign", face: "right", progress, aside });
  }
  return spots;
}

/** The tracks that have any: the road they're along, and where they stand. */
const SITES = {
  freeway: { road: FREEWAY, findSpots: findFreewaySpots },
  mountain: { road: PASS, findSpots: findPassSpots },
};
type Site = keyof typeof SITES;
const isSite = (track: TrackName): track is Site => track in SITES;

interface Prop extends Piece {
  kind: Kind;
  /** Where it is among those of its kind. */
  index: number;
  start: { position: THREE.Vector3; turn: THREE.Quaternion };
  /** Whether it has been hit, and hasn't come to rest again. */
  isLoose: boolean;
  /** For how long it has hardly moved. */
  still: number;
  /** When it can be hit again, going by its age. */
  nextHit: number;
}

const ONE = new THREE.Vector3(1, 1, 1);
const matrix = new THREE.Matrix4();
const lampMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

function build(site: Site) {
  const { road, findSpots } = SITES[site];
  const all = new THREE.Group();
  const spots = findSpots();
  const solid = new THREE.MeshLambertMaterial({
    ...{ vertexColors: true, side: THREE.DoubleSide },
  });
  // They reflect headlights, so they show up well in the dark.
  solid.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += ${GLOW} * diffuseColor.rgb;`,
    );
  };
  const shapes = {
    cone: coneShape(),
    drum: drumShape(),
    barrier: barrierShape(),
    sign: signShape(),
  };
  const meshes = {} as Record<Kind, THREE.InstancedMesh>;
  const ofKind = (kind: Kind) => spots.filter((s) => s.kind === kind);
  /** Parts that look different, but always go along with the others. */
  const along = (
    kind: Kind,
    shape: THREE.BufferGeometry,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.InstancedMesh(shape, material, ofKind(kind).length);
    mesh.instanceMatrix = meshes[kind].instanceMatrix;
    mesh.frustumCulled = false;
    all.add(mesh);
  };
  for (const kind of Object.keys(shapes) as Kind[]) {
    const mesh = meshes[kind] = new THREE.InstancedMesh(
      shapes[kind],
      solid,
      ofKind(kind).length,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    // They end up anywhere.
    mesh.frustumCulled = false;
    all.add(mesh);
  }
  along("barrier", barrierLamps(), lampMaterial);

  const { texture, part } = signPictures();
  const face = new THREE.PlaneGeometry(1.1, 1.1).rotateY(Math.PI)
    .translate(0, 0.3, -0.005);
  const parts = ofKind("sign").map((s) => part(FACES[s.face ?? "works"])[0]);
  face.setAttribute(
    "part",
    new THREE.InstancedBufferAttribute(new Float32Array(parts), 1),
  );
  const faceMaterial = new THREE.MeshBasicMaterial({
    map: texture,
    color: 0xdddddd,
  });
  faceMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float part;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        vMapUv = vec2(part + uv.x / ${Object.keys(FACES).length}.0, uv.y);`,
      );
  };
  along("sign", face, faceMaterial);

  const counts = { cone: 0, drum: 0, barrier: 0, sign: 0 };
  const props = spots.map(({ kind, progress, aside, turn = 0 }): Prop => {
    const half = new THREE.Vector3(...HALVES[kind]);
    const { x, y, z, heading, slope } = road.at(progress);
    const right = rightOf(heading);
    const position = new THREE.Vector3(
      x + right.x * aside,
      y + half.y,
      z + right.z * aside,
    );
    const facing = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-Math.atan(slope), heading + turn, 0, "YXZ"),
    );
    return {
      ...{ kind, half, index: counts[kind]++ },
      start: { position, turn: facing },
      position: position.clone(),
      turn: facing.clone(),
      velocity: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      ...{ size: 1, age: 0, still: 0, nextHit: 0, isLoose: false },
    };
  });
  const draw = (p: Prop) => {
    const mesh = meshes[p.kind];
    mesh.setMatrixAt(p.index, matrix.compose(p.position, p.turn, ONE));
    mesh.instanceMatrix.needsUpdate = true;
  };
  props.forEach(draw);
  return { all, props, draw };
}

const built: Partial<Record<Site, ReturnType<typeof build>>> = {};
let wasLocked = false;

function putBack({ props, draw }: ReturnType<typeof build>) {
  for (const p of props) {
    p.position.copy(p.start.position);
    p.turn.copy(p.start.turn);
    p.velocity.set(0, 0, 0);
    p.spin.set(0, 0, 0);
    p.isLoose = false;
    p.age = p.still = p.nextHit = 0;
    draw(p);
  }
}

function loosen(p: Prop) {
  p.isLoose = true;
  p.still = 0;
  p.nextHit = p.age + PAUSE;
}

/** Everything that the cars drive into. */
function hitByCars(props: Prop[], game: Prediction) {
  for (const { car } of game.racers) {
    const speed = Math.hypot(car.vx, car.vz);
    if (speed < 0.5) continue;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const reach = car.size * CAR_LENGTH;
    for (const p of props) {
      const dx = p.position.x - car.x, dz = p.position.z - car.z;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      if (p.age < p.nextHit) continue;
      const up = p.position.y - car.y;
      if (up < -0.5 || up > 1.4 * car.size) continue;
      const along = dx * sin + dz * cos;
      const across = dx * cos - dz * sin;
      const wide = WIDTHS[p.kind];
      const over = CAR_WIDTH / 2 * car.size + wide - Math.abs(across);
      const inside = CAR_LENGTH / 2 * car.size + wide - Math.abs(along);
      if (over <= 0 || inside <= 0) continue;
      loosen(p);
      if (speed < KNOCK_SPEED) {
        // Only shoved along, and out of the way.
        p.velocity.set(car.vx, 0, car.vz).multiplyScalar(1.3);
        p.nextHit = p.age;
        continue;
      }
      const right = rightOf(car.heading);
      const out = -Math.sign(across) * speed * SIDEWAYS *
        (0.3 + Math.random());
      p.velocity.set(car.vx, 0, car.vz)
        .multiplyScalar(THROWN + Math.random() * THROWN_SPREAD);
      p.velocity.x += right.x * out;
      p.velocity.z += right.z * out;
      p.velocity.y = 1 +
        Math.min(MOST_UP, speed * UP * (0.5 + Math.random()));
      p.spin = anyWay(SPIN);
      pushToEdge(p, speed);
    }
  }
}

function hitByBlast(props: Prop[], { x, y, z }: Effect) {
  const from = new THREE.Vector3(x, y, z);
  for (const p of props) {
    const away = p.position.clone().sub(from);
    const far = away.length();
    if (far > BLAST_REACH) continue;
    loosen(p);
    const speed = BLAST_SPEED * (1 - 0.7 * far / BLAST_REACH);
    p.velocity.addScaledVector(away.normalize(), speed);
    p.velocity.y += speed * (0.3 + 0.4 * Math.random());
    p.spin = anyWay(SPIN);
  }
}

/** For every frame. They stay as they are when there's no time in between. */
export function updateCones(
  game: Prediction | null,
  effects: Effect[],
  dt: number,
) {
  const track = trackInUse();
  if (isSite(track) && !built[track]) {
    scene.add((built[track] = build(track)).all);
  }
  for (const site of Object.keys(built) as Site[]) {
    built[site]!.all.visible = site === track;
  }
  const shown = isSite(track) && built[track];
  if (!shown) return;
  const { props, draw } = shown;
  lampMaterial.color.setScalar(
    performance.now() / 1000 % BLINK_SECONDS < BLINK_SECONDS * BLINK_ON
      ? 1
      : 0.25,
  );
  const isLocked = !game || game.world.locked > 0;
  if (isLocked && !wasLocked) putBack(shown);
  wasLocked = isLocked;
  if (!game || dt === 0) return;
  for (const e of effects) {
    if (e.kind === "boom" || e.kind === "stomp") hitByBlast(props, e);
  }
  hitByCars(props, game);
  for (const p of props) {
    // So that it can be hit again, also when it's still standing.
    if (!p.isLoose) continue;
    move(p, game.world.walls, dt);
    p.still = p.velocity.length() < REST_SPEED ? p.still + dt : 0;
    if (p.still > REST_SECONDS) p.isLoose = false;
    draw(p);
  }
}
