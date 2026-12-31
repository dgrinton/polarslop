import type { Hands } from "./devices.ts";
import { readPads } from "./gamepad.ts";
import { isMenuOpen } from "./menu_pad.ts";
import { readThumbs } from "./touch.ts";

const held = new Set<string>();
const pressHandlers = new Map<string, () => void>();

addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return; // typing
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  held.add(e.code);
  if (!e.repeat) pressHandlers.get(e.code)?.();
});
addEventListener("keyup", (e) => held.delete(e.code));
addEventListener("pointerdown", (e) => {
  // On a touch screen, there's a button for it.
  if (e.button === 0 && e.pointerType !== "touch") held.add("Click");
});
addEventListener("pointerup", () => held.delete("Click"));
addEventListener("blur", () => held.clear());

export function onPress(code: string, handler: () => void) {
  pressHandlers.set(code, handler);
}

/** What the player is doing, whether they're driving or aiming. */
export interface Controls {
  throttle: number;
  /** Steers a car, or moves the reticle. */
  right: number;
  /** Only moves the reticle. */
  up: number;
  handbrake: boolean;
  fire: boolean;
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Everything in these hands together. The keyboard includes mouse and touch. */
export function readControls({ keyboard, pads: indices }: Hands): Controls {
  const down = (...codes: string[]) =>
    Number(keyboard && codes.some((c) => held.has(c)));
  const throttle = down("KeyW", "ArrowUp") - down("KeyS", "ArrowDown");
  const controls = {
    throttle,
    right: down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"),
    up: throttle,
    // Many keyboards can't report Up + Left + Space together; Shift gets through.
    handbrake: down("Space", "ShiftLeft", "ShiftRight") === 1,
    fire: down("KeyF", "Enter", "Click") === 1,
  };
  const pads = isMenuOpen() ? [] : readPads(indices);
  const thumbs = keyboard && readPads(indices).length === 0
    ? readThumbs()
    : null;
  if (thumbs) {
    controls.throttle = clamp(controls.throttle + thumbs.throttle);
    controls.right = clamp(controls.right + thumbs.right);
    controls.fire ||= thumbs.fire;
  }
  for (const pad of pads) {
    controls.throttle = clamp(controls.throttle + pad.throttle);
    controls.right = clamp(controls.right + pad.right);
    controls.up = clamp(controls.up + pad.up);
    controls.handbrake ||= pad.handbrake;
    controls.fire ||= pad.fire;
  }
  return controls;
}
