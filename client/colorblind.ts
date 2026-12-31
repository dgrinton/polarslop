/**
 * Colorblind mode, which each player chooses for themselves. Teams get clearer
 * colours, and a shape each, which is also shown above their cars.
 */
import { isAlive, type Racer } from "../shared/world.ts";
import { onScreen } from "./camera.ts";
import { cssColor, isColorblind, setColorblind, teamColor } from "./colors.ts";
import type { Prediction } from "./prediction.ts";

const KEY = "polarslop.colorblind";

try {
  setColorblind(localStorage.getItem(KEY) === "yes");
} catch {
  // Browsers can refuse to store anything.
}
const showMode = () =>
  document.body.classList.toggle("colorblind", isColorblind());
showMode();

export function chooseColorblind(on: boolean) {
  setColorblind(on);
  showMode();
  try {
    localStorage.setItem(KEY, on ? "yes" : "no");
  } catch {
    // Then it's only until the page is closed.
  }
}

/** In the order of TEAM_NAMES: a circle, square, triangle and cross. */
const SHAPES = [
  "M-8 0A8 8 0 1 1 8 0A8 8 0 1 1 -8 0Z",
  "M-7 -7H7V7H-7Z",
  "M0 -8.5L9 7.5H-9Z",
  "M-3 -8.5H3V-3H8.5V3H3V8.5H-3V3H-8.5V-3H-3Z",
];

function badge(team: number, color: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-11 -11 22 22");
  svg.classList.add("badge");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", SHAPES[team]);
  svg.append(path);
  svg.style.fill = color;
  return svg;
}

/** The shape of a team, or nothing outside colorblind mode. */
export const teamBadge = (team: number, color = teamColor(team)) =>
  isColorblind() ? [badge(team, color)] : [];

/** What goes in front of a player's name: a dot, or the shape of their team. */
export function playerDot({ id, team }: Pick<Racer, "id" | "team">) {
  if (team !== null && isColorblind()) return badge(team, cssColor(id));
  const dot = document.createElement("i");
  dot.style.background = cssColor(id);
  return dot;
}

/** How far above the road shapes float, and our own, over the arrow. */
const HEIGHT = 2.6;
const OWN_HEIGHT = 4;

const container = document.getElementById("badges")!;
const badges = new Map<number, { team: number; svg: SVGSVGElement }>();

export function updateBadges(game: Prediction | null, alpha: number) {
  const shown = new Set<number>();
  for (const r of isColorblind() ? game?.racers ?? [] : []) {
    if (r.team === null || !isAlive(r)) continue;
    const { x, y, z, size } = game!.pose(r.id, alpha);
    const height = (r.id === game!.id ? OWN_HEIGHT : HEIGHT) * size;
    const place = onScreen({ x, y: y + height, z });
    if (!place) continue;
    shown.add(r.id);
    let known = badges.get(r.id);
    if (known?.team !== r.team) {
      known?.svg.remove();
      known = { team: r.team, svg: badge(r.team, teamColor(r.team)) };
      badges.set(r.id, known);
      container.append(known.svg);
    }
    known.svg.style.left = `calc(50vw + ${place.right * 50}vh)`;
    known.svg.style.top = `${50 - place.up * 50}vh`;
  }
  for (const [id, { svg }] of badges) {
    if (shown.has(id)) continue;
    svg.remove();
    badges.delete(id);
  }
}
