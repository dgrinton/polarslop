/**
 * The giant snake: coiled up on the roofs of cars, and slithering down the
 * track. One tube is bent into shape for every frame. Only for show.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { DT } from "../shared/sim.ts";
import {
  bodyAt,
  type Snake,
  SNAKE_LENGTH,
  SNAKE_RADIUS,
  thicknessAt,
} from "../shared/snake.ts";
import { type Effect, isAlive } from "../shared/world.ts";
import { flash, play } from "./effects.ts";
import { alarmOf, BOMB_COLOR } from "./fuse.ts";
import { powder, spread } from "./particles.ts";
import type { Pose, Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";
import { burst } from "./sparks.ts";

/** On the roof it's this much smaller, or nobody could see past it. */
const COILED_SIZE = 0.5;
const ROOF = { y: 1.3, z: -0.3 };
/** Each part takes this long to get from the roof to the road, in seconds. */
const UNCOIL_SECONDS = 0.3;
/** The tail leaves this much later than the head. */
const UNCOIL_DELAY = 0.25;

/** Of the tube: along it and around it. */
const RINGS = 72;
const SIDES = 16;
/** The tube starts this far behind the front of the path, inside the head. */
const NECK = 0.9;

const GREEN = "#3f9a35";
const DARK = "#173d1c";
const GOLD = "#e3c33a";
const BELLY = "#e9dfa4";

/** Scales, with diamonds down its back. Its belly is at the left and right. */
function skin() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = GREEN;
  ctx.fillRect(0, 0, 256, 1024);
  const diamond = (y: number, size: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(128, y - size * 0.8);
    ctx.lineTo(128 + size, y);
    ctx.lineTo(128, y + size * 0.8);
    ctx.lineTo(128 - size, y);
    ctx.fill();
  };
  for (let y = 32; y < 1024; y += 64) {
    diamond(y, 46, GOLD);
    diamond(y, 36, DARK);
    diamond(y, 14, GOLD);
    // Spots on both sides, in between.
    for (const x of [64, 192]) {
      ctx.fillStyle = DARK;
      ctx.beginPath();
      ctx.ellipse(x, y + 32, 10, 15, 0, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.fillStyle = BELLY;
  ctx.fillRect(0, 0, 34, 1024);
  ctx.fillRect(222, 0, 34, 1024);
  // The edges of the scales.
  ctx.strokeStyle = "#0003";
  ctx.lineWidth = 1.5;
  for (let row = 0; row < 128; row++) {
    for (let x = row % 2 * 8; x <= 256; x += 16) {
      ctx.beginPath();
      ctx.arc(x, row * 8, 8, 0, Math.PI);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const standard = (color: number, roughness = 0.5) =>
  new THREE.MeshStandardMaterial({ color, roughness });
const skinMaterial = new THREE.MeshStandardMaterial({
  map: skin(),
  roughness: 0.45,
});
const HEAD_COLOR = 0x3f9a35;
const JAW_COLOR = 0xe9dfa4;
const browMaterial = standard(0x173d1c);
const fangMaterial = standard(0xfffbea, 0.3);
const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffd21c });
const pupilMaterial = new THREE.MeshBasicMaterial({ color: 0x0a0a08 });
const tongueMaterial = new THREE.MeshBasicMaterial({ color: 0xe0203a });

/** Faces +z, with the neck at the origin. In units of SNAKE_RADIUS. */
function createHead(headMaterial: THREE.Material, jawMaterial: THREE.Material) {
  const head = new THREE.Group();
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    [x, y, z]: [number, number, number],
    parent: THREE.Object3D = head,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const egg = (wide: number, high: number, long: number) =>
    new THREE.SphereGeometry(1, 24, 16).scale(wide, high, long);
  add(egg(1.22, 0.78, 1.35), headMaterial, [0, 0.12, 0.1]);
  add(egg(0.85, 0.52, 1.25), headMaterial, [0, 0.14, 1]);
  add(egg(0.95, 0.4, 1.7), jawMaterial, [0, -0.3, 0.55]);
  for (const side of [-1, 1]) {
    add(egg(0.3, 0.3, 0.34), eyeMaterial, [side * 0.7, 0.55, 0.95]);
    add(egg(0.1, 0.27, 0.12), pupilMaterial, [side * 0.8, 0.58, 1.21]);
    // Scowling.
    add(egg(0.36, 0.12, 0.5), browMaterial, [side * 0.68, 0.83, 0.92])
      .rotation.set(0.25, 0, side * 0.45);
    add(egg(0.07, 0.07, 0.07), pupilMaterial, [side * 0.25, 0.36, 2.14]);
    add(
      new THREE.ConeGeometry(0.1, 0.5, 10).rotateX(Math.PI),
      fangMaterial,
      [side * 0.42, -0.4, 1.8],
    );
  }
  const tongue = new THREE.Group();
  tongue.position.set(0, -0.12, 2);
  add(
    new THREE.BoxGeometry(0.13, 0.04, 1),
    tongueMaterial,
    [0, 0, 0.5],
    tongue,
  );
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.08, 0.04, 0.5),
      tongueMaterial,
      [side * 0.12, 0, 1.18],
      tongue,
    ).rotation.y = side * 0.5;
  }
  head.add(tongue);
  return { head, tongue };
}

