/**
 * Trails that wheels leave on the road: faint ones, darker where they spin, and
 * dark for a while after driving through oil. Only for show.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { axesOf, CENTRE_HEIGHT, dot, type Vec } from "../shared/body.ts";
import { MATERIALS } from "../shared/materials.ts";
import { type Car, isAirborne, isFlipped } from "../shared/sim.ts";
import { heightNear, isOverRoad, surfaceAt } from "../shared/track.ts";
import { isAlive } from "../shared/world.ts";
import { onLeave } from "./leftovers.ts";
import { shade } from "./night.ts";
import type { Prediction } from "./prediction.ts";
import { NOT_REFLECTED, scene } from "./scene.ts";
import { spinOf } from "./spin.ts";

/** From the middle of the car to its front and back wheels. */
const AXLE = 1.1;
/** The bottoms of the wheels, from the centre of the car. */
const WHEELS: Vec[] = [-AXLE, AXLE].flatMap((z) =>
  [-0.85, 0.85].map((x): Vec => [x, -CENTRE_HEIGHT, z])
);
const HALF_WIDTH = 0.15;
/** Above the paint on the road, but below oil slicks. */
const HEIGHT = 0.025;

/** On loose ground, and on firm ground. */
const GROOVE = new THREE.Color(0x55788c);
const RUBBER = new THREE.Color(0x0c0d10);
const OIL = new THREE.Color(0x14101c);
const PLAIN_STRENGTH = 0.15;
const SPIN_STRENGTH = 0.6;
const OIL_STRENGTH = 0.42;
/** A few rounds. They fade all the while. */
const SECONDS = 120;
/** How long the wheels take to come clean, more or less. */
const CLEAN_SECONDS = 1.5;

/** Wheels have to move this far before their trail is drawn on. */
const STEP = 0.5;
/** Pieces of trail grow up to this long, if they're straight and all alike. */
const PIECE_LENGTH = 8;
const STRAIGHT = 0.03; // radians
const ALIKE = 0.04; // in oiliness
const ALIKE_SPIN = 0.15;
const ALIKE_SHARE = 0.2;
/** Trails with less of their strength than this aren't worth drawing. */
const MIN_SHARE = 0.05;
/** A wheel that moved further than this in one go didn't drive there. */
const LONGEST_PIECE = 4;
/** The oldest pieces are replaced when there are more than this. */
const MAX_PIECES = 40000;
const CORNERS = 4;

const attribute = (size: number) =>
  new THREE.BufferAttribute(
    new Float32Array(MAX_PIECES * CORNERS * size),
    size,
  ).setUsage(THREE.DynamicDrawUsage);
const positions = attribute(3);
/** Red, green, blue and strength. */
const colors = attribute(4);
/** When it was made, and how long it lasts. */
const times = attribute(2);

const geometry = new THREE.BufferGeometry()
  .setAttribute("position", positions)
  .setAttribute("tint", colors)
  .setAttribute("times", times)
  .setIndex(
    Array.from(
      { length: MAX_PIECES },
      (_, i) => [0, 1, 2, 2, 1, 3].map((corner) => i * CORNERS + corner),
    ).flat(),
  );

