import type {
  ClientMessage,
  Round,
  ServerMessage,
  Snapshot,
} from "../shared/protocol.ts";
import { USUAL_DIFFICULTY } from "../shared/protocol.ts";
import type { Rounds } from "../shared/scoring.ts";
import { updateMenuPad } from "./menu_pad.ts";
import { isLaunched, planFlight } from "../shared/quadcopter.ts";
import { WEAPON_NAMES } from "../shared/weapons.ts";
import { DT, IDLE, type Input } from "../shared/sim.ts";
import { isOn, useTrack } from "../shared/track.ts";
import { isAlive, type Racer } from "../shared/world.ts";
import {
  showEffect,
  updateEffects,
  updateMarker,
  updateMines,
  updatePickups,
  updateWeapons,
} from "./effects.ts";
import { updateColors } from "./colors.ts";
import { Demo, NOBODY } from "./demo.ts";
import { Devices } from "./devices.ts";
import { updateCones } from "./cones.ts";
import { updateDebris } from "./debris.ts";
import { updateGiants } from "./giants.ts";
import { updateTokyo } from "./tokyo.ts";
import { updateBalls } from "./ball.ts";
import { groundInUse } from "./drape.ts";
import { emitFuses } from "./fuse_sparks.ts";
import { updateFaves } from "./fave.ts";
import "./ice.ts";
import { updateSnakes } from "./snake.ts";
import { updateTeammates } from "./teammates.ts";
import { updateSnow } from "./snow.ts";
import { updateCrowd } from "./stadium.ts";
import { updateSpeedLines } from "./speed_lines.ts";
import { emitPowder, showBanks } from "./banks.ts";
import { emitBurning } from "./burning.ts";
import { emitGrinding } from "./grinding.ts";
import { updateBurns, updateScorches, updateSlicks } from "./marks.ts";
import { updateParticles } from "./particles.ts";
import { updateMissiles, updateShells } from "./projectiles.ts";
import { updateLaserCannons } from "./laser.ts";
import { updateSparks } from "./sparks.ts";
import { resetCamera, showAround, updateCamera } from "./camera.ts";
import { updateHud, updateStatus } from "./hud.ts";
import { onPress, readControls } from "./input.ts";
import { connectedPads } from "./gamepad.ts";
import { updateHelicopter } from "./helicopter.ts";
import { Inbox } from "./inbox.ts";
import { updateLights } from "./lights.ts";
import { showLaps } from "./laps.ts";
import { arriveAt } from "./leftovers.ts";
import { enableLobby, type Options, updateLobby } from "./lobby.ts";
import { flip, setMirrored } from "./mirror.ts";
import { showTrack } from "./mountain.ts";
import { updateLamps } from "./lamps.ts";
import { setNight } from "./night.ts";
import { updateNames } from "./names.ts";
import { connect } from "./net.ts";
import { countFrame, countUpdate } from "./performance.ts";
import { Prediction } from "./prediction.ts";
import { Sharpness } from "./sharpness.ts";
import { aimWith, setMouseUser, updateReticles } from "./reticle.ts";
import {
  type CarView,
  createCarView,
  fullHeight,
  placeStartLine,
  render,
  setSharpness,
} from "./scene.ts";
import { rememberedSettings, settingsOf, setUp } from "./settings.ts";
import { showRoom, start } from "./start.ts";
import { showWalls } from "./wharf_models.ts";
import { emitSplashes } from "./splash.ts";
import { emitDownwash } from "./quadcopter.ts";
import { updateMusic, updateSound } from "./sound.ts";
import { emitDamageSmoke } from "./smoke.ts";
import { updateTrails } from "./trails.ts";
import { warmUp } from "./warm_up.ts";
import { emitWheelspin } from "./wheelspin.ts";
import { updateWrecks } from "./wrecks.ts";

let game: Prediction | null = null;
/** The game in our room. It's the one above too, unless we watch the bots. */
let ours: Prediction | null = null;
/** The last we heard of it. */
let latest: Snapshot | null = null;
/** What arrived since the last frame. */
const inbox = new Inbox();
/** The bots that we watch, while our room is in the lobby. */
let demo: Demo | null = null;
let round: Round | null = null;
let pickups: Snapshot["pickups"] = [];
let full: "room" | "server" | null = null;
let room = "";
let isPrivate = false;
let host = -1;
let teams: number[] = [];
let goal = 0;
let options: Options = {
  endWalls: false,
  difficulty: USUAL_DIFFICULTY,
  banned: [],
};
let rounds: Rounds = { number: 0, suddenDeath: 0 };
/** We only just joined. */
let isNew = false;
let debug = false;
let paused = false;
const devices = new Devices();
/** How many play along here. They come back with us if the connection drops. */
let guests = 0;
const debugEl = document.getElementById("debug")!;
let accumulator = 0;
const views = new Map<number, CarView>();

/** Does nothing until we've connected. */
let send: (message: ClientMessage) => void = () => {};

