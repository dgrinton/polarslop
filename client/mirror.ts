/**
 * Mirror mode: the same track, with left and right swapped. Only the finished
 * picture is flipped, so the simulation knows nothing about it. Whatever is
 * laid over the picture, heard, or steered has to be flipped to match, and
 * writing flipped back.
 */
let mirrored = false;
const writing: ((mirrored: boolean) => void)[] = [];

export function setMirrored(on: boolean) {
  if (on === mirrored) return;
  mirrored = on;
  document.body.classList.toggle("mirrored", on);
  writing.forEach((write) => write(on));
}

export const isMirrored = () => mirrored;

/** Turns right in the world into right on the screen, and the other way. */
export const flip = (right: number) => mirrored ? -right : right;

/** Call this to write something the right way round, now and when it flips. */
export function onMirror(write: (mirrored: boolean) => void) {
  write(mirrored);
  writing.push(write);
}
