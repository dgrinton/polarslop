/**
 * What the host last chose in the lobby. The browser remembers it, and sets up
 * their next new room the same way.
 */
import {
  type ClientMessage,
  DIFFICULTIES,
  type Difficulty,
  type Snapshot,
  TEAM_COUNTS,
  USUAL_DIFFICULTY,
} from "../shared/protocol.ts";
import {
  DEFAULT_SUDDEN_DEATH,
  MAX_GOAL,
  MAX_SUDDEN_DEATH,
} from "../shared/scoring.ts";
import { MAX_PLAYERS, TRACK_NAMES, type TrackName } from "../shared/track.ts";
import { type Weapon, WEAPON_NAMES } from "../shared/weapons.ts";
import { RULE_LIMITS, type Rules, USUAL_RULES } from "../shared/world.ts";

export interface Settings {
  bots: number;
  difficulty: Difficulty;
  teams: number;
  goal: number;
  suddenDeath: number;
  mirror: boolean;
  night: boolean;
  track: TrackName;
  icy: boolean;
  endWalls: boolean;
  deathMissiles: boolean;
  /** Not those that are allowed, so that new weapons will be. */
  banned: Weapon[];
  rules: Rules;
}

const KEY = "polarslop.settings";

const isAllowed = (rule: keyof Rules, percent: number) => {
  const [least, most] = RULE_LIMITS[rule];
  return isUpTo(percent, most) && percent >= least;
};

const isUpTo = (n: unknown, most: number) =>
  Number.isInteger(n) && n as number >= 0 && n as number <= most;

/** Null if there are none, or they don't make sense (any more). */
export function parseSettings(text: string | null): Settings | null {
  try {
    const {
      bots,
      teams,
      goal,
      mirror,
      // These came later, so they may be missing.
      suddenDeath = DEFAULT_SUDDEN_DEATH,
      rules: { damage, knockback, size = USUAL_RULES.size } = USUAL_RULES,
      endWalls = false,
      track = "wharf",
      icy = false,
      night = false,
      deathMissiles = true,
      banned = [],
      difficulty = USUAL_DIFFICULTY,
    } = JSON.parse(text ?? "");
    const isValid = isUpTo(bots, MAX_PLAYERS - 1) && isUpTo(goal, MAX_GOAL) &&
      isUpTo(suddenDeath, MAX_SUDDEN_DEATH) &&
      isAllowed("damage", damage) && isAllowed("knockback", knockback) &&
      isAllowed("size", size) &&
      DIFFICULTIES.includes(difficulty) &&
      TEAM_COUNTS.includes(teams) && typeof mirror === "boolean" &&
      typeof endWalls === "boolean" && TRACK_NAMES.includes(track) &&
      typeof icy === "boolean" && typeof night === "boolean" &&
      typeof deathMissiles === "boolean" && Array.isArray(banned) &&
      banned.every((w) => WEAPON_NAMES.includes(w));
    const rules = { damage, knockback, size };
    return isValid
      ? {
        bots,
        difficulty,
        teams,
        goal,
        suddenDeath,
        mirror,
        night,
        track,
        icy,
        endWalls,
        deathMissiles,
        banned,
        rules,
      }
      : null;
  } catch {
    return null;
  }
}

/** Browsers can refuse to store anything. Then rooms start as they always do. */
export function rememberedSettings() {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function rememberSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Never mind.
  }
}

/** Those of a room as it is now. */
export function settingsOf(
  { world, teams, goal, rounds, mirror, night, endWalls, difficulty, banned }:
    Snapshot,
): Settings {
  const { track, icy, deathMissiles, rules } = world;
  return {
    bots: world.racers.filter((r) => r.isBot).length,
    difficulty,
    teams: teams.length,
    goal,
    suddenDeath: rounds.suddenDeath,
    mirror,
    night,
    track,
    icy,
    endWalls,
    deathMissiles,
    banned,
    rules,
  };
}

/** What the host has to send to set up a room, given the bots already in it. */
export function setUp(
  {
    bots,
    difficulty,
    teams,
    goal,
    suddenDeath,
    mirror,
    night,
    track,
    icy,
    endWalls,
    deathMissiles,
    banned,
    rules,
  }: Settings,
  botIds: number[],
): ClientMessage[] {
  return [
    ...botIds.slice(bots).map((id) => ({ type: "removeBot" as const, id })),
    ...Array.from(
      { length: Math.max(0, bots - botIds.length) },
      () => ({ type: "addBot" as const }),
    ),
    { type: "difficulty", level: difficulty },
    // After the bots, to split them evenly.
    { type: "teams", count: teams },
    { type: "goal", points: goal },
    { type: "suddenDeath", rounds: suddenDeath },
    { type: "track", track },
    { type: "icy", on: icy },
    { type: "mirror", on: mirror },
    { type: "night", on: night },
    { type: "endWalls", on: endWalls },
    { type: "deathMissiles", on: deathMissiles },
    ...WEAPON_NAMES.map((weapon) => ({
      type: "allow" as const,
      weapon,
      on: !banned.includes(weapon),
    })),
    { type: "rule", rule: "damage", percent: rules.damage },
    { type: "rule", rule: "knockback", percent: rules.knockback },
    { type: "rule", rule: "size", percent: rules.size },
  ];
}