function receive(message: ServerMessage) {
  if (message.type === "full") full = message.what;
  else if (message.type === "welcome") {
    full = null;
    room = message.room;
    isPrivate = message.private;
    showRoom(room, isPrivate);
    debug = message.debug;
    debugEl.hidden = !debug;
    ours = new Prediction(message.id);
    latest = null;
    inbox.clear();
    if (!demo) {
      game = ours;
      resetCamera();
    }
    isNew = true;
    for (let i = 0; i < guests; i++) send({ type: "addGuest" });
  } else if (ours) {
    countUpdate();
    inbox.add(message);
  }
}

/** Once per frame, however many snapshots there were. */
function catchUp() {
  const snapshot = inbox.take();
  if (!snapshot || !ours) return;
  latest = snapshot;
  // They've started without us.
  if (demo && snapshot.round.phase !== "lobby") stopWatching();
  if (!demo) {
    ours.receive(snapshot, accumulator / DT);
    show(snapshot);
  }
  if (isNew) setUpRoom(snapshot);
  isNew = false;
}

/** If we opened this room, rather than joined someone's, set it up as before. */
function setUpRoom({ round, host, world }: Snapshot) {
  const isOurs = round.phase === "lobby" && host === ours?.id &&
    world.racers.every((r) => r.isBot || r.id === host || r.owner === host);
  const settings = isOurs && rememberedSettings();
  if (!settings) return;
  const bots = world.racers.filter((r) => r.isBot).map((r) => r.id);
  setUp(settings, bots).forEach(send);
}

/** Everything in a snapshot besides the cars and what they fire. */
function show(snapshot: Snapshot) {
  ({ round, pickups, host, teams, goal, rounds, paused } = snapshot);
  options = snapshot;
  showLaps(snapshot);
  shareDevices();
  setMirrored(snapshot.mirror);
  setNight(snapshot.night);
  // First, as all the rest depends on it.
  useTrack(snapshot.world.track, snapshot.world.icy);
  // The bots that we watch are somewhere else, even on the same track.
  arriveAt(`${demo ? "demo" : `room ${room}`} ${groundInUse()}`);
  showTrack(snapshot.world.track);
  placeStartLine(snapshot.start);
  showWalls(snapshot.world.walls);
  showBanks(snapshot.world.walls);
}

/** Between everyone who plays on this computer. */
function shareDevices() {
  if (!game?.me && !demo) return;
  const [me = NOBODY, ...others] = game?.locals.map((r) => r.id) ?? [];
  // Ours are still in the lobby.
  if (!demo) guests = others.length;
  devices.update(me, others, connectedPads());
  setMouseUser(devices.mouseUser);
}

function disconnected() {
  ours = latest = null;
  inbox.clear();
  // The bots don't need the server.
  if (!demo) clearGame();
}

function clearGame() {
  game = null;
  round = null;
  pickups = [];
  paused = false;
  showLaps(null);
}

/** Let the bots play by the settings of our room, which stays in the lobby. */
function watch() {
  if (demo || latest?.round.phase !== "lobby") return;
  demo = new Demo(settingsOf(latest));
  game = demo.view;
  document.body.classList.add("demo");
  resetCamera();
}

function stopWatching() {
  if (!demo) return;
  demo = null;
  document.body.classList.remove("demo");
  clearGame();
  resetCamera();
  // Otherwise we're waiting for the connection to come back.
  if (!ours || !latest) return;
  game = ours;
  game.receive(latest, 0);
  show(latest);
}
document.getElementById("watch")!.addEventListener("click", watch);
const leaveDemoEl = document.getElementById("leave-demo")!;
leaveDemoEl.addEventListener("click", stopWatching);
onlyClick(leaveDemoEl);

let started = false;
start((choices) => {
  started = true;
  ({ room, isPrivate } = choices);
  // If the connection drops, go back to the same room.
  const hello = () => ({
    type: "join" as const,
    name: choices.name,
    room,
    private: isPrivate,
  });
  send = connect(hello, receive, disconnected);
  enableLobby(send);
});

/** A button over the game: it doesn't fire too, or take the keyboard focus. */
function onlyClick(button: HTMLElement) {
  button.addEventListener("pointerdown", (e) => e.stopPropagation());
  button.addEventListener("mousedown", (e) => e.preventDefault());
}

/** A debug action, with both a key and a button on the screen. */
function debugAction(
  key: string,
  id: string,
  type: "reset" | "kill" | "missile",
) {
  onPress(key, () => debug && send({ type }));
  const button = document.getElementById(id)!;
  onlyClick(button);
  button.addEventListener("click", () => send({ type }));
}
debugAction("KeyR", "reset", "reset");
debugAction("KeyK", "kill", "kill");
debugAction("KeyM", "missile", "missile");
/** The top row of the keyboard, from 1. */
const WEAPON_KEYS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `Digit${n}`),
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
];
WEAPON_NAMES.forEach((weapon, i) =>
  onPress(WEAPON_KEYS[i], () => debug && send({ type: "weapon", weapon }))
);
onPress("KeyE", () => debug && send({ type: "boom" }));

const isStopped = () => round?.phase === "lobby" || round?.phase === "finished";

/** Of whoever is watching the bots. */
function watcherInput(game: Prediction) {
  if (isStopped()) return { ...IDLE };
  return aimWith(NOBODY, readControls(devices.handsOf(NOBODY)), game, 1);
}

