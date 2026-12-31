/** Where the helicopter flies: around the middle of the track. */

/** Two straights, joined by half circles. */
const STRAIGHT = 140;
const RADIUS = 22;
const TURN = Math.PI * RADIUS;
export const LOOP = 2 * (STRAIGHT + TURN);
/** How far ahead and behind it looks, to roll in and out of turns smoothly. */
const EASE = 14;

/** Anticlockwise from above, like the cars. Heading 0 faces +z. */
export function pathAt(distance: number) {
  const along = (distance % LOOP + LOOP) % LOOP;
  const half = STRAIGHT + TURN;
  // The second half is the first one, turned round.
  const way = along < half ? 1 : -1;
  const s = along % half;
  const turned = Math.max(0, s - STRAIGHT) / RADIUS;
  return {
    x: -way * RADIUS * Math.cos(turned),
    z: way *
      (Math.min(s, STRAIGHT) - STRAIGHT / 2 + RADIUS * Math.sin(turned)),
    heading: turned + (way < 0 ? Math.PI : 0),
  };
}

/** How sharply it's turning left: 0 on the straights, and up to 1. */
export function turningAt(distance: number) {
  const change = pathAt(distance + EASE).heading -
    pathAt(distance - EASE).heading;
  const turn = Math.atan2(Math.sin(change), Math.cos(change));
  const share = turn / (2 * EASE / RADIUS);
  return share * share * (3 - 2 * share);
}
