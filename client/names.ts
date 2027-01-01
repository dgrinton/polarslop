/**
 * Names above the cars. Our own stands out, so that we find ourselves before
 * the start. They fade away once a round is under way, ours last.
 */
import { isAlive } from "../shared/world.ts";
import { onScreen } from "./camera.ts";
import type { Prediction } from "./prediction.ts";
import { cssColor } from "./colors.ts";

const HEIGHT = 2.6;
/** How long they stay after the countdown, and then take to fade. */
const STAY_SECONDS = 1;
const OWN_STAY_SECONDS = 3;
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
  const locals = game?.locals ?? [];
  const shown = new Set<number>();
  for (const r of game?.racers ?? []) {
    const isOwn = locals.includes(r);
    const stay = isOwn ? OWN_STAY_SECONDS : STAY_SECONDS;
    const opacity = Math.min(1, 1 - (seconds - stay) / FADE_SECONDS);
    if (opacity <= 0 || !isAlive(r)) continue;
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
    // There's no "you" with several people looking.
    const text = isOwn && locals.length === 1 ? "YOU" : r.name;
    if (tag.textContent !== text) tag.textContent = text;
    tag.classList.toggle("own", isOwn);
    tag.style.opacity = String(opacity);
    tag.style.setProperty("--color", cssColor(r.id));
    tag.style.left = `calc(50vw + ${place.right * 50}vh)`;
    tag.style.top = `${50 - place.up * 50}vh`;
  }
  for (const [id, tag] of tags) {
    if (shown.has(id)) continue;
    tag.remove();
    tags.delete(id);
  }
}
