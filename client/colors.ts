/**
 * Everyone's colours. Each car has its own, unless there are teams: then it's
 * a shade of the team's.
 */
// @ts-types="@types/three"
import { Color } from "three";
import type { Racer } from "../shared/world.ts";

const COLORS = [
  0x2f7de1,
  0xe23b3b,
  0xf2b01e,
  0x2fa35a,
  0x8d4fd6,
  0xf07a24,
  0x1fb5b0,
  0xe45aa5,
];
export const TEAM_NAMES = [
  "Blue team",
  "Red team",
  "Yellow team",
  "Green team",
];
/** Added to the lightness, for each member of a team in turn. */
const SHADES = [0, 0.16, -0.14, 0.08, -0.07, 0.22, -0.2, 0.12];

const colors = new Map<number, number>();

const css = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

export function updateColors(racers: Racer[]) {
  const members = new Map<number, number>();
  for (const { id, team } of [...racers].sort((a, b) => a.id - b.id)) {
    if (team === null) {
      colors.set(id, COLORS[id]);
      continue;
    }
    const nth = members.get(team) ?? 0;
    members.set(team, nth + 1);
    const color = new Color(COLORS[team]).offsetHSL(0, 0, SHADES[nth]);
    colors.set(id, color.getHex());
  }
}

export const carColor = (id: number) => colors.get(id) ?? COLORS[id];
export const cssColor = (id: number) => css(carColor(id));
export const teamColor = (team: number) => css(COLORS[team]);

/** What goes in front of a player's name. */
export function playerDot(id: number) {
  const dot = document.createElement("i");
  dot.style.background = cssColor(id);
  return dot;
}
