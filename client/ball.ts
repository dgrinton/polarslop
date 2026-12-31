/** Iron balls rolling down the track. */
// @ts-types="@types/three"
import * as THREE from "three";
import { type Ball, BALL_RADIUS } from "../shared/ball.ts";
import { objectPerItem } from "./objects.ts";
import { ironBall, solidMaterial } from "./weapon_models.ts";

const geometry = ironBall(BALL_RADIUS);

/** They're so plain that nobody can see them turn, so they don't. */
export const updateBalls = objectPerItem<Ball>(
  () => {
    const m = new THREE.Mesh(geometry, solidMaterial);
    m.castShadow = m.receiveShadow = true;
    return m;
  },
  (object, { x, y, z }) => object.position.set(x, y + BALL_RADIUS, z),
);