// The graphics card does the fading, so old pieces need no more work.
const material = new THREE.ShaderMaterial({
  uniforms: {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    now: { value: 0 },
    shade,
  },
  vertexShader: `
    attribute vec4 tint;
    attribute vec2 times;
    uniform float now;
    varying vec4 vTint;
    #include <fog_pars_vertex>
    void main() {
      float left = 1.0 - (now - times.x) / max(times.y, 0.001);
      vTint = vec4(tint.rgb, tint.a * clamp(left, 0.0, 1.0));
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `
    varying vec4 vTint;
    uniform float shade;
    #include <fog_pars_fragment>
    void main() {
      gl_FragColor = vec4(vTint.rgb * shade, vTint.a);
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  fog: true,
});
const mesh = new THREE.Mesh(geometry, material);
mesh.frustumCulled = false;
mesh.layers.set(NOT_REFLECTED);
scene.add(mesh);
/** The part of the buffers that has been used so far. */
let used = 0;
geometry.setDrawRange(0, 0);

interface Point {
  x: number;
  z: number;
}
type Edge = [Point, Point];
/** The piece at the end of a wheel's trail. */
interface Piece {
  /** Its place in the buffers. */
  index: number;
  from: Point;
  fromEdge: Edge;
  toEdge: Edge;
  heading: number;
  oily: number;
  /** How much the wheel was spinning, from 0 to 1. */
  spin: number;
  /** The part of its usual strength that it has. */
  share: number;
}
/** Where a wheel's trail has got to. */
interface End extends Point {
  /** Null until it's going somewhere. */
  piece: Piece | null;
}
const ends = new Map<string, End>();
/** How oily each car's wheels are, from 0 to 1. */
const oiliness = new Map<number, number>();

let now = 0;
let next = 0;
const color = new THREE.Color();

onLeave(() => {
  used = next = 0;
  geometry.setDrawRange(0, 0);
  ends.clear();
  oiliness.clear();
});

function draw({ index, from, fromEdge, toEdge, oily, spin, share }: Piece) {
  const first = index * CORNERS;
  used = Math.max(used, index + 1);
  geometry.setDrawRange(0, used * 6);
  const ground = surfaceAt(from.x, from.z);
  const isLoose = !ground || MATERIALS[ground.material].loose;
  color.copy(isLoose ? GROOVE : RUBBER).lerp(OIL, Math.min(1, oily * 2));
  const clean = PLAIN_STRENGTH + (SPIN_STRENGTH - PLAIN_STRENGTH) * spin;
  const strength = share *
    Math.max(clean, PLAIN_STRENGTH + (OIL_STRENGTH - PLAIN_STRENGTH) * oily);
  [...fromEdge, ...toEdge].forEach(({ x, z }, i) => {
    positions.setXYZ(
      first + i,
      x,
      HEIGHT + (surfaceAt(x, z)?.y ?? heightNear(x, z)),
      z,
    );
    colors.setXYZW(first + i, color.r, color.g, color.b, strength);
    times.setXY(first + i, now, SECONDS);
  });
  for (const a of [positions, colors, times]) {
    a.addUpdateRange(first * a.itemSize, CORNERS * a.itemSize);
    a.needsUpdate = true;
  }
}

/** How much the slope can change along a piece: the cosine. */
const SAME_SLOPE = 0.9999;
function isOnePlane(a: Point, b: Point) {
  const [one, other] = [surfaceAt(a.x, a.z), surfaceAt(b.x, b.z)];
  return !!one && !!other && dot(one.normal, other.normal) > SAME_SLOPE;
}

/** Carry a wheel's trail on to where it is now. */
function extend(
  key: string,
  to: Point,
  oily: number,
  spin: number,
  share: number,
  halfWidth: number,
) {
  const end = ends.get(key);
  const moved = end ? Math.hypot(to.x - end.x, to.z - end.z) : Infinity;
  if (!end || moved > LONGEST_PIECE) {
    ends.set(key, { ...to, piece: null });
    return;
  }
  if (moved < STEP) return;
  if (share < MIN_SHARE) {
    ends.set(key, { ...to, piece: null });
    return;
  }

  const last = end.piece;
  const onward = Math.atan2(to.x - end.x, to.z - end.z);
  const turned = last ? onward - last.heading : 0;
  const canGrow = last && Math.abs(Math.sin(turned)) < STRAIGHT &&
    Math.cos(turned) > 0 && Math.abs(oily - last.oily) < ALIKE &&
    Math.abs(spin - last.spin) < ALIKE_SPIN &&
    Math.abs(share - last.share) < ALIKE_SHARE &&
    Math.hypot(to.x - last.from.x, to.z - last.from.z) < PIECE_LENGTH &&
    // Bend at the bottom of a ramp.
    isOnePlane(to, last.from);
  const from = canGrow ? last.from : { x: end.x, z: end.z };
  const heading = Math.atan2(to.x - from.x, to.z - from.z);
  const aside = {
    x: Math.cos(heading) * halfWidth,
    z: -Math.sin(heading) * halfWidth,
  };
  const across = ({ x, z }: Point): Edge => [
    { x: x + aside.x, z: z + aside.z },
    { x: x - aside.x, z: z - aside.z },
  ];
  const piece: Piece = canGrow ? { ...last, toEdge: across(to) } : {
    index: next,
    from,
    fromEdge: last?.toEdge ?? across(from),
    toEdge: across(to),
    heading,
    oily,
    spin,
    share,
  };
  if (!canGrow) next = (next + 1) % MAX_PIECES;
  draw(piece);
  ends.set(key, { ...to, piece });
}

/**
 * How much of the front wheels' trails the back wheels won't drive over, from 0
 * to 1. Drawing that part twice would make it darker.
 */
function uncovered({ vx, vz }: Car, front: Vec) {
  const speed = Math.hypot(vx, vz);
  if (speed < 0.1) return 0;
  const sliding = Math.abs(vx * front[2] - vz * front[0]) / speed;
  return Math.min(1, sliding * 2 * AXLE / (2 * HALF_WIDTH));
}

export function updateTrails(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  now += dt;
  material.uniforms.now.value = now;
  for (const racer of game?.racers ?? []) {
    const { id, car, oiled } = racer;
    const oily = oiled > 0
      ? 1
      : (oiliness.get(id) ?? 0) * Math.exp(-dt / CLEAN_SECONDS);
    oiliness.set(id, oily);
    const down = isAlive(racer) && !isAirborne(car) && !isFlipped(car);
    const pose = game!.pose(id, alpha);
    const { size } = pose;
    const [left, up, front] = axesOf(pose);
    const frontShare = uncovered(car, front);
    const spin = spinOf(racer);
    WHEELS.forEach(([x, y, z], wheel) => {
      const at = {
        x: pose.x + size * (left[0] * x + up[0] * y + front[0] * z),
        z: pose.z + size * (left[2] * x + up[2] * y + front[2] * z),
      };
      const key = `${id} ${wheel}`;
      if (game!.teleported.has(id)) ends.delete(key);
      if (down && isOverRoad(at.x, at.z)) {
        const isFront = z > 0;
        extend(
          key,
          at,
          oily,
          isFront ? 0 : spin,
          isFront ? frontShare : 1,
          HALF_WIDTH * size,
        );
      } else ends.delete(key);
    });
  }
}
