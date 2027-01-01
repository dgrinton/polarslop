/**
 * Fave, the giant stick man: on the roofs of cars, in the air, and standing
 * where it came down. Also where it's about to come down, and the dust it
 * throws up when it does. Only for show.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { FAVE_HEIGHT, landingOf, SEAT, STOMP_RADIUS } from "../shared/fave.ts";
import { type Effect, isAlive } from "../shared/world.ts";
import { play } from "./effects.ts";
import { powder, smoke, spread } from "./particles.ts";
import type { Pose as CarPose, Prediction } from "./prediction.ts";
import { createDraped, drape, inFront } from "./drape.ts";
import { NOT_REFLECTED, scene } from "./scene.ts";
import { heightAbove } from "../shared/track.ts";

/** Off white, like something that has been left out in the snow. */
const BONE = 0xefe9dc;
const EYES = 0x15171a;

/** Of the limbs, and of the body. */
const LIMB = 0.12;
const TRUNK = 0.16;
const HEAD = 0.34;
/** Where the joints are, from the ground, standing up straight. */
const HIP = FAVE_HEIGHT * 0.5;
const SHOULDER = FAVE_HEIGHT * 0.79;
const THIGH = HIP * 0.5;
const SHIN = HIP - THIGH;
const UPPER_ARM = 0.72;
const FOREARM = 0.72;
/** How far apart they are. */
const HIP_WIDTH = 0.3;
const SHOULDER_WIDTH = 0.5;
const FOOT = 0.55;
/** How fast it moves from one pose to the next, per second. */
const EASE = 12;
/** The mark on the road where it's about to come down. */
const MARK_COLOR = 0x1a1410;
const MARK_PULSE = 6; // per second

const SIDES = [1, -1];

const material = new THREE.MeshStandardMaterial({
  color: BONE,
  roughness: 0.85,
});
const eyeMaterial = new THREE.MeshBasicMaterial({ color: EYES });
const markMaterial = inFront(
  new THREE.MeshBasicMaterial({
    color: MARK_COLOR,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  }),
  0.5,
);
const markGeometry = new THREE.RingGeometry(
  STOMP_RADIUS * 0.7,
  STOMP_RADIUS,
  40,
  3,
)
  .rotateX(-Math.PI / 2);

function limb(radius: number, length: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 12).translate(
      0,
      -length / 2,
      0,
    ),
    material,
  );
  mesh.castShadow = true;
  return mesh;
}

function ball(radius: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 16, 12),
    material,
  );
  mesh.castShadow = true;
  return mesh;
}

/** A bar across the body, along x. */
function bar(width: number, radius: number) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 12).rotateZ(Math.PI / 2),
    material,
  );
  mesh.castShadow = true;
  return mesh;
}

/** Each joint's angle: positive x swings the end back, positive z out to its side. */
interface Pose {
  thigh: [number, number];
  knee: [number, number];
  upper: [number, number];
  raise: [number, number];
  elbow: [number, number];
  /** Of the body, forwards. */
  lean: number;
}

const JOINTS = ["thigh", "knee", "upper", "raise", "elbow"] as const;

const STANDING: Pose = {
  thigh: [0, 0],
  knee: [0.05, 0.05],
  upper: [0, 0],
  raise: [0.12, -0.12],
  elbow: [-0.15, -0.15],
  lean: 0,
};

/** Sitting on a roof, holding on to the front of it. */
const RIDING: Pose = {
  thigh: [-1.5, -1.5],
  knee: [1.1, 1.1],
  upper: [-0.9, -0.9],
  raise: [0.2, -0.2],
  elbow: [-0.6, -0.6],
  lean: 0.15,
};

/** Winding up to jump, on the roof. */
const CROUCHING: Pose = {
  thigh: [-1.9, -1.9],
  knee: [2.2, 2.2],
  upper: [1.1, 1.1],
  raise: [0.4, -0.4],
  elbow: [-0.3, -0.3],
  lean: 0.6,
};

/** Arms up on the way up... */
const RISING: Pose = {
  thigh: [-0.9, -0.9],
  knee: [1.5, 1.5],
  upper: [0.3, 0.3],
  raise: [2.7, -2.7],
  elbow: [-0.4, -0.4],
  lean: -0.1,
};

/** ...and reaching down to land on the way down. */
const FALLING: Pose = {
  thigh: [-0.35, -0.35],
  knee: [0.4, 0.4],
  upper: [-1.3, -1.3],
  raise: [0.4, -0.4],
  elbow: [-0.3, -0.3],
  lean: 0.25,
};

