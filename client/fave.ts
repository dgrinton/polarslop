/** Fave, the giant stick man, and the dust it throws up. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { type Fave, FAVE_HEIGHT, RUN_SPEED } from "../shared/fave.ts";
import type { Effect } from "../shared/world.ts";
import { powder, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";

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

/** Metres run for each full stride: a step with each leg. */
export const STRIDE = 4.2;
/** How far the legs and arms swing at full speed, in radians. */
const SWING = 0.7;
const ARM_SWING = 0.9;
const KNEE = 1.1;
/** The body never gets lower than this when running, or it would bounce. */
const LEAST_BOB = 0.35;
/** How fast it moves from one pose to the next, per second. */
const EASE = 12;

const SIDES = [1, -1];

const material = new THREE.MeshStandardMaterial({
  color: BONE,
  roughness: 0.85,
});
const eyeMaterial = new THREE.MeshBasicMaterial({ color: EYES });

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
  /** Move towards a pose, and put every part where it says. */
  function strike(wanted: Pose, part: number, isOnGround: boolean) {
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
    const hips = isOnGround
      ? Math.max(Math.max(...extents), HIP - LEAST_BOB)
      : HIP;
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
  strike(STANDING, 1, true);
  return { root, strike };
}

/** How to stand for what it's doing. */
function poseFor(fave: Fave): Pose {
  if (fave.isJumping) {
    // Arms up on the way up, and reaching down to land on the way down.
    return fave.vy > 0
      ? {
        thigh: [-0.9, -0.9],
        knee: [1.5, 1.5],
        upper: [0.3, 0.3],
        raise: [2.7, -2.7],
        elbow: [-0.4, -0.4],
        lean: -0.1,
      }
      : {
        thigh: [-0.35, -0.35],
        knee: [0.4, 0.4],
        upper: [-1.3, -1.3],
        raise: [0.4, -0.4],
        elbow: [-0.3, -0.3],
        lean: 0.25,
      };
  }
  if (fave.crouch > 0) {
    return {
      thigh: [-1, -1],
      knee: [1.7, 1.7],
      upper: [1, 1],
      raise: [0.3, -0.3],
      elbow: [-0.3, -0.3],
      lean: 0.5,
    };
  }
  const speed = Math.hypot(fave.vx, fave.vz);
  if (speed < 0.5) return STANDING;
  const effort = Math.min(1, speed / RUN_SPEED);
  const phase = fave.walked / STRIDE * 2 * Math.PI;
  const swing = Math.sin(phase) * SWING * effort;
  // A leg bends as it swings forward.
  const bend = Math.cos(phase) * KNEE * effort;
  return {
    thigh: [-swing, swing],
    knee: [0.15 + Math.max(0, bend), 0.15 + Math.max(0, -bend)],
    // Arms go the other way to the leg on their side.
    upper: [swing * ARM_SWING / SWING, -swing * ARM_SWING / SWING],
    raise: [0.25, -0.25],
    elbow: [-0.9 * effort, -0.9 * effort],
    lean: 0.18 * effort,
  };
}

let model: ReturnType<typeof createFaveModel> | null = null;

/** Draw it where the game says, or not at all. */
export function updateFave(game: Prediction | null, alpha: number, dt: number) {
  const fave = game?.world.fave;
  if (!fave) {
    if (model) model.root.visible = false;
    return;
  }
  if (!model) {
    model = createFaveModel();
    scene.add(model.root);
  }
  model.root.visible = true;
  const [shown] = game!.inFlight([fave], alpha);
  model.root.position.set(shown.x, shown.y, shown.z);
  model.root.rotation.y = shown.heading ?? fave.heading;
  const part = 1 - Math.exp(-EASE * dt);
  model.strike(poseFor(fave), part, !fave.isJumping);
}

/** Steps taken so far, for the sound of them. */
export const footfalls = (fave: Fave) => Math.floor(fave.walked / STRIDE * 2);

const DUST = new THREE.Color(0xe8ecef);
const SHADED = new THREE.Color(0x9ba5ad);
const GREY = new THREE.Color(0x8f959b);

/** Snow and grit thrown out from under its feet as it lands. */
export function showStomp({ x, y, z }: Extract<Effect, { kind: "stomp" }>) {
  for (let i = 0; i < 70; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const out = 6 + Math.random() * 12;
    powder.add({
      x: x + Math.sin(angle) * 0.8,
      y: y + 0.2,
      z: z + Math.cos(angle) * 0.8,
      vx: Math.sin(angle) * out + spread(2),
      vy: 3 + Math.random() * 6,
      vz: Math.cos(angle) * out + spread(2),
      size: 0.8 + Math.random() * 1.2,
      color: DUST.clone().lerp(SHADED, Math.random()),
    });
  }
  for (let i = 0; i < 16; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const out = 3 + Math.random() * 5;
    smoke.add({
      x,
      y: y + 0.3,
      z,
      vx: Math.sin(angle) * out,
      vy: 1 + Math.random() * 2,
      vz: Math.cos(angle) * out,
      size: 1.2 + Math.random() * 0.8,
      color: GREY,
    });
  }
}
