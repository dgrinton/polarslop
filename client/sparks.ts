/** Sparks and shotgun pellets: bright streaks that fall and bounce. */
// @ts-types="@types/three"
import * as THREE from "three";
import { surfaceAt } from "../shared/track.ts";
import { onLeave } from "./leftovers.ts";
import { scene } from "./scene.ts";

const MOST = 900;
const GRAVITY = 16;
const BOUNCE = 0.45;
/** Streaks are as long as they move in this many seconds. */
const STREAK_SECONDS = 0.035;
const WIDTH = 0.045;

const HOT = new THREE.Color(0xfff2b0);
const WHITE = new THREE.Color(0xffffff);
const COOL = new THREE.Color(0xff5a10);

interface Spark {
  at: THREE.Vector3;
  speed: THREE.Vector3;
  age: number;
  seconds: number;
  /** What it turns into, from white. Orange if left out. */
  color?: THREE.Color;
}
let sparks: Spark[] = [];
onLeave(() => sparks = []);

const mesh = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshBasicMaterial(),
  MOST,
);
mesh.count = 0;
// The shader needs it from the start, or it would have to be compiled again.
mesh.setColorAt(0, new THREE.Color());
mesh.frustumCulled = false;
scene.add(mesh);

export function addSpark(
  at: THREE.Vector3Like,
  speed: THREE.Vector3Like,
  seconds: number,
  color?: THREE.Color,
) {
  if (sparks.length >= MOST) return;
  sparks.push({
    at: new THREE.Vector3().copy(at),
    speed: new THREE.Vector3().copy(speed),
    age: 0,
    seconds,
    color,
  });
}

/** Throw some out in all directions, but more up than down. */
export function burst(
  at: THREE.Vector3Like,
  count: number,
  speed: number,
  color?: THREE.Color,
) {
  for (let i = 0; i < count; i++) {
    const way = new THREE.Vector3().randomDirection();
    way.y = Math.abs(way.y) * 1.2 - 0.1;
    way.multiplyScalar(speed * (0.35 + Math.random() * 0.65));
    addSpark(at, way, 0.25 + Math.random() * 0.55, color);
  }
}

const object = new THREE.Object3D();
const ahead = new THREE.Vector3();
const color = new THREE.Color();

export function updateSparks(dt: number) {
  for (const s of sparks) {
    s.age += dt;
    s.speed.y -= GRAVITY * dt;
    s.at.addScaledVector(s.speed, dt);
    const ground = surfaceAt(s.at.x, s.at.z);
    // Those that are further below have gone over the edge.
    if (ground && s.speed.y < 0 && s.at.y < ground.y && s.at.y > ground.y - 1) {
      s.at.y = ground.y;
      s.speed.multiplyScalar(0.7);
      s.speed.y *= -BOUNCE;
    }
  }
  sparks = sparks.filter((s) => s.age < s.seconds);
  mesh.count = sparks.length;
  sparks.forEach((s, i) => {
    const t = s.age / s.seconds;
    const width = WIDTH * (1 - t * t);
    object.position.copy(s.at);
    object.lookAt(ahead.copy(s.at).add(s.speed));
    object.scale.set(
      width,
      width,
      Math.max(width, s.speed.length() * STREAK_SECONDS),
    );
    object.updateMatrix();
    mesh.setMatrixAt(i, object.matrix);
    mesh.setColorAt(
      i,
      color.copy(s.color ? WHITE : HOT).lerp(s.color ?? COOL, t),
    );
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
