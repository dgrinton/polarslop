/**
 * Targeting reticles of knocked-out players, and of whoever is watching the bots,
 * drawn flat on the screen. Those of
 * the players on this computer are moved by the mouse, a finger, the driving
 * keys or a controller's stick. They're sent as an offset from the nearest car, so that others see it over the same
 * car whatever their delay or the shape of their window.
 */
import { hasMissile, LOCK_RADIUS, LOCK_TICKS } from "../shared/missiles.ts";
import { type Aim, DT, type Input } from "../shared/sim.ts";
import { isAlive, type Racer, type Watcher } from "../shared/world.ts";
import { onScreen } from "./camera.ts";
import type { Controls } from "./input.ts";
import type { Prediction } from "./prediction.ts";
import { cssColor } from "./colors.ts";

/** Half screens per second, when moved by keys or a stick. */
const SPEED = 1.2;
const LIMIT = 0.95;
/** Aim at the middle of a car, not the road beneath it. */
const CAR_MIDDLE = 0.6;
const LOCKED_COLOR = "#ff2020";
const WATCHER_COLOR = "#ffffff";
/**
 * In half screen heights. Smaller than LOCK_RADIUS, so locking on is more
 * forgiving than it looks.
 */
const RADIUS = LOCK_RADIUS / 2;

/** Of our own players, from -1 to 1 across the screen and up it. */
const positions = new Map<number, { x: number; y: number }>();

function positionOf(id: number) {
  let position = positions.get(id);
  if (!position) positions.set(id, position = { x: 0, y: 0 });
  return position;
}

/** Who the mouse, or a finger, aims for. */
let mouseUser: number | undefined;
export function setMouseUser(id: number | undefined) {
  mouseUser = id;
}

const clamp = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));

/** A finger would hide what it points at, so dragging anywhere will do. */
let finger: { id: number; x: number; y: number } | null = null;
/** So that it reaches everywhere without lifting the finger. */
const DRAG_SPEED = 1.6;

