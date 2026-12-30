/**
 * What the host last chose in the lobby. The browser remembers it, and sets up
 * their next new room the same way.
 */
import { type ClientMessage, TEAM_COUNTS } from "../shared/protocol.ts";
import { MAX_GOAL } from "../shared/scoring.ts";
import { MAX_PLAYERS } from "../shared/track.ts";

export interface Settings {
  bots: number;
  teams: number;
  goal: number;
  mirror: boolean;
}

const KEY = "polarslop.settings";

const isUpTo = (n: unknown, most: number) =>
  Number.isInteger(n) && n as number >= 0 && n as number <= most;

/** Null if there are none, or they don't make sense (any more). */
export function parseSettings(text: string | null): Settings | null {
  try {
    const { bots, teams, goal, mirror } = JSON.parse(text ?? "");
    const isValid = isUpTo(bots, MAX_PLAYERS - 1) && isUpTo(goal, MAX_GOAL) &&
      TEAM_COUNTS.includes(teams) && typeof mirror === "boolean";
    return isValid ? { bots, teams, goal, mirror } : null;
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

/** What the host has to send to set up a room, given the bots already in it. */
export function setUp(
  { bots, teams, goal, mirror }: Settings,
  botIds: number[],
): ClientMessage[] {
  return [
    ...botIds.slice(bots).map((id) => ({ type: "removeBot" as const, id })),
    ...Array.from(
      { length: Math.max(0, bots - botIds.length) },
      () => ({ type: "addBot" as const }),
    ),
    // After the bots, to split them evenly.
    { type: "teams", count: teams },
    { type: "goal", points: goal },
    { type: "mirror", on: mirror },
  ];
}
