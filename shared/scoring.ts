/** Points for each round, and what it takes to win the game. */

/** Points needed to win the game. 0 is to play on for ever. */
export const DEFAULT_GOAL = 10;
export const MAX_GOAL = 100;
/**
 * Nobody's points go below this, so that they can still catch up: as far below
 * 0 as the goal is above it.
 */
export const minPoints = (goal: number) => -(goal || DEFAULT_GOAL);

/** For the first and second places, and for the last and second last. */
const TOP = [2, 1];
const BOTTOM = [-2, -1];

/** Points for each place in a round, from first to last. */
export function pointsFor(players: number): number[] {
  if (players < 2) return Array(players).fill(0);
  if (players === 2) return [TOP[0], BOTTOM[0]];
  // The middle of three is both second and second last.
  return Array.from(
    { length: players },
    (_, place) => (TOP[place] ?? 0) + (BOTTOM[players - 1 - place] ?? 0),
  );
}

/** The most that this many players can earn together in a round. */
export const mostPoints = (members: number, players: number) =>
  pointsFor(players).slice(0, members).reduce((a, b) => a + b, 0);
