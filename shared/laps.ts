/** Lap times, as the server sends them and the page shows them. */

/** Of the simulation. */
const TICKS_PER_SECOND = 60;

export interface BestLap {
  name: string;
  ticks: number;
  /** When it was driven, like 2027-01-31. */
  date: string;
}

/** Why a lap won't count: the next one starts at the line. */
export type Spoiled = "off" | "back" | "weapon";

/** Of someone who's practising alone. */
export interface Laps {
  /** Ticks since the line, or null until they've crossed it. */
  current: number | null;
  /** What happened to the lap they were on, until the next one starts. */
  spoiled: Spoiled | null;
  last: number | null;
  /** Their own. */
  best: number | null;
  /** Anyone's, on this track. */
  record: BestLap | null;
  /** Whether their times can be records, which takes a car of the usual size. */
  isSaved: boolean;
}

/** Like 1:02.35, or with one decimal for a clock that's running. */
export function lapText(ticks: number, decimals = 2) {
  const scale = 10 ** decimals;
  // Rounded down, or else it could say 0:60.0.
  const parts = Math.floor(ticks * scale / TICKS_PER_SECOND);
  const minutes = Math.floor(parts / (60 * scale));
  const seconds = (parts % (60 * scale) / scale).toFixed(decimals);
  return `${minutes}:${seconds.padStart(decimals + 3, "0")}`;
}
