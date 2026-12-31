/** Reads game controllers, laid out like an Xbox one. */

export interface PadState {
  /** The left stick or the D-pad, from -1 to 1. */
  right: number;
  up: number;
  /** The right trigger minus the left one. */
  throttle: number;
  handbrake: boolean;
  fire: boolean;
  /** In menus: A, B, and the button that opens them. */
  accept: boolean;
  back: boolean;
  menu: boolean;
}

type Pad = Pick<Gamepad, "mapping" | "axes"> & {
  buttons: readonly Pick<GamepadButton, "pressed" | "value">[];
};

/** Sticks rarely rest at exactly 0. */
const DEAD_ZONE = 0.15;

function withoutDeadZone(value: number) {
  const beyond = Math.max(0, Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE);
  return Math.sign(value) * Math.min(1, beyond);
}

/** Null if it isn't a controller we understand. */
export function readPad({ mapping, axes, buttons }: Pad): PadState | null {
  const down = (i: number) => buttons[i]?.pressed ?? false;
  let left: number, right: number, dpadRight: number, dpadUp: number;
  let menu: number;
  if (mapping === "standard") {
    left = buttons[6]?.value ?? 0;
    right = buttons[7]?.value ?? 0;
    dpadRight = Number(down(15)) - Number(down(14));
    dpadUp = Number(down(12)) - Number(down(13));
    menu = 9;
  } else if (axes.length === 8) {
    // Browsers don't know every model. This is how Linux itself lays out Xbox
    // controllers, with triggers from -1 to 1, or 0 until first touched.
    const trigger = (value: number) => value === 0 ? 0 : (value + 1) / 2;
    left = trigger(axes[2]);
    right = trigger(axes[5]);
    dpadRight = axes[6];
    dpadUp = -axes[7];
    menu = 7;
  } else return null;

  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  // A, B, X, Y and the shoulder buttons come first in both layouts.
  return {
    right: clamp(withoutDeadZone(axes[0]) + dpadRight),
    up: clamp(-withoutDeadZone(axes[1]) + dpadUp),
    throttle: right - left,
    handbrake: down(0) || down(4),
    fire: down(2) || down(5),
    accept: down(0),
    back: down(1),
    menu: down(menu),
  };
}

/** By their index, which stays the same while they're connected. */
function padsByIndex() {
  const pads = new Map<number, PadState>();
  for (const pad of navigator.getGamepads()) {
    const state = pad && readPad(pad);
    if (state) pads.set(pad.index, state);
  }
  return pads;
}

export const connectedPads = () => [...padsByIndex().keys()];

/** Every controller in use, or only these. None if we're in the background. */
export function readPads(only?: number[]): PadState[] {
  if (!document.hasFocus()) return [];
  return [...padsByIndex()]
    .filter(([index]) => only?.includes(index) ?? true)
    .map(([, state]) => state);
}
