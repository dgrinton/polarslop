/** The fuse on a car that's a bomb. For its sparks, see fuse_sparks.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import { FUSE_TICKS } from "../shared/bomb.ts";
import { DT } from "../shared/sim.ts";
import { part } from "./car_parts.ts";

/** What the whole car turns into. */
export const BOMB_COLOR = 0x060607;
/** The last bit of it doesn't burn away, so there's always something to see. */
const STUMP = 0.35;
const SEGMENTS = 40;
const SIDES = 8;
/** Out of the boot, from the ground under the middle of the car. */
const CURVE = new THREE.CatmullRomCurve3(
  [
    [0, 0.8, -1.3],
    [0, 1.2, -1.34],
    [0.05, 1.55, -1.48],
    [0, 1.85, -1.7],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
);

const leftOf = (fuse: number) => STUMP + (1 - STUMP) * fuse / FUSE_TICKS;
/** Where it's burning, for spotOn. */
export const tipOf = (fuse: number) => CURVE.getPointAt(leftOf(fuse));

/** How brightly the car glows, from 0 to 1: it flashes faster and faster. */
export function alarmOf(fuse: number) {
  const flashes = 5 * Math.log(fuse * DT + 1);
  return 0.7 * Math.max(0, Math.cos(2 * Math.PI * flashes)) ** 3;
}

const rope = new THREE.MeshStandardMaterial({ color: 0xd9c08a, roughness: 1 });
const capMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.5,
  metalness: 0.4,
});
const cap = part(
  new THREE.CylinderGeometry(0.18, 0.21, 0.24, 20),
  0x3a3d44,
  [0, 0.95, -1.3],
);
const ember = new THREE.SphereGeometry(0.08, 12, 8);
const emberMaterial = new THREE.MeshBasicMaterial({ color: 0xffd070 });

export function createFuse() {
  const root = new THREE.Group();
  // Each has its own, as they burn down one by one.
  const geometry = new THREE.TubeGeometry(CURVE, SEGMENTS, 0.04, SIDES);
  const string = new THREE.Mesh(geometry, rope);
  const tip = new THREE.Mesh(ember, emberMaterial);
  root.add(new THREE.Mesh(cap, capMaterial), string, tip);
  for (const m of root.children) m.castShadow = m !== tip;
  root.visible = false;
  return {
    root,
    /** Ticks left, or 0 to hide it. */
    update(fuse: number) {
      root.visible = fuse > 0;
      if (fuse === 0) return;
      geometry.setDrawRange(0, Math.ceil(leftOf(fuse) * SEGMENTS) * SIDES * 6);
      tip.position.copy(tipOf(fuse));
      tip.scale.setScalar(0.8 + Math.random() * 0.5);
    },
    dispose: () => geometry.dispose(),
  };
}

/** To get the graphics card ready. */
export function createFuseSample() {
  const { root, update } = createFuse();
  update(FUSE_TICKS);
  return root;
}
