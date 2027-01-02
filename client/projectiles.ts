/** Mortar bombs and missiles in flight, with the smoke behind them. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Missile, Shell } from "../shared/world.ts";
import { envMap } from "./car_model.ts";
import { reflectsDay } from "./night.ts";
import { box, part, tube } from "./car_parts.ts";
import { flash, halo, plumeGeometry, plumeMaterial } from "./effects.ts";
import { objectPerItem } from "./objects.ts";
import { smoke } from "./particles.ts";
import { camera } from "./scene.ts";

const OLIVE = 0x66753f;
const ORANGE = 0xff6a1a;
const STEEL = 0x9aa3ae;
const DARK = 0x1c1f25;
const WHITE = 0xeef1f4;
const RED = 0xd8231c;

const material = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.4,
  metalness: 0.3,
  envMap,
  envMapIntensity: 0.8,
});
reflectsDay(material);

/** A round shape along z, from radii at places from back to front. */
const turned = (color: number, ...outline: [radius: number, z: number][]) =>
  part(
    new THREE.LatheGeometry(
      outline.map(([r, z]) => new THREE.Vector2(r, z)),
      20,
    ).rotateX(Math.PI / 2),
    color,
  );

const quarters = [0, 1, 2, 3].map((i) => (i + 0.5) * Math.PI / 2);

const shellGeometry = mergeGeometries([
  turned(
    OLIVE,
    [0, -0.42],
    [0.1, -0.4],
    [0.24, -0.12],
    [0.29, 0.12],
    [0.25, 0.36],
    [0.16, 0.52],
  ),
  turned(ORANGE, [0.16, 0.52], [0.12, 0.62], [0, 0.72]),
  turned(STEEL, [0.27, 0.06], [0.302, 0.08], [0.302, 0.16], [0.27, 0.18]),
  tube(0.07, 0.4, DARK, [0, 0, -0.56]),
  ...quarters.map((a) =>
    box([0.025, 0.24, 0.26], STEEL, [0, 0.16, -0.62]).rotateZ(a)
  ),
  turned(STEEL, [0.27, -0.76], [0.29, -0.76], [0.29, -0.7], [0.27, -0.7]),
]);

const missileGeometry = mergeGeometries([
  turned(
    WHITE,
    [0.24, -1.1],
    [0.29, -1],
    [0.29, 0.75],
    [0.27, 0.95],
  ),
  turned(RED, [0.27, 0.95], [0.21, 1.35], [0.1, 1.72], [0, 1.85]),
  // Bands, and a seam between its halves.
  turned(RED, [0.296, 0.5], [0.296, 0.64]),
  turned(DARK, [0.295, 0.42], [0.295, 0.46]),
  turned(DARK, [0.295, -0.32], [0.295, -0.28]),
  turned(DARK, [0.14, -1.05], [0.25, -1.34], [0.22, -1.34], [0.1, -1.05]),
  ...quarters.flatMap((a) => [
    // Swept back at the tail, and smaller near the front.
    part(
      new THREE.ExtrudeGeometry(
        new THREE.Shape(
          [[0.7, 0], [1.2, 0.5], [1.32, 0.5], [1.2, 0]].map(([z, up]) =>
            new THREE.Vector2(z, up)
          ),
        ),
        { depth: 0.04, bevelEnabled: false },
      ).translate(0, 0.27, -0.02).rotateY(Math.PI / 2).rotateZ(a),
      RED,
    ),
    box([0.03, 0.2, 0.22], DARK, [0, 0.36, 0.72]).rotateZ(a),
  ]),
].map((g) => g.index ? g.toNonIndexed() : g));

const PALE = new THREE.Color(0xd4d8dc);
const SOOTY = new THREE.Color(0x6c6f74);
/** How far apart puffs are, for their size. */
const GAP = 0.6;

/** Leave smoke along the way from where an object was to where it is now. */
function leaveSmoke(object: THREE.Object3D, size: number, color: THREE.Color) {
  const now = object.position;
  const last: THREE.Vector3 = object.userData.smokedAt ??= now.clone();
  const gone = now.distanceTo(last);
  const gap = GAP * size;
  const count = Math.min(12, Math.floor(gone / gap));
  for (let i = 1; i <= count; i++) {
    const at = last.clone().lerp(now, i * gap / gone);
    smoke.add({
      x: at.x,
      y: at.y,
      z: at.z,
      vx: (Math.random() - 0.5) * 0.8,
      // They hang in the air.
      vy: -1.5,
      vz: (Math.random() - 0.5) * 0.8,
      size: size * (0.8 + Math.random() * 0.4),
      color,
    });
  }
  if (count > 0) last.copy(now);
}

const ahead = new THREE.Vector3();

export const updateShells = objectPerItem<Shell>(
  () => {
    const shell = new THREE.Mesh(shellGeometry, material);
    shell.castShadow = true;
    return shell;
  },
  (object, { x, y, z, vx, vy, vz }) => {
    object.position.set(x, y, z);
    object.lookAt(ahead.set(x + vx, y + vy, z + vz));
    if (!object.userData.smokedAt) {
      flash(object.position, 3.5, 0xffb050, 0.12);
      for (let i = 0; i < 8; i++) {
        smoke.add({
          x,
          y,
          z,
          vx: vx * 0.25 * Math.random() + Math.random() * 2 - 1,
          vz: vz * 0.25 * Math.random() + Math.random() * 2 - 1,
          size: 1,
          color: PALE,
        });
      }
    }
    leaveSmoke(object, 0.45, SOOTY);
  },
);

const exhaustHalo = halo(0xff8a30, 0.8);

export function createMissile() {
  const body = new THREE.Mesh(missileGeometry, material);
  body.castShadow = true;
  const plume = new THREE.Mesh(plumeGeometry, plumeMaterial);
  const light = new THREE.Sprite(exhaustHalo);
  plume.position.z = light.position.z = -1.3;
  light.scale.setScalar(2.2);
  return new THREE.Group().add(body, plume, light);
}

export const updateMissiles = objectPerItem<Missile>(
  createMissile,
  (object, { x, y, z, heading }) => {
    const { userData } = object;
    const last: THREE.Vector3 = userData.last ??= new THREE.Vector3(x, y, z);
    // Its nose points the way it's really flying, up and down too.
    const flown = Math.hypot(x - last.x, z - last.z);
    if (flown > 0) {
      const dive = Math.atan2(last.y - y, flown);
      userData.dive ??= dive;
      userData.dive += (dive - userData.dive) * Math.min(1, flown / TILT_OVER);
    }
    last.set(x, y, z);
    object.position.set(x, y + 0.2, z);
    object.rotation.set(userData.dive ?? 0, heading, 0, "YXZ");
    object.children[1].scale.set(0.6, 0.6, 2.2 + Math.random() * 0.8);
    // Smoke this close would hide everything else.
    if (object.position.distanceTo(camera.position) > SMOKE_CLEARANCE) {
      leaveSmoke(object, 0.8, PALE);
    } else object.userData.smokedAt = object.position.clone();
  },
);

/** Missiles leave no smoke within this many metres of the camera. */
const SMOKE_CLEARANCE = 12;
/** Missiles tilt smoothly, over about this many metres. */
const TILT_OVER = 3;
