import type { Round, Snapshot } from "../shared/protocol.ts";
import { DT } from "../shared/sim.ts";
import {
  showEffect,
  updateEffects,
  updateMarker,
  updateMines,
  updatePickups,
  updateShells,
  updateSlicks,
  updateWeapons,
} from "./effects.ts";
import { resetCamera, updateCamera } from "./camera.ts";
import { updateHud, updateStatus } from "./hud.ts";
import { onPress, readInput } from "./input.ts";
import { connect } from "./net.ts";
import { Prediction } from "./prediction.ts";
import { type CarView, createCarView, render } from "./scene.ts";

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
    resetCamera();
  } else if (game) {
    game.receive(message, accumulator / DT);
    round = message.round;
    pickups = message.pickups;
  }
}, () => {
  game = null;
  round = null;
  pickups = [];
});

onPress("KeyR", () => send({ type: "reset" }));
onPress("KeyE", () => send({ type: "boom" }));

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
  updateMarker(game, alpha);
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
  if (game) {
    updateCamera(game, alpha, dt);
    // Once the camera has seen who jumped, forget it.
    game.teleported.clear();
  }
  updateHud(game, round, alpha);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
