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
/**
 * For teams in colorblind mode. They still match the names, but also differ in
 * brightness, so that they stay apart whichever colours someone can't see.
 */
const CLEAR_COLORS = [0x2450e0, 0x9c1023, 0xfff34a, 0x1ab890];
export const TEAM_NAMES = [
  "Blue team",
  "Red team",
  "Yellow team",
  "Green team",
];
/** Added to the lightness, for each member of a team in turn. */
const SHADES = [0, 0.16, -0.14, 0.08, -0.07, 0.22, -0.2, 0.12];

/** In colorblind mode, less of that, or teams would look alike again. */
const CLEAR_SHADING = 0.25;

let isClear = false;
export const isColorblind = () => isClear;
export function setColorblind(on: boolean) {
  isClear = on;
}

const baseOf = (team: number) => (isClear ? CLEAR_COLORS : COLORS)[team];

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
    const shade = SHADES[nth] * (isClear ? CLEAR_SHADING : 1);
    const color = new Color(baseOf(team)).offsetHSL(0, 0, shade);
    colors.set(id, color.getHex());
  }
}

export const carColor = (id: number) => colors.get(id) ?? COLORS[id];
export const cssColor = (id: number) => css(carColor(id));
export const teamColor = (team: number) => css(baseOf(team));
