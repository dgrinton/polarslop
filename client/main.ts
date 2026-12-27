import type { Round, Snapshot } from "../shared/protocol.ts";
import { DT } from "../shared/sim.ts";
import { isAlive } from "../shared/world.ts";
import {
  showEffect,
  updateEffects,
  updateMines,
  updatePickups,
  updateShells,
  updateSlicks,
  updateWeapons,
} from "./effects.ts";
import { updateHud, updateStatus } from "./hud.ts";
import { onPress, readInput } from "./input.ts";
import { connect } from "./net.ts";
import { type Pose, Prediction } from "./prediction.ts";
import {
  camera,
  type CarView,
  createCarView,
  moveSun,
  render,
} from "./scene.ts";

/** How long to look at our own wreck before watching someone else. */
const WATCH_WRECK_SECONDS = 2;

let game: Prediction | null = null;
let round: Round | null = null;
let pickups: Snapshot["pickups"] = [];
let serverFull = false;
let accumulator = 0;
const views = new Map<number, CarView>();

const send = connect((message) => {
  if (message.type === "full") serverFull = true;
  else if (message.type === "welcome") {
    serverFull = false;
    game = new Prediction(message.id);
    cameraTarget = null;
  } else if (game) {
    game.receive(message, accumulator / DT);
    round = message.round;
    pickups = message.pickups;
    if (cameraTarget !== null && game.teleported.has(cameraTarget)) {
      cameraHeading = null;
    }
  }
}, () => {
  game = null;
  round = null;
  pickups = [];
});

onPress("KeyR", () => send({ type: "reset" }));
onPress("KeyE", () => send({ type: "boom" }));

let cameraTarget: number | null = null;
/** null: jump straight behind the car. */
let cameraHeading: number | null = null;
let deadSeconds = 0;

/** Follow our own car, or once it's been out for a while, one that isn't. */
function chooseCameraTarget(game: Prediction, dt: number) {
  const { me, racers } = game;
  if (!me) return;
  deadSeconds = isAlive(me) ? 0 : deadSeconds + dt;
  let target = me.id;
  if (
    cameraTarget === null ? !isAlive(me) : deadSeconds > WATCH_WRECK_SECONDS
  ) {
    const current = racers.find((r) => r.id === cameraTarget);
    const other = current && isAlive(current)
      ? current
      : racers.find(isAlive) ?? current;
    target = other?.id ?? me.id;
    deadSeconds = Math.max(deadSeconds, WATCH_WRECK_SECONDS);
  }
  if (target !== cameraTarget) cameraHeading = null;
  cameraTarget = target;
}

function updateCamera(c: Pose, dt: number) {
  cameraHeading ??= c.heading;
  cameraHeading += (c.heading - cameraHeading) * (1 - Math.exp(-6 * dt));
  const fx = Math.sin(cameraHeading);
  const fz = Math.cos(cameraHeading);
  // Stay above the sea when following a car down.
  const y = Math.max(-8, c.y);
  camera.position.set(c.x - fx * 10, 5.5 + y * 0.5, c.z - fz * 10);
  camera.lookAt(c.x + fx * 4, 1 + y * 0.7, c.z + fz * 4);
}

function updateViews(alpha: number) {
  const racers = game?.racers ?? [];
  const ids = new Set(racers.map((r) => r.id));
  for (const [id, view] of views) {
    if (ids.has(id)) continue;
    view.remove();
    views.delete(id);
  }
  for (const { id, health, weapon } of racers) {
    if (!views.has(id)) views.set(id, createCarView(id));
    views.get(id)!.update(game!.pose(id, alpha), health <= 0, weapon);
  }
  updateShells(game?.shellPositions(alpha) ?? []);
  updateSlicks(game?.world.slicks ?? []);
  updateMines(game?.world.mines ?? []);
  updatePickups(pickups);
  updateWeapons(game, alpha);
  game?.takeEffects().forEach(showEffect);
}

setInterval(() => updateStatus(game, serverFull), 250);
updateStatus(game, serverFull);

let last = performance.now();
function frame(now: number) {
  // Clamp so a backgrounded tab doesn't fast-forward when it returns.
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  accumulator += dt;
  while (accumulator >= DT) {
    const sent = game?.tick(readInput());
    if (sent) send({ type: "input", ...sent });
    accumulator -= DT;
  }

  const alpha = accumulator / DT;
  game?.smooth(dt);
  updateViews(alpha);
  updateEffects(dt);
  if (game?.me) {
    chooseCameraTarget(game, dt);
    if (game.racers.some((r) => r.id === cameraTarget)) {
      const pose = game.pose(cameraTarget!, alpha);
      updateCamera(pose, dt);
      moveSun(pose.x, pose.z);
    }
  }
  updateHud(game, round);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