const VERTICES = (RINGS + 1) * (SIDES + 1);

/** The model, and the way to bend it along places from its head to its tail. */
export function createSnakeModel() {
  const geometry = new THREE.BufferGeometry();
  const attribute = (size: number) =>
    new THREE.BufferAttribute(new Float32Array(VERTICES * size), size);
  const positions = attribute(3).setUsage(THREE.DynamicDrawUsage);
  const normals = attribute(3).setUsage(THREE.DynamicDrawUsage);
  const uvs = attribute(2);
  const index: number[] = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    for (let i = 0; i <= SIDES; i++) {
      const at = ring * (SIDES + 1) + i;
      uvs.setXY(at, i / SIDES, ring / RINGS);
      if (ring === RINGS || i === SIDES) continue;
      const next = at + SIDES + 1;
      index.push(at, at + 1, next, at + 1, next + 1, next);
    }
  }
  geometry.setAttribute("position", positions)
    .setAttribute("normal", normals).setAttribute("uv", uvs).setIndex(index);
  // Its own, as each of them can turn into a bomb.
  const coats = [
    { material: skinMaterial.clone(), color: 0xffffff },
    { material: standard(HEAD_COLOR, 0.45), color: HEAD_COLOR },
    { material: standard(JAW_COLOR, 0.6), color: JAW_COLOR },
  ];
  const body = new THREE.Mesh(geometry, coats[0].material);
  body.castShadow = true;
  const { head, tongue } = createHead(coats[1].material, coats[2].material);
  const root = new THREE.Group().add(body, head);
  // Its shape changes all the time, so there's no telling whether it's in view.
  root.traverse((o) => o.frustumCulled = false);

  const front = new THREE.Vector3();
  const side = new THREE.Vector3();
  const top = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);

  /** The spine has a place for each ring, and how thick it is there. */
  function bend(spine: THREE.Vector3[], thickness: number[], time: number) {
    for (let ring = 0; ring <= RINGS; ring++) {
      const at = spine[ring];
      front.copy(spine[Math.max(0, ring - 1)])
        .sub(spine[Math.min(RINGS, ring + 1)]).normalize();
      side.crossVectors(UP, front).normalize();
      top.crossVectors(front, side);
      if (ring === 0) {
        basis.makeBasis(side, top, front);
        head.quaternion.setFromRotationMatrix(basis);
        head.position.copy(at);
        head.scale.setScalar(Math.max(1e-6, thickness[0]));
      }
      for (let i = 0; i <= SIDES; i++) {
        const angle = i / SIDES * 2 * Math.PI;
        const [across, up] = [-Math.sin(angle), -Math.cos(angle)];
        const n = ring * (SIDES + 1) + i;
        const nx = side.x * across + top.x * up;
        const ny = side.y * across + top.y * up;
        const nz = side.z * across + top.z * up;
        const r = thickness[ring];
        normals.setXYZ(n, nx, ny, nz);
        positions.setXYZ(n, at.x + nx * r, at.y + ny * r, at.z + nz * r);
      }
    }
    positions.needsUpdate = normals.needsUpdate = true;
    // Flicks in and out twice, and then rests.
    const flick = Math.max(0, Math.sin(time * 9)) *
      (time % 2.1 < 1.05 ? 1 : 0);
    tongue.scale.z = 0.02 + flick;
    tongue.rotation.x = 0.25 * Math.sin(time * 31) * flick;
  }
  /** Black and flashing while it's a bomb, like the cars. */
  function paint(fuse: number) {
    const alarm = fuse > 0 ? alarmOf(fuse) : 0;
    for (const { material, color } of coats) {
      material.color.setHex(fuse > 0 ? BOMB_COLOR : color);
      material.emissive.setRGB(alarm, alarm * 0.04, 0);
    }
  }
  return { root, bend, paint };
}

