/**
 * Targeting reticles of knocked-out players, drawn flat on the screen. Ours is
 * moved by the mouse or the driving controls. It's sent as an offset from the
 * nearest car, so that others see it over the same car whatever their delay or
 * the shape of their window.
 */
import { LOCK_RADIUS, LOCK_TICKS } from "../shared/missiles.ts";
import { type Aim, DT, type Input } from "../shared/sim.ts";
import { isAlive, type Racer } from "../shared/world.ts";
import { onScreen } from "./camera.ts";
import type { Prediction } from "./prediction.ts";
import { cssColor } from "./scene.ts";

/** Half screens per second, when moved by keys. */
const SPEED = 1.2;
const LIMIT = 0.95;
/** Aim at the middle of a car, not the road beneath it. */
const CAR_MIDDLE = 0.6;
const LOCKED_COLOR = "#ff2020";

/** Ours, from -1 to 1 across the screen and up it. */
const position = { x: 0, y: 0 };

const clamp = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));

addEventListener("pointermove", (e) => {
  position.x = clamp(e.clientX / innerWidth * 2 - 1);
  position.y = clamp(1 - e.clientY / innerHeight * 2);
});

/** Turn a tick of driving controls into aiming. */
export function aimWith(input: Input, game: Prediction, alpha: number): Input {
  position.x = clamp(position.x - input.steer * SPEED * DT);
  position.y = clamp(position.y + input.throttle * SPEED * DT);
  return {
    throttle: 0,
    steer: 0,
    handbrake: false,
    fire: input.fire,
    aim: nearestCar(game, alpha),
  };
}

/** Our reticle's place, in half screen heights from the middle. */
const ours = () => ({
  right: position.x * innerWidth / innerHeight,
  up: position.y,
});

function carOnScreen(game: Prediction, id: number, alpha: number) {
  const { x, y, z } = game.pose(id, alpha);
  return onScreen({ x, y: y + CAR_MIDDLE, z });
}

function nearestCar(game: Prediction, alpha: number): Aim | null {
  const { right, up } = ours();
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
const views = new Map<number, SVGSVGElement>();

export function updateReticles(game: Prediction | null, alpha: number) {
  const shown = new Set<number>();
  for (const r of game?.racers ?? []) {
    const place = placeOf(game!, r, alpha);
    if (!place) continue;
    shown.add(r.id);
    draw(r, place);
  }
  for (const [id, view] of views) {
    if (shown.has(id)) continue;
    view.remove();
    views.delete(id);
  }
}

function placeOf(game: Prediction, r: Racer, alpha: number) {
  if (isAlive(r) || game.world.locked > 0) return null;
  if (r.id === game.id) return ours();
  const { aim } = r.input;
  const target = game.racers.find((c) => c.id === aim?.car && isAlive(c));
  const car = target && carOnScreen(game, target.id, alpha);
  return aim && car
    ? { right: car.right + aim.right, up: car.up + aim.up }
    : null;
}

function draw(r: Racer, { right, up }: { right: number; up: number }) {
  let view = views.get(r.id);
  if (!view) {
    container.insertAdjacentHTML(
      "beforeend",
      `<svg viewBox="-1 -1 2 2" fill="none" stroke-width="0.09">
        <circle r="1" />
        <circle />
        <path d="M0 -1.3V-0.75M0 1.3V0.75M-1.3 0H-0.75M1.3 0H0.75" />
      </svg>`,
    );
    view = container.lastElementChild as SVGSVGElement;
    // The view is this many half screen heights across.
    view.style.width = view.style.height = `${LOCK_RADIUS * 100}vh`;
    views.set(r.id, view);
  }
  const progress = r.lock / LOCK_TICKS;
  view.style.left = `calc(50vw + ${right * 50}vh)`;
  view.style.top = `${50 - up * 50}vh`;
  view.style.stroke = progress >= 1 ? LOCKED_COLOR : cssColor(r.id);
  // Closes in on the outer ring while locking on.
  view.children[1].setAttribute("r", String(progress));
}