/** The model, and the way to pose it. Faces +z, standing on the origin. */
export function createFaveModel() {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  const body = new THREE.Group();
  body.add(limb(TRUNK, SHOULDER - HIP, material).rotateX(Math.PI));
  body.add(bar(2 * HIP_WIDTH + 2 * LIMB, LIMB));
  const shoulders = bar(2 * SHOULDER_WIDTH + LIMB, LIMB);
  shoulders.position.y = SHOULDER - HIP;
  body.add(shoulders);
  const head = ball(HEAD, material);
  head.position.y = SHOULDER - HIP + 0.2 + HEAD;
  for (const side of SIDES) {
    const eye = ball(0.055, eyeMaterial);
    eye.position.set(side * 0.13, 0.08, HEAD - 0.02);
    head.add(eye);
  }
  body.add(head);
  const arms = SIDES.map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * SHOULDER_WIDTH, SHOULDER - HIP, 0);
    arm.rotation.order = "ZXY";
    arm.add(limb(LIMB, UPPER_ARM, material), ball(LIMB * 1.2, material));
    const forearm = new THREE.Group();
    forearm.position.y = -UPPER_ARM;
    const hand = ball(LIMB * 1.4, material);
    hand.position.y = -FOREARM;
    forearm.add(
      limb(LIMB, FOREARM, material),
      ball(LIMB * 1.2, material),
      hand,
    );
    arm.add(forearm);
    body.add(arm);
    return { arm, forearm };
  });
  const legs = SIDES.map((side) => {
    const leg = new THREE.Group();
    leg.position.x = side * HIP_WIDTH;
    leg.add(limb(LIMB, THIGH, material), ball(LIMB * 1.2, material));
    const shin = new THREE.Group();
    shin.position.y = -THIGH;
    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(LIMB * 2.2, LIMB * 1.6, FOOT),
      material,
    );
    foot.castShadow = true;
    foot.position.set(0, -SHIN + LIMB * 0.8, FOOT / 2 - LIMB);
    shin.add(limb(LIMB, SHIN, material), ball(LIMB * 1.2, material), foot);
    leg.add(shin);
    root.add(leg);
    return { leg, shin };
  });
  root.add(body);

  const pose: Pose = structuredClone(STANDING);
  /**
   * Move towards a pose, and put every part where it says. Standing, the feet
   * are on the origin. Sitting, the hips are.
   */
  function strike(wanted: Pose, part: number, isSeated: boolean) {
    pose.lean += (wanted.lean - pose.lean) * part;
    for (const key of JOINTS) {
      for (const i of [0, 1]) {
        pose[key][i] += (wanted[key][i] - pose[key][i]) * part;
      }
    }
    // The hips come down as far as the straighter leg lets them.
    const extents = pose.thigh.map((a, i) =>
      THIGH * Math.cos(a) + SHIN * Math.cos(a + pose.knee[i])
    );
    const hips = isSeated ? 0 : Math.max(...extents);
    body.position.y = hips;
    body.rotation.x = pose.lean;
    legs.forEach(({ leg, shin }, i) => {
      leg.position.y = hips;
      leg.rotation.x = pose.thigh[i];
      shin.rotation.x = pose.knee[i];
    });
    arms.forEach(({ arm, forearm }, i) => {
      arm.rotation.x = pose.upper[i];
      arm.rotation.z = pose.raise[i];
      forearm.rotation.x = pose.elbow[i];
    });
  }
  strike(STANDING, 1, false);
  return { root, strike };
}

type Model = ReturnType<typeof createFaveModel>;

/** Models in the scene, and which of them are spoken for this frame. */
const models: Model[] = [];
const marks: THREE.Mesh[] = [];
let used = 0;
let marksUsed = 0;

function nextModel() {
  if (used === models.length) {
    const model = createFaveModel();
    scene.add(model.root);
    models.push(model);
  }
  const model = models[used++];
  model.root.visible = true;
  return model;
}

function nextMark() {
  if (marksUsed === marks.length) {
    const mark = createDraped(markGeometry, markMaterial);
    mark.layers.set(NOT_REFLECTED);
    scene.add(mark);
    marks.push(mark);
  }
  const mark = marks[marksUsed++];
  mark.visible = true;
  return mark;
}

/** Put one on a car's roof, however the car is tilted. */
function seat(model: Model, pose: CarPose, wanted: Pose, part: number) {
  const { x, y, z } = spotOn(pose, SEAT);
  model.root.position.set(x, y, z);
  model.root.rotation.set(pose.pitch, pose.heading, pose.roll);
  model.strike(wanted, part, true);
}

