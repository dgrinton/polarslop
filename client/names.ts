/**
 * Names above the other cars, and our own if several of us share the screen. They fade
 * away once a round is under way.
 */
import { isAlive } from "../shared/world.ts";
import { onScreen } from "./camera.ts";
import type { Prediction } from "./prediction.ts";
import { cssColor } from "./colors.ts";

const HEIGHT = 2.6;
/** How long they stay after the countdown, and then take to fade. */
const STAY_SECONDS = 1;
const FADE_SECONDS = 1;

const container = document.getElementById("names")!;
const tags = new Map<number, HTMLElement>();
/** Since the countdown. */
let seconds = Infinity;

export function updateNames(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  seconds = game && game.world.locked > 0 ? 0 : seconds + dt;
  const opacity = Math.min(1, 1 - (seconds - STAY_SECONDS) / FADE_SECONDS);
  container.style.opacity = String(Math.max(0, opacity));
  const isShared = !!game && game.locals.length > 1;
  const shown = new Set<number>();
  for (const r of opacity > 0 ? game?.racers ?? [] : []) {
    if (r.id === game!.id && !isShared || !isAlive(r)) continue;
    const { x, y, z, size } = game!.pose(r.id, alpha);
    const place = onScreen({ x, y: y + HEIGHT * size, z });
    if (!place) continue;
    shown.add(r.id);
    let tag = tags.get(r.id);
    if (!tag) {
      tag = document.createElement("div");
      tags.set(r.id, tag);
      container.append(tag);
    }
    // Names come from other players, so never treat them as HTML.
    if (tag.textContent !== r.name) tag.textContent = r.name;
    tag.style.borderColor = cssColor(r.id);
    tag.style.left = `calc(50vw + ${place.right * 50}vh)`;
    tag.style.top = `${50 - place.up * 50}vh`;
  }
  for (const [id, tag] of tags) {
    if (shown.has(id)) continue;
    tag.remove();
    tags.delete(id);
  }
}
