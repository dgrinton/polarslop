/** What the rotors of quadcopters do, and the air they blow. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  CENTRE_HEIGHT,
  cross,
  plus,
  spotOn,
  type Vec,
} from "../shared/body.ts";
import { isLaunched, planFlight } from "../shared/quadcopter.ts";
import { ROTORS } from "../shared/weapons.ts";
import type { Racer } from "../shared/world.ts";
import { gust, Pacer, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { ROTOR_RADIUS } from "./weapon_models.ts";

/** Puffs per second from each rotor that's pushing. */
const RATE = 90;
/** How many more while they launch the car. */
const LAUNCH_RATE = 3;
/** Metres per second. */
const SPEED = 14;
const COLOR = new THREE.Color(0xf4fbff);

const pacer = new Pacer();

const isRising = (racer: Racer) => isLaunched(racer) && racer.car.vy > 0;

/** Which way each of the ROTORS pushes, or null while they only idle. */
function rotorPushes(
  game: Prediction,
  racer: Racer,
  pose: ReturnType<Prediction["pose"]>,
): Vec[] | null {
  // Straight up, for as long as it rises.
  if (isRising(racer)) return ROTORS.map(() => [0, 1, 0]);
  const flight = planFlight(game.world, racer);
  if (!flight) return null;
  const { turn, push } = flight;
  const middle = pose.y + CENTRE_HEIGHT * pose.size;
  return ROTORS.map((spot) => {
    const { x, y, z } = spotOn(pose, spot);
    // Pushing here turns it that way.
    const turning: Vec = turn
      ? cross(turn, [x - pose.x, y - middle, z - pose.z])
      : [0, 0, 0];
    return plus(turning, push ?? [0, 0, 0]);
  });
}

/** Blow air the other way from where the rotors push. */
export function emitDownwash(game: Prediction, alpha: number, dt: number) {
  for (const racer of game.racers) {
    const { car, id } = racer;
    const pose = game.pose(id, alpha);
    const rate = RATE * (isRising(racer) ? LAUNCH_RATE : 1);
    rotorPushes(game, racer, pose)?.forEach((push, i) => {
      const strength = Math.hypot(...push);
      if (strength < 1e-6) return;
      const [wx, wy, wz] = push.map((v) => -v / strength * SPEED);
      const due = pacer.due(id * ROTORS.length + i, rate * dt);
      for (let n = 0; n < due; n++) {
        const angle = Math.random() * 2 * Math.PI;
        const out = Math.sqrt(Math.random()) * ROTOR_RADIUS;
        const from = spotOn(pose, {
          x: ROTORS[i].x + Math.sin(angle) * out,
          y: ROTORS[i].y,
          z: ROTORS[i].z + Math.cos(angle) * out,
        });
        // Some left earlier in this frame.
        const since = Math.random() * dt;
        gust.add({
          x: from.x + wx * since,
          y: from.y + wy * since,
          z: from.z + wz * since,
          vx: car.vx + wx + spread(2),
          vy: car.vy + wy + spread(2),
          vz: car.vz + wz + spread(2),
          size: (0.7 + Math.random() * 0.6) * pose.size,
          color: COLOR,
        });
      }
    });
  }
}