/** Draw every Fave where the game says it is. */
export function updateFaves(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  used = marksUsed = 0;
  const part = 1 - Math.exp(-EASE * dt);
  if (game) {
    const { faves } = game.world;
    // Those still waiting to be fired.
    for (const racer of game.racers) {
      if (racer.weapon !== "fave" || !isAlive(racer)) continue;
      if (faves.some((f) => f.rider === racer.id)) continue;
      seat(nextModel(), game.pose(racer.id, alpha), RIDING, part);
    }
    const shown = game.inFlight(faves, alpha);
    for (const fave of faves) {
      const model = nextModel();
      const rider = fave.rider === null
        ? null
        : game.racers.find((r) => r.id === fave.rider);
      if (rider) {
        seat(model, game.pose(rider.id, alpha), CROUCHING, part);
        continue;
      }
      const at = shown.find((s) => s.id === fave.id) ?? fave;
      model.root.position.set(at.x, at.y, at.z);
      model.root.rotation.set(0, at.heading ?? fave.heading, 0);
      if (!fave.isJumping) {
        model.strike(STANDING, part, false);
        continue;
      }
      model.strike(fave.vy > 0 ? RISING : FALLING, part, false);
      // It missed the road, and is on its way into the sea.
      if (heightAbove(fave) < 0) continue;
      // Where it's going to come down, for whoever is there.
      const landing = landingOf(fave);
      const mark = nextMark();
      const size = 1 + 0.08 * Math.sin(performance.now() / 1000 * MARK_PULSE);
      drape(mark, { x: landing.x, z: landing.z, height: 0.05, size });
    }
  }
  for (let i = used; i < models.length; i++) models[i].root.visible = false;
  for (let i = marksUsed; i < marks.length; i++) marks[i].visible = false;
}

const DUST = new THREE.Color(0xe8ecef);
const SHADED = new THREE.Color(0x9ba5ad);
const GREY = new THREE.Color(0x8f959b);

/** Snow and grit thrown out from under its feet as it lands. */
export function showStomp({ x, y, z }: Extract<Effect, { kind: "stomp" }>) {
  for (let i = 0; i < 25; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const out = 3 + Math.random() * 5;
    powder.add({
      x: x + Math.sin(angle) * 0.8,
      y: y + 0.2,
      z: z + Math.cos(angle) * 0.8,
      vx: Math.sin(angle) * out + spread(2),
      vy: 2 + Math.random() * 3,
      vz: Math.cos(angle) * out + spread(2),
      size: 0.7 + Math.random() * 1,
      color: DUST.clone().lerp(SHADED, Math.random()),
    });
  }
  for (let i = 0; i < 6; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const out = 2 + Math.random() * 4;
    smoke.add({
      x,
      y: y + 0.3,
      z,
      vx: Math.sin(angle) * out,
      vy: 1 + Math.random() * 2,
      vz: Math.cos(angle) * out,
      size: 1 + Math.random() * 0.8,
      color: GREY,
    });
  }
}

/** How long its bones fly about, in seconds. */
const BREAK_SECONDS = 1.1;
const BONE_FALL = 16;
const bone = new THREE.CapsuleGeometry(LIMB, THIGH, 4, 10);
const skull = new THREE.SphereGeometry(HEAD, 16, 12);

/** It goes to pieces, all thrown about. */
export function showBreak(
  { id, x, y, z }: Extract<Effect, { kind: "break" }>,
) {
  const faded = material.clone();
  faded.transparent = true;
  const pieces = new THREE.Group();
  pieces.position.set(x, y, z);
  const flights = Array.from({ length: 10 }, (_, i) => {
    const piece = new THREE.Mesh(i === 0 ? skull : bone, faded);
    piece.castShadow = true;
    const from = i === 0 ? FAVE_HEIGHT : FAVE_HEIGHT * i / 10;
    const angle = i * 2.4 + id;
    const out = 2 + Math.random() * 5;
    const up = 3 + Math.random() * 5;
    const spin = new THREE.Vector3().randomDirection();
    const turns = 6 + Math.random() * 10;
    pieces.add(piece);
    return (seconds: number) => {
      const height = from + up * seconds - BONE_FALL * seconds ** 2 / 2;
      piece.position.set(
        Math.sin(angle) * out * seconds,
        Math.max(LIMB, height),
        Math.cos(angle) * out * seconds,
      );
      piece.quaternion.setFromAxisAngle(spin, turns * seconds);
    };
  });
  play(pieces, faded, BREAK_SECONDS, (t) => {
    for (const fly of flights) fly(t * BREAK_SECONDS);
    faded.opacity = Math.min(1, 3 * (1 - t));
  });
  for (let i = 0; i < 18; i++) {
    powder.add({
      ...{ x: x + spread(0.8), y: y + Math.random() * FAVE_HEIGHT },
      ...{ z: z + spread(0.8), vx: spread(6), vy: 1 + Math.random() * 3 },
      vz: spread(6),
      size: 0.4 + Math.random() * 0.5,
      color: DUST,
    });
  }
}
