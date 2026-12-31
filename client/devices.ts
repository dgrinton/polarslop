/**
 * Who plays with what, when several people share this computer. Each guest gets
 * a controller of their own, and we use everything that's left. The lobby has a
 * button to change it.
 */

/** The keyboard (with the mouse and touch screen), or a controller's index. */
export type Device = "keyboard" | number;

/** What one player's controls are read from. */
export interface Hands {
  keyboard: boolean;
  pads: number[];
}

export class Devices {
  /** Whatever isn't in here is ours, unless we chose something ourselves. */
  readonly #given = new Map<number, Device>();
  #me = -1;
  #guests: number[] = [];
  #pads: number[] = [];

  /** Call when anyone or any controller may have come or gone. */
  update(me: number, guests: number[], pads: number[]) {
    this.#me = me;
    this.#guests = guests;
    this.#pads = pads;
    for (const id of this.#given.keys()) {
      // On our own we use everything again.
      const isHere = guests.includes(id) || id === me && guests.length > 0;
      if (!isHere) this.#given.delete(id);
    }
    const waiting = guests.filter((id) => !this.#given.has(id));
    const free = pads.filter((pad) => !this.#holderOf(pad));
    // If there are enough, we keep the first: it's likely in our hands.
    if (free.length > waiting.length && !this.#given.has(me)) free.shift();
    waiting.slice(0, free.length).forEach((id, i) =>
      this.#given.set(id, free[i])
    );
  }

  handsOf(id: number): Hands {
    const own = this.#given.get(id);
    if (own !== undefined) {
      return own === "keyboard"
        ? { keyboard: true, pads: [] }
        : { keyboard: false, pads: [own] };
    }
    if (id !== this.#me) return { keyboard: false, pads: [] };
    return {
      keyboard: !this.#holderOf("keyboard"),
      pads: this.#pads.filter((pad) => !this.#holderOf(pad)),
    };
  }

  /** Whoever has the keyboard also has the mouse. */
  get mouseUser() {
    return [this.#me, ...this.#guests].find((id) => this.handsOf(id).keyboard);
  }

  /** Go on to the next device. Whoever had it gets the old one in return. */
  next(id: number) {
    // There may well be a controller that hasn't been used yet.
    const pads = this.#pads.length > 0 ? this.#pads : [0];
    const all: Device[] = ["keyboard", ...pads];
    const hands = this.handsOf(id);
    const old = hands.keyboard ? "keyboard" : hands.pads[0] ?? null;
    const wanted = all[(old === null ? 0 : all.indexOf(old) + 1) % all.length];
    if (wanted === old) return;
    const holder = this.#holderOf(wanted);
    this.#given.set(id, wanted);
    if (!holder) {
      // Someone who's still waiting for a controller can have the keyboard.
      const waiting = this.#guests.find((g) => !this.#given.has(g));
      if (old === "keyboard" && waiting !== undefined) {
        this.#given.set(waiting, old);
      }
      return;
    }
    if (old === null) this.#given.delete(holder.id);
    else this.#given.set(holder.id, old);
  }

  /** For the button. */
  labelOf(id: number) {
    const { keyboard, pads } = this.handsOf(id);
    const names = pads.map((pad) =>
      `Controller ${pad + 1}${
        this.#pads.includes(pad) ? "" : " (press a button on it)"
      }`
    );
    if (keyboard) names.unshift("Keyboard");
    // Browsers hide controllers until they're used.
    return names.join(" + ") || "Press a button on a controller";
  }

  #holderOf(device: Device) {
    for (const [id, given] of this.#given) if (given === device) return { id };
    return null;
  }
}