function inputOf(racer: Racer, game: Prediction): Input {
  if (isStopped()) return { ...IDLE };
  const controls = readControls(devices.handsOf(racer.id));
  if (!isAlive(racer)) return aimWith(racer.id, controls, game, 1);
  const { throttle, right, handbrake, fire } = controls;
  return { throttle, steer: -flip(right), handbrake, fire, aim: null };
}

function updateViews(alpha: number, dt: number) {
  const racers = game?.racers ?? [];
  updateColors(racers);
  const ids = new Set(racers.map((r) => r.id));
  for (const [id, view] of views) {
    if (ids.has(id)) continue;
    view.remove();
    views.delete(id);
  }
  for (const racer of racers) {
    const { id } = racer;
    if (!views.has(id)) views.set(id, createCarView(id));
    const isFlying = isLaunched(racer) ||
      !!planFlight(game!.world, racer);
    views.get(id)!.update(game!.pose(id, alpha), racer, isFlying, dt);
  }
  updateShells(game?.inFlight(game.world.shells, alpha) ?? []);
  updateSlicks(game?.world.slicks ?? []);
  updateMines(game?.world.mines ?? []);
  updateMissiles(game?.inFlight(game.world.missiles, alpha) ?? []);
  updateFaves(game, alpha, dt);
  updateSnakes(game, alpha);
  updateBalls(game?.inFlight(game.world.balls, alpha) ?? []);
  emitFuses(game, alpha, dt);
  updatePickups(pickups);
  updateWeapons(game, alpha);
  updateMarker(game, alpha);
  updateTeammates(game, alpha);
}

const showStatus = () => updateStatus(game, room, full, teams, goal, rounds);
setInterval(showStatus, 250);
showStatus();

warmUp(render);

const sharpness = new Sharpness();
/** How long our code took for the last frame, in milliseconds. */
let lastCode = 0;

let last = performance.now();
function frame(now: number) {
  const began = performance.now();
  catchUp();
  // Clamp so a backgrounded tab doesn't fast-forward when it returns.
  const elapsed = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  updateMenuPad(elapsed);
  // Then everything stays right where it is.
  const dt = paused ? 0 : elapsed;
  accumulator += dt;
  while (accumulator >= DT) {
    if (demo) show(demo.tick(watcherInput(demo.view)));
    else {
      const [me, ...others] = game?.locals ?? [];
      const sent = me && game!.tick(
        inputOf(me, game!),
        others.map((r) => ({ id: r.id, input: inputOf(r, game!) })),
      );
      if (sent) send({ type: "input", ...sent });
    }
    accumulator -= DT;
  }

  const alpha = accumulator / DT;
  game?.smooth(elapsed);
  updateViews(alpha, dt);
  const effects = game?.takeEffects() ?? [];
  effects.forEach(showEffect);
  updateLaserCannons(game, effects, alpha, dt);
  updateEffects(dt);
  updateScorches(dt);
  updateBurns(dt);
  updateDebris(game, dt);
  updateCones(game, effects, dt);
  updateTokyo(dt);
  updateGiants(dt);
  if (game) {
    emitDamageSmoke(game, alpha, dt);
    emitWheelspin(game, alpha, dt);
    emitPowder(game, alpha, dt);
    emitDownwash(game, alpha, dt);
  }
  emitBurning(game, alpha, dt);
  if (game) emitGrinding(game, alpha, dt);
  updateSparks(dt);
  emitSplashes(game, alpha);
  updateTrails(game, alpha, dt);
  updateParticles(dt);
  updateLobby(
    game,
    round,
    room,
    host,
    teams,
    goal,
    rounds,
    options,
    devices,
  );
  const isInMenus = !started || round?.phase === "lobby";
  updateWrecks(isInMenus && isOn("wharf"), dt);
  const helicopter = updateHelicopter(
    isInMenus && isOn("wharf"),
    now / 1000,
  );
  if (isInMenus) {
    resetCamera();
    showAround(now / 1000);
    game?.teleported.clear();
  } else if (game) {
    updateCamera(game, alpha, dt);
    // Once the camera has seen who jumped, forget it.
    game.teleported.clear();
  }
  updateLights(game, alpha, dt);
  updateLamps();
  updateSnow(dt);
  updateCrowd(dt);
  updateSpeedLines(game, dt);
  updateNames(game, alpha, dt);
  // Not before the camera has moved, or they'd trail behind the cars, by more in
  // some frames than in others.
  const hasResults = round?.phase === "over" || round?.phase === "finished";
  updateReticles(hasResults ? null : game, alpha);
  updateSound(game, effects, alpha, helicopter, paused);
  updateMusic({
    round,
    rounds,
    racers: game?.racers ?? [],
    missiles: game?.world.missiles ?? [],
    teams,
    goal,
    ours: game?.locals ?? [],
  });
  updateHud(game, round, alpha, teams, goal, rounds, paused);
  setSharpness(sharpness.next(now, lastCode, fullHeight()));
  render();
  countFrame(now, began, game);
  lastCode = performance.now() - began;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
