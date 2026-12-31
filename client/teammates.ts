/**
 * Coloured pads on the road under our team mates, so that we know who not to
 * hit. That includes ourselves, if several of us share the screen. Everyone only sees those of their own team. Unlike a mortar's target,
 * which is made of rings and spins, they're filled in, and turn with the cars.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { CAR_LENGTH, CAR_WIDTH } from "../shared/body.ts";
import { hasFallen } from "../shared/sim.ts";
import { areFriends, isAlive } from "../shared/world.ts";
import { TEAM_NAMES, teamColor } from "./colors.ts";
import { glow } from "./effects.ts";
import { objectPerItem } from "./objects.ts";
import type { Pose, Prediction } from "./prediction.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** How far they stick out from under a car of the usual size, in metres. */
const GAP = 0.6;
/** How thick the white edge around them is. */
const EDGE = 0.12;
/** Above the road, but below the target of a mortar. */
const HEIGHT = 0.06;

/** A rectangle with round corners, this far outside a car. */
function around<P extends THREE.Path>(path: P, gap: number) {
  const x = CAR_WIDTH / 2 + gap, y = CAR_LENGTH / 2 + gap;
  const r = 0.5 + gap;
  path.moveTo(x, r - y);
  path.absarc(x - r, y - r, r, 0, Math.PI / 2);
  path.absarc(r - x, y - r, r, Math.PI / 2, Math.PI);
  path.absarc(r - x, r - y, r, Math.PI, 1.5 * Math.PI);
  path.absarc(x - r, r - y, r, 1.5 * Math.PI, 2 * Math.PI);
  return path;
}

function flat(outside: number, inside?: number) {
  const shape = around(new THREE.Shape(), outside);
  if (inside !== undefined) shape.holes.push(around(new THREE.Path(), inside));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

const padGeometry = flat(GAP);
const edgeGeometry = flat(GAP + EDGE, GAP);
const padMaterials = TEAM_NAMES.map((_, team) => {
  const material = glow(0xffffff, 0.6);
  material.color.set(teamColor(team));
  return material;
});
const edgeMaterial = glow(0xffffff, 0.9);

function createPad() {
  const pad = new THREE.Group().add(
    new THREE.Mesh(padGeometry, padMaterials[0]),
    new THREE.Mesh(edgeGeometry, edgeMaterial),
  );
  pad.traverse((o) => o.layers.set(NOT_REFLECTED));
  return pad;
}

const updatePads = objectPerItem<Pose & { id: number; team: number }>(
  createPad,
  (object, { x, y, z, heading, size, team }) => {
    (object.children[0] as THREE.Mesh).material = padMaterials[team];
    object.position.set(x, Math.max(0, y) + HEIGHT, z);
    object.rotation.y = heading;
    object.scale.set(size, 1, size);
  },
);

export function updateTeammates(game: Prediction | null, alpha: number) {
  const { racers = [], locals = [] } = game ?? {};
  const mates = racers.filter((r) =>
    locals.some((l) => l !== r && areFriends(l, r)) && isAlive(r) &&
    !hasFallen(r.car)
  );
  updatePads(
    mates.map(({ id, team }) => ({
      ...game!.pose(id, alpha),
      id,
      team: team!,
    })),
  );
}