addEventListener("pointerdown", (e) => {
  // Not on a button.
  if (e.pointerType !== "touch" || !(e.target instanceof HTMLCanvasElement)) {
    return;
  }
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
addEventListener("pointermove", (e) => {
  if (mouseUser === undefined) return;
  const position = positionOf(mouseUser);
  if (e.pointerType === "touch") {
    if (finger?.id !== e.pointerId) return;
    const { x, y } = finger;
    position.x = clamp(
      position.x + (e.clientX - x) / innerWidth * 2 * DRAG_SPEED,
    );
    position.y = clamp(
      position.y - (e.clientY - y) / innerHeight * 2 * DRAG_SPEED,
    );
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
    return;
  }
  position.x = clamp(e.clientX / innerWidth * 2 - 1);
  position.y = clamp(1 - e.clientY / innerHeight * 2);
});

/** Move one of our players' reticle for a tick. */
export function aimWith(
  id: number,
  { right, up, fire }: Controls,
  game: Prediction,
  alpha: number,
): Input {
  const position = positionOf(id);
  position.x = clamp(position.x + right * SPEED * DT);
  position.y = clamp(position.y + up * SPEED * DT);
  return {
    throttle: 0,
    steer: 0,
    handbrake: false,
    fire,
    aim: nearestCar(id, game, alpha),
  };
}

/** Its place, in half screen heights from the middle. */
function placeOfOurs(id: number): Place {
  const { x, y } = positionOf(id);
  return { right: x * innerWidth / innerHeight, up: y };
}

function carOnScreen(game: Prediction, id: number, alpha: number) {
  const { x, y, z } = game.pose(id, alpha);
  return onScreen({ x, y: y + CAR_MIDDLE, z });
}

function nearestCar(id: number, game: Prediction, alpha: number): Aim | null {
  const { right, up } = placeOfOurs(id);
  let best: Aim | null = null;
  let nearest = Infinity;
  for (const r of game.racers) {
    const car = isAlive(r) && carOnScreen(game, r.id, alpha);
    if (!car) continue;
    const aim = { car: r.id, right: right - car.right, up: up - car.up };
    const distance = Math.hypot(aim.right, aim.up);
    if (distance < nearest) [best, nearest] = [aim, distance];
  }
  return best;
}

const container = document.getElementById("reticles")!;
const views = new Map<string, SVGSVGElement>();

/** Four corners, turning round a car that a missile is after. */
const TARGETED = `<g><path d="M-0.9 -0.45V-0.9H-0.45M0.45 -0.9H0.9V-0.45
  M0.9 0.45V0.9H0.45M-0.45 0.9H-0.9V0.45" /></g>`;
const TARGETED_SPIN = 90; // degrees per second
const AIMING = `<circle r="1" /><circle />
  <path d="M0 -1.3V-0.75M0 1.3V0.75M-1.3 0H-0.75M1.3 0H0.75" />`;

export function updateReticles(game: Prediction | null, alpha: number) {
  const shown = new Set<string>();
  const show = (key: string, shape: string, place: Place) => {
    shown.add(key);
    return viewAt(key, shape, place);
  };

  const { racers = [], watcher } = game?.world ?? {};
  for (const r of watcher ? [...racers, watcher] : racers) {
    const place = placeOf(game!, r, alpha);
    if (!place) continue;
    const view = show(`aim${r.id}`, AIMING, place);
    const progress = r.lock / LOCK_TICKS;
    view.style.stroke = progress >= 1
      ? LOCKED_COLOR
      : r === watcher
      ? WATCHER_COLOR
      : cssColor(r.id);
    // Closes in on the outer ring while locking on.
    view.children[1].setAttribute("r", String(progress));
  }
  for (const id of game ? targeted(game) : []) {
    const place = carOnScreen(game!, id, alpha);
    if (!place) continue;
    const view = show(`targeted${id}`, TARGETED, place);
    view.style.stroke = LOCKED_COLOR;
    const angle = performance.now() / 1000 * TARGETED_SPIN % 360;
    view.children[0].setAttribute("transform", `rotate(${angle})`);
  }

  for (const [key, view] of views) {
    if (shown.has(key)) continue;
    view.remove();
    views.delete(key);
  }
}

/** Cars with a missile following them, or about to be launched at them. */
function targeted({ world }: Prediction) {
  const ids = new Set([
    ...world.missiles.filter((m) => m.blind === 0).map((m) => m.target),
    ...[...world.racers, world.watcher].filter((r) => r && r.launching > 0)
      .map((r) => r!.target),
  ]);
  return world.racers.filter((r) => ids.has(r.id) && isAlive(r))
    .map((r) => r.id);
}

/** In half screen heights from the middle. */
interface Place {
  right: number;
  up: number;
}

function placeOf(game: Prediction, r: Racer | Watcher, alpha: number) {
  const fired = r.launching > 0 || r.cooldown > 0 ||
    hasMissile(game.world, r);
  const { locked, deathMissiles } = game.world;
  if (locked > 0 || fired || !deathMissiles) return null;
  if (!("car" in r)) return placeOfOurs(r.id);
  if (isAlive(r)) return null;
  if (game.locals.includes(r)) return placeOfOurs(r.id);
  const { aim } = r.input;
  const target = game.racers.find((c) => c.id === aim?.car && isAlive(c));
  const car = target && carOnScreen(game, target.id, alpha);
  return aim && car
    ? { right: car.right + aim.right, up: car.up + aim.up }
    : null;
}

function viewAt(key: string, shape: string, { right, up }: Place) {
  let view = views.get(key);
  if (!view) {
    container.insertAdjacentHTML(
      "beforeend",
      `<svg viewBox="-1 -1 2 2" fill="none" stroke-width="0.09">${shape}</svg>`,
    );
    view = container.lastElementChild as SVGSVGElement;
    // The view is this many half screen heights across.
    view.style.width = view.style.height = `${RADIUS * 100}vh`;
    views.set(key, view);
  }
  view.style.left = `calc(50vw + ${right * 50}vh)`;
  view.style.top = `${50 - up * 50}vh`;
  return view;
}