/** Metres behind the head, for each ring. */
const BEHIND = Array.from(
  { length: RINGS + 1 },
  (_, i) => NECK + (SNAKE_LENGTH - NECK) * i / RINGS,
);
const FULL = BEHIND.map(thicknessAt);

/**
 * How it lies on a roof, at full size: its head up in the middle, looking
 * ahead, on top of a coil that gets wider towards the tail.
 */
const COIL = (() => {
  const r = SNAKE_RADIUS;
  const turn = (part: number) => {
    // From the back, down and round.
    const angle = Math.PI + part * 2 * Math.PI * 1.65;
    const wide = r * (1.35 + 0.75 * Math.min(1, part * 1.3));
    const high = r * (1 + 1.7 * Math.max(0, 1 - part * 1.5));
    return new THREE.Vector3(
      Math.sin(angle) * wide,
      high,
      Math.cos(angle) * wide,
    );
  };
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, r * 4.1, r * 0.9),
    new THREE.Vector3(0, r * 3.8, r * -0.1),
    ...Array.from({ length: 25 }, (_, i) => turn(i / 24)),
  ]);
  return curve.getSpacedPoints(RINGS);
})();

type Model = ReturnType<typeof createSnakeModel>;
/** Models in the scene, and how many of them are used in this frame. */
const models: Model[] = [];
let used = 0;

function nextModel() {
  if (used === models.length) {
    const model = createSnakeModel();
    scene.add(model.root);
    models.push(model);
  }
  const model = models[used++];
  model.root.visible = true;
  return model;
}

/** Where every ring is on a car's roof, however the car is tilted. */
function coilOn(pose: Pose, time: number) {
  const roof = spotOn(pose, ROOF);
  const turned = new THREE.Euler(pose.pitch, pose.heading, pose.roll, "YXZ");
  return COIL.map((p, i) => {
    // The head sways about, and the rest breathes.
    const loose = Math.max(0, 1 - i / 14) ** 2;
    return new THREE.Vector3(
      p.x + Math.sin(time * 1.7) * 0.35 * loose,
      p.y + Math.sin(time * 2.3) * 0.12 * loose,
      p.z + Math.sin(time * 1.1) * 0.15 * loose,
    ).multiplyScalar(COILED_SIZE).applyEuler(turned).add(roof);
  });
}

const coiled = FULL.map((r) => r * COILED_SIZE);

function drawLoose(
  game: Prediction,
  snake: Snake,
  shown: THREE.Vector3Like,
  alpha: number,
  time: number,
) {
  const age = snake.age - 1 + alpha;
  const seconds = age * DT;
  const isLeaving = seconds < UNCOIL_SECONDS + UNCOIL_DELAY &&
    game.racers.some((r) => r.id === snake.owner);
  const coil = isLeaving ? coilOn(game.pose(snake.owner, alpha), time) : null;
  const thickness: number[] = [];
  const spine = BEHIND.map((behind, i) => {
    const { x, y, z } = bodyAt(snake, behind, age);
    const part = coil
      ? THREE.MathUtils.smoothstep(
        seconds - UNCOIL_DELAY * i / RINGS,
        0,
        UNCOIL_SECONDS,
      )
      : 1;
    const full = FULL[i];
    thickness.push(coil ? coiled[i] + (full - coiled[i]) * part : full);
    // The whole of it moves along with where its head should be drawn.
    const at = new THREE.Vector3(
      x + shown.x - snake.x,
      y + full * 0.95,
      z + shown.z - snake.z,
    );
    return coil ? at.lerp(coil[i], 1 - part) : at;
  });
  const model = nextModel();
  model.paint(snake.fuse);
  model.bend(spine, thickness, time);
}

