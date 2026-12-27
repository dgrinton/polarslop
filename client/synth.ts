/** Makes every sound from scratch, with Web Audio. Knows nothing of the game. */

/** How something sounds from where we are. */
export interface Place {
  /** From -1, all in the left ear, to 1. */
  pan: number;
  /** From 0 to 1. */
  volume: number;
}

/** A continuous sound. Call update for as long as it lasts. */
export interface Voice {
  update(place: Place, level?: number): void;
  stop(): void;
}

/** Seconds for continuous sounds to follow a change, to avoid clicks. */
const FOLLOW = 0.05;
const NOISE_SECONDS = 3;
const MASTER_VOLUME = 0.8;
/** Sums louder than this are cut off. */
const MOST_INPUT = 6;

type Fall = [from: number, to: number];

export class Synth {
  readonly #ctx: BaseAudioContext;
  readonly #out: AudioNode;
  readonly #noise: AudioBuffer;

  constructor(ctx: BaseAudioContext) {
    this.#ctx = ctx;
    // Rounds off peaks, so that many sounds at once don't crackle. (The built-in
    // compressor would squash short sounds to almost nothing.)
    const reduce = ctx.createGain();
    reduce.gain.value = 1 / MOST_INPUT;
    const soften = ctx.createWaveShaper();
    soften.curve = Float32Array.from(
      { length: 2049 },
      (_, i) => MASTER_VOLUME * Math.tanh((i / 1024 - 1) * MOST_INPUT),
    );
    reduce.connect(soften).connect(ctx.destination);
    this.#out = reduce;

    this.#noise = ctx.createBuffer(
      1,
      ctx.sampleRate * NOISE_SECONDS,
      ctx.sampleRate,
    );
    const samples = this.#noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }
  }

  #output({ pan, volume }: Place) {
    const panner = this.#ctx.createStereoPanner();
    panner.pan.value = pan;
    const gain = this.#ctx.createGain();
    gain.gain.value = volume;
    gain.connect(panner).connect(this.#out);
    return { gain, panner };
  }

  #noiseSource(loop: boolean) {
    const source = this.#ctx.createBufferSource();
    source.buffer = this.#noise;
    source.loop = loop;
    return source;
  }

  #filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const filter = this.#ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    return filter;
  }

  /** A burst of filtered noise. */
  #hiss(
    place: Place,
    level: number,
    seconds: number,
    type: BiquadFilterType,
    [from, to]: Fall,
  ) {
    const now = this.#ctx.currentTime;
    const source = this.#noiseSource(false);
    const filter = this.#filter(type, from);
    filter.frequency.setValueAtTime(from, now);
    filter.frequency.exponentialRampToValueAtTime(to, now + seconds);
    const envelope = this.#envelope(level, seconds, now);
    source.connect(filter).connect(envelope).connect(this.#output(place).gain);
    source.start(now, Math.random() * (NOISE_SECONDS - seconds), seconds);
  }

  /** Starts at some level and dies away. */
  #envelope(level: number, seconds: number, start: number) {
    const node = this.#ctx.createGain();
    node.gain.setValueAtTime(level, start);
    node.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    return node;
  }

  /** A note, which may slide. */
  #tone(
    place: Place,
    level: number,
    seconds: number,
    type: OscillatorType,
    [from, to]: Fall,
    delay = 0,
  ) {
    const start = this.#ctx.currentTime + delay;
    const source = this.#ctx.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, start);
    source.frequency.exponentialRampToValueAtTime(to, start + seconds);
    const envelope = this.#envelope(level, seconds, start);
    source.connect(envelope).connect(this.#output(place).gain);
    source.start(start);
    source.stop(start + seconds);
  }

  beep(last: boolean) {
    const pitch = last ? 880 : 440;
    const middle = { pan: 0, volume: 1 };
    this.#tone(middle, 0.5, last ? 1 : 0.35, "square", [pitch, pitch]);
  }

  explosion(place: Place) {
    this.#hiss(place, 1.8, 2, "lowpass", [1800, 60]);
    this.#tone(place, 1.2, 1, "sine", [120, 32]);
  }

  bullet(place: Place) {
    this.#hiss(place, 0.6, 0.09, "bandpass", [2600, 700]);
    this.#tone(place, 0.3, 0.06, "square", [240, 70]);
  }

  shotgun(place: Place) {
    this.#hiss(place, 1.3, 0.4, "lowpass", [5000, 250]);
    this.#tone(place, 0.7, 0.2, "triangle", [170, 45]);
  }

  mortar(place: Place) {
    this.#tone(place, 1, 0.3, "sine", [260, 55]);
    this.#hiss(place, 0.5, 0.15, "lowpass", [1500, 200]);
  }

  oil(place: Place) {
    this.#hiss(place, 0.9, 0.35, "lowpass", [900, 150]);
    this.#tone(place, 0.5, 0.12, "sine", [180, 420]);
    this.#tone(place, 0.5, 0.18, "sine", [140, 330], 0.13);
  }

  mine(place: Place) {
    this.#tone(place, 0.6, 0.08, "triangle", [420, 160]);
    this.#tone(place, 0.25, 0.07, "square", [1500, 1500], 0.14);
    this.#tone(place, 0.25, 0.07, "square", [1500, 1500], 0.28);
  }

  /** Hits everyone alike, so it comes from nowhere in particular. */
  flashbang() {
    const middle = { pan: 0, volume: 1 };
    this.#hiss(middle, 1.2, 0.35, "highpass", [500, 2500]);
    this.#tone(middle, 0.12, 2.5, "sine", [3400, 3300]);
  }

  /** level: engine speed, from 0 when idling to 1. */
  engine(detune: number): Voice {
    const ctx = this.#ctx;
    const main = ctx.createOscillator();
    main.type = "sawtooth";
    const low = ctx.createOscillator();
    low.type = "square";
    const filter = this.#filter("lowpass", 300, 2);
    main.connect(filter);
    low.connect(filter);
    return this.#voice([main, low], filter, (level, now) => {
      const pitch = (55 + 105 * level) * detune;
      main.frequency.setTargetAtTime(pitch, now, FOLLOW);
      low.frequency.setTargetAtTime(pitch / 2, now, FOLLOW);
      filter.frequency.setTargetAtTime(250 + 900 * level, now, FOLLOW);
    });
  }

  missile(): Voice {
    const roar = this.#noiseSource(true);
    const filter = this.#filter("bandpass", 650, 0.6);
    const whine = this.#ctx.createOscillator();
    whine.type = "sawtooth";
    whine.frequency.value = 95;
    roar.connect(filter);
    whine.connect(filter);
    return this.#voice([roar, whine], filter);
  }

  flame(): Voice {
    const roar = this.#noiseSource(true);
    const filter = this.#filter("lowpass", 1100);
    roar.connect(filter);
    return this.#voice([roar], filter);
  }

  #voice(
    sources: AudioScheduledSourceNode[],
    last: AudioNode,
    set: (level: number, now: number) => void = () => {},
  ): Voice {
    const { gain, panner } = this.#output({ pan: 0, volume: 0 });
    last.connect(gain);
    for (const s of sources) s.start();
    return {
      update: ({ pan, volume }, level = 0) => {
        const now = this.#ctx.currentTime;
        gain.gain.setTargetAtTime(volume, now, FOLLOW);
        panner.pan.setTargetAtTime(pan, now, FOLLOW);
        set(level, now);
      },
      stop: () => {
        const now = this.#ctx.currentTime;
        gain.gain.setTargetAtTime(0, now, FOLLOW);
        for (const s of sources) s.stop(now + FOLLOW * 6);
      },
    };
  }
}
