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
import { createDraped, drape, heightInAir, inFront } from "./drape.ts";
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
/** See inFront. Not by much, or they'd cover the wheels. */
const IN_FRONT = 0.12;
/** Points around each, and rings of them from the middle to the edge. */
const POINTS = 56;
const RINGS = 4;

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

const outline = (gap: number) =>
  around(new THREE.Path(), gap).closePath().getSpacedPoints(POINTS);

/** Between two outlines, with more in between: each has its own gap and size. */
function band(outlines: { gap: number; size: number }[]) {
  const places = outlines.flatMap(({ gap, size }) =>
    outline(gap).flatMap(({ x, y }) => [x * size, 0, y * size])
  );
  const faces: number[] = [];
  const row = POINTS + 1;
  for (let ring = 1; ring < outlines.length; ring++) {
    for (let i = 0; i < POINTS; i++) {
      const [a, b] = [(ring - 1) * row + i, ring * row + i];
      faces.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(places, 3))
    .setIndex(faces);
}

const padGeometry = band(
  Array.from({ length: RINGS + 1 }, (_, i) => ({ gap: GAP, size: i / RINGS })),
);
const edgeGeometry = band(
  [GAP, GAP + EDGE].map((gap) => ({ gap, size: 1 })),
);
const padMaterials = TEAM_NAMES.map((_, team) => {
  const material = inFront(glow(0xffffff, 0.6), IN_FRONT);
  material.color.set(teamColor(team));
  return material;
});
const edgeMaterial = inFront(glow(0xffffff, 0.9), IN_FRONT);

function createPad() {
  const pad = new THREE.Group().add(
    createDraped(padGeometry, padMaterials[0]),
    createDraped(edgeGeometry, edgeMaterial),
  );
  pad.traverse((o) => o.layers.set(NOT_REFLECTED));
  // Only the whole pad is ever removed.
  pad.addEventListener("removed", () => pad.clear());
  return pad;
}

const updatePads = objectPerItem<Pose & { id: number; team: number }>(
  createPad,
  (object, { x, y, z, heading, size, team }) => {
    const [pad, edge] = object.children as THREE.Mesh[];
    pad.material = padMaterials[team];
    const height = HEIGHT + heightInAir({ x, y, z });
    for (const mesh of [pad, edge]) {
      drape(mesh, { x, z, heading, size, height });
    }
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
