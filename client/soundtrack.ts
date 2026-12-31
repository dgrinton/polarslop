/** Decides which music suits what's going on in the game. */
import type { Round } from "../shared/protocol.ts";
import { isMatchPoint, type Rounds } from "../shared/scoring.ts";
import { isAlive, type Missile, type Racer } from "../shared/world.ts";
import type { Music } from "./music.ts";
import {
  type Intensity,
  MENU_THEME,
  RACE_THEMES,
  type ThemeName,
} from "./score.ts";

/** Each race theme plays for this many rounds, and then it's the next one's turn. */
const ROUNDS_PER_THEME = 3;

/** What the music needs to know. */
export interface Scene {
  /** Null before joining. */
  round: Round | null;
  rounds: Rounds;
  racers: Racer[];
  missiles: Missile[];
  teams: number[];
  goal: number;
  /** Whoever plays here. Empty when only watching. */
  ours: Racer[];
}

export interface Mood {
  theme: ThemeName;
  intensity: Intensity;
  isAirstrike: boolean;
  isMatchPoint: boolean;
}

export function intensityFor(alive: number): Intensity {
  return alive > 3 ? 1 : alive === 3 ? 2 : 3;
}

/** One of ours is about to be hit. Those who only watch hear every missile. */
function isMissileComing({ missiles, racers, ours }: Scene) {
  const isAtUs = (target: number | null) =>
    ours.length === 0 || ours.some((r) => r.id === target && isAlive(r));
  return missiles.some((m) => m.blind === 0 && isAtUs(m.target)) ||
    racers.some((r) => r.launching > 0 && isAtUs(r.target));
}

/** Whether anyone could win the game by winning this round. */
function isDecisive({ racers, teams, goal }: Scene) {
  const sides = teams.length === 0
    ? racers.map(({ points }) => ({ points, members: 1 }))
    : teams.map((points, team) => ({
      points,
      members: racers.filter((r) => r.team === team).length,
    }));
  return sides.some(({ points, members }) =>
    isMatchPoint(points, goal, members, racers.length)
  );
}

export function moodFor(scene: Scene): Mood {
  const { round, rounds, racers } = scene;
  const phase = round?.phase ?? "lobby";
  if (phase === "lobby" || phase === "finished") {
    return {
      theme: MENU_THEME,
      intensity: 1,
      isAirstrike: false,
      isMatchPoint: false,
    };
  }
  const turn = Math.floor(Math.max(0, rounds.number - 1) / ROUNDS_PER_THEME);
  const isPlaying = phase === "playing";
  return {
    theme: RACE_THEMES[turn % RACE_THEMES.length],
    intensity: isPlaying ? intensityFor(racers.filter(isAlive).length) : 1,
    isAirstrike: isPlaying && isMissileComing(scene),
    isMatchPoint: isPlaying && isDecisive(scene),
  };
}

/** Whether to celebrate. When only watching, there's always something to. */
export function isWin({ winner, winningTeam }: Round, ours: Racer[]) {
  if (winner === null && winningTeam === undefined) return false;
  return ours.length === 0 ||
    ours.some((r) =>
      winningTeam === undefined ? r.id === winner : r.team === winningTeam
    );
}

let wasOver = true;

/** Call every frame, even without any music yet. */
export function updateSoundtrack(music: Music | null, scene: Scene) {
  const { round, ours } = scene;
  // Joining when a round is already over isn't news.
  const isOver = round?.phase !== "playing";
  const hasEnded = isOver && !wasOver && round?.phase === "over";
  wasOver = isOver;
  if (!music) return;
  const { theme, intensity, isAirstrike, isMatchPoint } = moodFor(scene);
  if (hasEnded) music.roundWin(isWin(round, ours));
  music.start(theme);
  music.setIntensity(intensity);
  music.airstrike(isAirstrike);
  music.matchPoint(isMatchPoint);
}
