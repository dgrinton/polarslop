/**
 * Driving with thumbs, on a phone or a tablet. It accelerates by itself, so
 * there are only buttons to steer, brake and fire. Knocked-out players drag
 * their reticle instead: see reticle.ts.
 */

/** What the thumbs are doing. */
export interface Thumbs {
  throttle: number;
  right: number;
  fire: boolean;
}

const el = (id: string) => document.getElementById(id)!;
const steerEl = el("touch-steer");
const leftEl = el("touch-left");
const rightEl = el("touch-right");
const brakeEl = el("touch-brake");
const fireEl = el("touch-fire");

let inUse = matchMedia("(pointer: coarse)").matches;
/** Which way each finger on the arrows is steering. */
const steering = new Map<number, -1 | 1>();

/** Whether it's a touch screen, that was last used as one. */
export const isTouch = () => inUse;

function use(touch: boolean) {
  inUse = touch;
  document.body.classList.toggle("touch", touch);
}
use(inUse);
// Before anything else gets to see it.
addEventListener(
  "pointerdown",
  (e) => use(e.pointerType === "touch"),
  { capture: true },
);
addEventListener("keydown", (e) => {
  // Phones have a keyboard as well, for typing.
  if (!(e.target instanceof HTMLInputElement)) use(false);
}, { capture: true });

function showSteering() {
  const ways = [...steering.values()];
  leftEl.classList.toggle("held", ways.includes(-1));
  rightEl.classList.toggle("held", ways.includes(1));
}

function steer(e: PointerEvent) {
  const { left, width } = steerEl.getBoundingClientRect();
  steering.set(e.pointerId, e.clientX < left + width / 2 ? -1 : 1);
  showSteering();
}
function letGo(e: PointerEvent) {
  steering.delete(e.pointerId);
  showSteering();
}
steerEl.addEventListener("pointerdown", (e) => {
  // To go on steering when the thumb strays.
  steerEl.setPointerCapture(e.pointerId);
  steer(e);
});
steerEl.addEventListener("pointermove", (e) => {
  if (steering.has(e.pointerId)) steer(e);
});

function button(element: HTMLElement) {
  const fingers = new Set<number>();
  const show = () => element.classList.toggle("held", fingers.size > 0);
  element.addEventListener("pointerdown", (e) => {
    element.setPointerCapture(e.pointerId);
    fingers.add(e.pointerId);
    show();
  });
  onLetGo(element, (e) => {
    fingers.delete(e.pointerId);
    show();
  });
  return () => fingers.size > 0;
}

/** Also when the button gets hidden, or the phone rings. */
function onLetGo(element: HTMLElement, handler: (e: PointerEvent) => void) {
  for (
    const type of [
      "pointerup",
      "pointercancel",
      "lostpointercapture",
    ] as const
  ) element.addEventListener(type, handler);
}
onLetGo(steerEl, letGo);
const isBraking = button(brakeEl);
const isFiring = button(fireEl);

// Holding a button isn't asking for a menu.
el("touch").addEventListener("contextmenu", (e) => e.preventDefault());

/** Null if the touch screen isn't in use. */
export function readThumbs(): Thumbs | null {
  if (!inUse) return null;
  const right = [...steering.values()].reduce((sum, way) => sum + way, 0);
  return {
    // Don't drive on by itself behind the menu.
    throttle: isBraking()
      ? -1
      : document.body.classList.contains("menu-open")
      ? 0
      : 1,
    right: Math.max(-1, Math.min(1, right)),
    fire: isFiring(),
  };
}

/** Phones have little space to spare. It's only allowed right after a tap. */
export async function fillScreen() {
  if (!inUse) return;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    // Not everywhere, so TypeScript doesn't know it.
    const { orientation } = screen as unknown as {
      orientation: { lock?: (way: string) => Promise<void> };
    };
    await orientation.lock?.("landscape");
  } catch {
    // iPhones can't. Never mind.
  }
}