export function updateSnakes(game: Prediction | null, alpha: number) {
  used = 0;
  const time = performance.now() / 1000;
  for (const racer of game?.racers ?? []) {
    if (racer.weapon !== "snake" || !isAlive(racer)) continue;
    // Or they'd all move as one.
    const own = time + racer.id * 1.3;
    const model = nextModel();
    model.paint(0);
    model.bend(coilOn(game!.pose(racer.id, alpha), own), coiled, own);
  }
  const snakes = game?.world.snakes ?? [];
  const shown = game?.inFlight(snakes, alpha) ?? [];
  snakes.forEach((s, i) => drawLoose(game!, s, shown[i], alpha, time));
  for (let i = used; i < models.length; i++) models[i].root.visible = false;
}

const SNOW = new THREE.Color(0xe8ecef);

/** A car being hit by its head. */
export function showBite({ x, y, z }: Extract<Effect, { kind: "bite" }>) {
  const at = { x, y: y + 0.7, z };
  flash(at, 5, 0xfff0a0, 0.15);
  burst(at, 24, 12);
  for (let i = 0; i < 20; i++) {
    powder.add({
      ...{ x: x + spread(1), y: y + 0.3, z: z + spread(1) },
      ...{ vx: spread(7), vy: 2 + Math.random() * 4, vz: spread(7) },
      size: 0.6 + Math.random() * 0.8,
      color: SNOW,
    });
  }
}

/** How long the pieces of a dead one fly about, in seconds. */
const SPLAT_SECONDS = 1;
const PIECE_FALL = 18;
const chunk = new THREE.CapsuleGeometry(SNAKE_RADIUS * 0.8, 0.7, 4, 12);
const GOO = new THREE.Color(0x4fae3f);

/** It comes apart, all the way along. */
export function showSplat({ body }: Extract<Effect, { kind: "splat" }>) {
  const faded = new THREE.MeshStandardMaterial({
    ...{ color: GREEN, roughness: 0.5, transparent: true },
  });
  const pieces = new THREE.Group();
  const flights = body.map(({ x, y: road, z }, i) => {
    const piece = new THREE.Mesh(chunk, faded);
    // It gets thinner towards the tail.
    const size = Math.max(0.3, 1 - 0.6 * i / body.length);
    piece.scale.setScalar(size);
    piece.castShadow = true;
    pieces.add(piece);
    const [vx, vz, up] = [spread(6), spread(6), 4 + Math.random() * 5];
    const spin = new THREE.Vector3().randomDirection();
    const turns = 5 + Math.random() * 8;
    for (let n = 0; n < 4; n++) {
      powder.add({
        ...{ x: x + spread(1), y: road + 0.6, z: z + spread(1) },
        ...{ vx: spread(5), vy: 2 + Math.random() * 3, vz: spread(5) },
        size: 0.4 + Math.random() * 0.5,
        color: GOO,
      });
    }
    return (seconds: number) => {
      const y = SNAKE_RADIUS + up * seconds - PIECE_FALL * seconds ** 2 / 2;
      piece.position.set(
        x + vx * seconds,
        road + Math.max(SNAKE_RADIUS * size, y),
        z + vz * seconds,
      );
      piece.quaternion.setFromAxisAngle(spin, turns * seconds);
    };
  });
  play(pieces, faded, SPLAT_SECONDS, (t) => {
    for (const fly of flights) fly(t * SPLAT_SECONDS);
    faded.opacity = Math.min(1, 3 * (1 - t));
  });
}
