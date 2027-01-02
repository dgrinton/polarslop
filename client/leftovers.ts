/**
 * What a game leaves behind: marks on the road, smoke, debris and so on. Much
 * of it outlasts a round, but on another track it would hang in the air. So
 * whatever keeps any says here how to clear it away.
 */
const clearers: (() => void)[] = [];
/** Where the game that's shown takes place. */
let shown = "";

/** Call this with how to clear away something that was left on a track. */
export function onLeave(clear: () => void) {
  clearers.push(clear);
}

/** Call with whatever tells places apart. Clears up if it's another one. */
export function arriveAt(place: string) {
  if (place === shown) return;
  shown = place;
  clearers.forEach((clear) => clear());
}
