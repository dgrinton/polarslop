/**
 * For what lies on the road: shapes that follow the ground below each of their
 * points. Tilting them isn't enough in a banked bend, or over the top of a hill.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { heightNear, isIcy, surfaceAt, trackInUse } from "../shared/track.ts";

/** How high the ground is, also just past the edge of the road. */
export const groundHeight = (x: number, z: number) =>
  surfaceAt(x, z)?.y ?? heightNear(x, z);

/** Cars on the road are up to this much above it, in the middle. */
const ON_GROUND = 0.15;
/** How far up in the air a car is, for what's drawn below it to go along. */
export const heightInAir = ({ x, y, z }: THREE.Vector3Like) =>
  Math.max(0, y - groundHeight(x, z) - ON_GROUND);

/** Changes along with the shape of the ground. */
export const groundInUse = () => `${trackInUse()} ${isIcy()}`;

/**
 * Hide a marker only behind what's at least this much nearer to the camera, in
 * metres. So the road never does, even where it's drawn a bit differently.
 */
export function inFront<M extends THREE.Material>(material: M, metres: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.nearer = { value: metres };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float nearer;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 pulled = projectionMatrix * vec4(mvPosition.xyz *
          max(0.1, 1.0 - nearer / length(mvPosition.xyz)), 1.0);
        gl_Position.z = pulled.z / pulled.w * gl_Position.w;`,
      );
  };
  return material;
}

/** A flat shape to drape over the ground. It has to have points all over it. */
export function createDraped(
  shape: THREE.BufferGeometry,
  material: THREE.Material,
) {
  // Each bends in its own way.
  const geometry = shape.clone();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.addEventListener("removed", () => geometry.dispose());
  return mesh;
}

interface Lying {
  x: number;
  z: number;
  /** Above the ground. */
  height: number;
  heading?: number;
  size?: number;
}

/** Put it there, and bend it to match the ground. */
export function drape(
  mesh: THREE.Mesh,
  { x, z, height, heading = 0, size = 1 }: Lying,
) {
  const key = [x, z, height, heading, size, groundInUse()].join();
  if (mesh.userData.draped === key) return;
  mesh.userData.draped = key;
  const middle = groundHeight(x, z);
  mesh.position.set(x, middle + height, z);
  mesh.rotation.set(0, heading, 0);
  mesh.scale.set(size, 1, size);
  const places = mesh.geometry.getAttribute("position");
  const [sin, cos] = [Math.sin(heading) * size, Math.cos(heading) * size];
  for (let i = 0; i < places.count; i++) {
    const [px, pz] = [places.getX(i), places.getZ(i)];
    const y = groundHeight(x + px * cos + pz * sin, z + pz * cos - px * sin);
    places.setY(i, y - middle);
  }
  places.needsUpdate = true;
}
