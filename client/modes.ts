/**
 * Buttons in the lobby that set several options at once. A mode is nothing more
 * than that: the server doesn't know about them, and each of those options can
 * still be changed.
 */
import type { ClientMessage } from "../shared/protocol.ts";
import { DEFAULT_SUDDEN_DEATH } from "../shared/scoring.ts";
import { type Weapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { type Rules, USUAL_RULES } from "../shared/world.ts";

export const MODES = ["chaos", "race", "timeTrial"] as const;
export type Mode = typeof MODES[number];

/** What the host sends for one. Time trials are for one car, so without bots. */
export function messagesFor(mode: Mode, botIds: number[]): ClientMessage[] {
  const hasWeapons = mode === "chaos";
  return [
    ...(mode === "timeTrial" ? botIds : []).map((id) => ({
      type: "removeBot" as const,
      id,
    })),
    ...WEAPON_NAMES.map((weapon) => ({
      type: "allow" as const,
      weapon,
      on: hasWeapons,
    })),
    { type: "deathMissiles", on: hasWeapons },
    { type: "suddenDeath", rounds: DEFAULT_SUDDEN_DEATH },
    ...(Object.keys(USUAL_RULES) as (keyof Rules)[]).map((rule) => ({
      type: "rule" as const,
      rule,
      percent: USUAL_RULES[rule],
    })),
  ];
}

/** Which one these options are, or none if anything else was changed. */
export function modeOf(
  { banned, deathMissiles, suddenDeath, rules, cars }: {
    banned: Weapon[];
    deathMissiles: boolean;
    suddenDeath: number;
    rules: Rules;
    cars: number;
  },
): Mode | null {
  const isUsual = suddenDeath === DEFAULT_SUDDEN_DEATH &&
    (Object.keys(USUAL_RULES) as (keyof Rules)[])
      .every((rule) => rules[rule] === USUAL_RULES[rule]);
  if (!isUsual) return null;
  if (banned.length === 0 && deathMissiles) return "chaos";
  if (banned.length < WEAPON_NAMES.length || deathMissiles) return null;
  return cars > 1 ? "race" : "timeTrial";
}
