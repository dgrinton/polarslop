import type { Input } from "../shared/sim.ts";

const held = new Set<string>();
const pressHandlers = new Map<string, () => void>();

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  held.add(e.code);
  if (!e.repeat) pressHandlers.get(e.code)?.();
});
addEventListener("keyup", (e) => held.delete(e.code));
addEventListener("pointerdown", (e) => {
  if (e.button === 0) held.add("Click");
});
addEventListener("pointerup", () => held.delete("Click"));
addEventListener("blur", () => held.clear());

export function onPress(code: string, handler: () => void) {
  pressHandlers.set(code, handler);
}

export function readInput(): Input {
  const down = (...codes: string[]) => Number(codes.some((c) => held.has(c)));
  return {
    throttle: down("KeyW", "ArrowUp") - down("KeyS", "ArrowDown"),
    steer: down("KeyA", "ArrowLeft") - down("KeyD", "ArrowRight"),
    // Many keyboards can't report Up + Left + Space together; Shift gets through.
    handbrake: down("Space", "ShiftLeft", "ShiftRight") === 1,
    aim: null,
    fire: down("KeyF", "Enter", "Click") === 1,
  };
}
