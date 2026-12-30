// @ts-types="@types/three"
import * as THREE from "three";
import { scene } from "./scene.ts";

/**
 * Keeps one object in the scene per item: creates, updates, and removes them.
 * Geometry and materials are expected to be shared, so aren't disposed of.
 */
export function objectPerItem<T extends { id: number }>(
  create: () => THREE.Object3D,
  update: (object: THREE.Object3D, item: T) => void,
) {
  const objects = new Map<number, THREE.Object3D>();
  return (items: T[]) => {
    const ids = new Set(items.map((i) => i.id));
    for (const [id, object] of objects) {
      if (ids.has(id)) continue;
      scene.remove(object);
      objects.delete(id);
    }
    for (const item of items) {
      let object = objects.get(item.id);
      if (!object) {
        object = create();
        objects.set(item.id, object);
        scene.add(object);
      }
      update(object, item);
    }
  };
}
