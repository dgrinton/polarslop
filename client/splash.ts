/** Splashes where cars, iron balls and Faves fall into the water, to see and hear. */
// @ts-types="@types/three"
import * as THREE from "three";
import { waterLevel } from "../shared/track.ts";
import { glow, play } from "./effects.ts";
import { shade } from "./night.ts";
import { spray } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { playSplash } from "./sound.ts";

/** Drops in the column of water, and in the crown spreading around it. */
const COLUMN = 30;
const CROWN = 40;
/** Metres per second. */
const COLUMN_UP = 17;
const CROWN_UP = 9;
const CROWN_OUT = 7;
/** Water is carried along by this much of the car's speed. */
const DRAGGED_ALONG = 0.25;
/** Foam spreads out in rings, this wide at the end, one after the other. */
const RINGS = [{ radius: 9, seconds: 1.6 }, { radius: 5.5, seconds: 2.2 }];
/** Cars have to be this far above the water before they can splash again. */
const CLEAR = 3;
/** Cars that go down further than this in a frame were moved, not falling. */
const JUMP = 5;

const FOAM = new THREE.Color(0xffffff);
const WATER = new THREE.Color(0xa9d3e6);
const ringGeometry = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);

interface Moving {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

function splash({ x, z, vx, vz }: Moving, level: number) {
  const drop = (angle: number, from: number, out: number, up: number) => {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    spray.add({
      x: x + sin * from,
      y: level,
      z: z + cos * from,
      vx: vx * DRAGGED_ALONG + sin * out,
      vy: up,
      vz: vz * DRAGGED_ALONG + cos * out,
      size: 0.5 + Math.random() * 0.9,
      color: FOAM.clone().lerp(WATER, Math.random()),
    });
  };
  const some = () => 0.4 + Math.random() * 0.6;
  const anywhere = () => Math.random() * 2 * Math.PI;
  for (let i = 0; i < COLUMN; i++) {
    drop(anywhere(), Math.random(), Math.random() * 1.5, COLUMN_UP * some());
  }
  for (let i = 0; i < CROWN; i++) {
    drop(anywhere(), 1.5, CROWN_OUT * some(), CROWN_UP * some());
  }

  RINGS.forEach(({ radius, seconds }, i) => {
    const material = glow(0xe4f3fa, 0.7);
    material.color.multiplyScalar(shade.value);
    const ring = new THREE.Mesh(ringGeometry, material);
    ring.position.set(x, level + 0.1 + i * 0.05, z);
    play(ring, material, seconds, (t) => {
      ring.scale.setScalar(1.5 + (radius - 1.5) * (1 - (1 - t) ** 2));
      material.opacity = 0.7 * (1 - t);
    });
  });
}

/** Heights of the cars and other things that are yet to splash, a frame ago. */
let falling = new Map<number, number>();

export function emitSplashes(game: Prediction | null, alpha: number) {
  const before = falling;
  falling = new Map();
  const level = waterLevel();
  // There's none to fall into anywhere else.
  if (level === null) return;
  const others = game?.inFlight(
    [...game.world.balls, ...game.world.faves],
    alpha,
  ) ?? [];
  const things = [
    ...(game?.racers ?? []).map(({ id, car }) => ({
      ...{ id, vx: car.vx, vz: car.vz },
      at: game!.pose(id, alpha),
    })),
    // Below zero, so as not to be mixed up with cars.
    ...others.map((b) => ({ id: -1 - b.id, vx: b.vx, vz: b.vz, at: b })),
  ];
  for (const { id, vx, vz, at: { x, y, z } } of things) {
    const last = before.get(id);
    // Corrections can lift a car back out, which mustn't make it splash twice.
    if (y > level && (last !== undefined || y > level + CLEAR)) {
      falling.set(id, y);
    } else if (last !== undefined && last - y < JUMP) {
      splash({ x, z, vx, vz }, level);
      playSplash({ x, y: level, z });
    }
  }
}
