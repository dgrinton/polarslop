/** Makes every sound from scratch, with Web Audio. Knows nothing of the game. */
import { RATE as BIONIC_RATE, recordBionic } from "./bionic.ts";
import { ENGINE_TYPES, LOOP_RPMS, RATE, recordLoop, rpmAt } from "./engine.ts";

/** How something sounds from where we are. */
export interface Place {
  /** From -1, all in the left ear, to 1. */
  pan: number;
  /** From 0 to 1. */
  volume: number;
}

/** An engine. Call update for as long as it runs. */
export interface EngineVoice {
  /** revs and load are from 0 to 1. */
  update(place: Place, revs: number, load: number): void;
  stop(): void;
}

/** A continuous sound. Call update for as long as it lasts. */
export interface Voice {
  /**
   * effort is 0, 1, or 2 for a quadcopter that throws its car upwards. For a
   * helicopter, it's how high it sounds, compared to standing still.
   */
  update(place: Place, effort?: number): void;
  stop(): void;
}

/** Seconds for continuous sounds to follow a change, to avoid clicks. */
const FOLLOW = 0.05;
/** Of quadcopters, idling and working hard. The first two are in hertz. */
const ROTOR_PITCH: [number, number] = [150, 520];
const ROTOR_TONE: [number, number] = [900, 5200];
const ROTOR_LEVEL: [number, number] = [0.22, 2.4];
/** How quickly they get from one to the other, in seconds. */
const SPOOL = 0.09;
/** Once working, they keep that up for at least this many seconds. */
const ROTOR_BURST = 0.35;
/** How many blades of a helicopter pass each second. */
const CHOPS = 14.6;
/** Of its thuds and its engine, in hertz. */
const THUD_TONE = 300;
const TURBINE = 1240;
const NOISE_SECONDS = 3;
const MASTER_VOLUME = 0.8;
/** Sums louder than this are cut off. */
const MOST_INPUT = 6;

/** How much echoes from the harbour, and for how long. */
const ECHO = 0.22;
const ENGINE_ECHO = 0.05;
const ECHO_SECONDS = 1.8;
/** Explosions and blinks drown out the engines and the music for a moment. */
const DUCKED = 0.35;
const DUCK_SECONDS = 0.5;

const BLINK_LEVEL = 2.2;
/** How long it keeps the engines down: while it's at its loudest. */
const BLINK_DUCK = 0.7;

/** What a car can crash into, or scrape along. */
export type Rubbed = "wall" | "ground" | "car";
/** How high it rings, and how loud that and the thump are. */
const CRASHES = {
  wall: { pitch: 210, ring: 0.45, thump: 1.6 },
  car: { pitch: 390, ring: 0.4, thump: 1 },
  ground: { pitch: 300, ring: 0.15, thump: 1.4 },
};
/** Notes in the scraping, and how loud it is. Ice is smoother than steel. */
const GRINDS = {
  wall: { pitch: [620, 1500, 2900], level: 1 },
  car: { pitch: [900, 2100, 3600], level: 1 },
  ground: { pitch: [450, 1100, 2300], level: 0.8 },
};

type Fall = [from: number, to: number];
/** Up to 1 each way, to have no two sounds the same. */
const either = () => Math.random() * 2 - 1;
const vary = (by: number) => 1 + either() * by;

interface Timing {
  delay?: number;
  /** Seconds to get to full volume. */
  attack?: number;
}

export class Synth {
  readonly #ctx: BaseAudioContext;
  readonly #out: AudioNode;
  readonly #master: GainNode;
  readonly #noise: AudioBuffer;
  readonly #echo: GainNode;
  readonly #engines: GainNode;
  /** Play music into this. It has its own volume, on top of that of everything. */
  readonly music: GainNode;
  #blink: AudioBuffer | null = null;
  /** By type, for each of LOOP_RPMS: pulling, and not. */
  readonly #loops = new Map<number, AudioBuffer[][]>();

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
    this.#master = ctx.createGain();
    reduce.connect(soften).connect(this.#master).connect(ctx.destination);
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

    this.#echo = ctx.createGain();
    this.#echo.gain.value = ECHO;
    const harbour = ctx.createConvolver();
    harbour.buffer = this.#echoes();
    this.#echo.connect(harbour).connect(this.#out);
    this.#engines = ctx.createGain();
    this.#engines.connect(this.#out);
    // Not through what softens the peaks, or explosions would crackle in it.
    this.music = ctx.createGain();
    this.music.connect(this.#master);
    const engineEcho = ctx.createGain();
    engineEcho.gain.value = ENGINE_ECHO / ECHO;
    this.#engines.connect(engineEcho).connect(this.#echo);
  }

  /** Of everything, from 0 to 1. */
  setVolume(volume: number) {
    this.#master.gain.setTargetAtTime(volume, this.#ctx.currentTime, 0.02);
  }

  /** What a click would sound like, between the ships and the warehouses. */
  #echoes() {
    const rate = this.#ctx.sampleRate;
    const buffer = this.#ctx.createBuffer(2, rate * ECHO_SECONDS, rate);
    for (const channel of [0, 1]) {
      const samples = buffer.getChannelData(channel);
      let dull = 0;
      for (let i = 0; i < samples.length; i++) {
        const t = i / samples.length;
        // Higher sounds die away sooner.
        dull += (either() - dull) * (0.5 * (1 - t) ** 2 + 0.03);
        samples[i] = i < rate * 0.02 ? 0 : dull * (1 - t) ** 3;
      }
      for (let i = 0; i < 5; i++) {
        const at = Math.floor(rate * (0.05 + 0.07 * i + Math.random() * 0.05));
        samples[at] += either() * 0.8 / (i + 1);
      }
    }
    return buffer;
  }

  #output({ pan, volume }: Place, isEngine = false) {
    const panner = this.#ctx.createStereoPanner();
    panner.pan.value = pan;
    const gain = this.#ctx.createGain();
    gain.gain.value = volume;
    panner.connect(isEngine ? this.#engines : this.#out);
    if (!isEngine) panner.connect(this.#echo);
    gain.connect(panner);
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
    { delay = 0, attack = 0, q = 0.7 }: Timing & { q?: number } = {},
  ) {
    const start = this.#ctx.currentTime + delay;
    const source = this.#noiseSource(false);
    const filter = this.#filter(type, from, q);
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + seconds);
    const envelope = this.#envelope(level, seconds, start, attack);
    source.connect(filter).connect(envelope).connect(this.#output(place).gain);
    source.start(start, Math.random() * (NOISE_SECONDS - seconds), seconds);
  }

  /** Dies away, from some level. */
  #envelope(level: number, seconds: number, start: number, attack = 0) {
    const node = this.#ctx.createGain();
    node.gain.value = 0;
    if (attack > 0) {
      node.gain.setValueAtTime(0.001, start);
      node.gain.exponentialRampToValueAtTime(level, start + attack);
    } else node.gain.setValueAtTime(level, start);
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
    { delay = 0, attack = 0 }: Timing = {},
  ) {
    const start = this.#ctx.currentTime + delay;
    const source = this.#ctx.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, start);
    source.frequency.exponentialRampToValueAtTime(to, start + seconds);
    const envelope = this.#envelope(level, seconds, start, attack);
    source.connect(envelope).connect(this.#output(place).gain);
    source.start(start);
    source.stop(start + seconds);
  }

  /** Metal being hit: notes that don't fit together. */
  #clang(
    place: Place,
    level: number,
    seconds: number,
    pitch: number,
    delay = 0,
  ) {
    [1, 1.51, 2.27, 3.13, 4.41].forEach((ratio, i) => {
      const note = pitch * ratio * vary(0.03);
      this.#tone(
        place,
        level / (1 + i * 0.6),
        seconds / (1 + i * 0.5),
        "sine",
        [note, note * 0.985],
        { delay },
      );
    });
  }

  beep(last: boolean) {
    const pitch = last ? 880 : 440;
    const middle = { pan: 0, volume: 1 };
    const seconds = last ? 0.9 : 0.35;
    this.#tone(middle, 0.5, seconds, "triangle", [pitch, pitch], {
      attack: 0.008,
    });
    this.#tone(middle, 0.12, seconds, "square", [pitch, pitch], {
      attack: 0.008,
    });
  }

  explosion(place: Place) {
    // The crack and the blast.
    this.#hiss(place, 1.9, 0.07, "highpass", [1000, 600]);
    this.#hiss(place, 2.6, 1, "lowpass", [2800 * vary(0.2), 100]);
    // The thump in your chest. Any longer, and the note sounds like a drum.
    this.#tone(place, 1.6, 0.16, "sine", [120 * vary(0.15), 30]);
    // So the boom is noise too, in uneven waves. Little of it is this low, which
    // is why it's turned up so much.
    this.#hiss(place, 20, 1.2, "lowpass", [130 * vary(0.15), 50], { q: 0.5 });
    for (let i = 0; i < 3; i++) {
      this.#hiss(place, 14 * vary(0.4), 0.8, "lowpass", [120 * vary(0.3), 48], {
        delay: 0.12 + i * 0.17 * vary(0.4),
        attack: 0.05,
        q: 0.5,
      });
    }
    // And the rumble after it.
    this.#hiss(place, 6, 2.9, "lowpass", [240, 50], { attack: 0.12, q: 0.5 });
    // Bits raining down.
    for (let i = 0; i < 9; i++) {
      const delay = 0.35 + Math.random() * 1.3;
      const pitch = 900 + Math.random() * 2600;
      this.#hiss(place, 0.3 * Math.random(), 0.06, "bandpass", [
        pitch,
        pitch * 0.6,
      ], { delay, q: 3 });
    }
    this.#duck(place, 0.2);
  }

  /** Turn down the engines and the music for a moment, to hear something else. */
  #duck({ volume }: Place, seconds: number) {
    const now = this.#ctx.currentTime;
    for (const { gain } of [this.#engines, this.music]) {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(1 - (1 - DUCKED) * volume, now, 0.015);
      gain.setTargetAtTime(1, now + seconds, DUCK_SECONDS);
    }
  }

  /** Something very heavy landing on the road. */
  stomp(place: Place) {
    // The thud, the crunch of ice, and the rumble through the road.
    this.#tone(place, 2, 0.4, "sine", [75 * vary(0.1), 24]);
    this.#hiss(place, 2.4, 0.5, "lowpass", [700 * vary(0.2), 90]);
    this.#hiss(place, 9, 1.3, "lowpass", [110 * vary(0.1), 40], {
      attack: 0.03,
      q: 0.6,
    });
    // Bits of ice coming down.
    for (let i = 0; i < 6; i++) {
      const pitch = 1200 + Math.random() * 2500;
      this.#hiss(place, 0.35 * Math.random(), 0.05, "bandpass", [
        pitch,
        pitch * 0.7,
      ], { delay: 0.25 + Math.random() * 0.8, q: 4 });
    }
  }

  /** A snake being killed: a last hiss, and a wet slap. */
  splat(place: Place) {
    this.#hiss(place, 1.5, 0.35, "highpass", [3000, 6000], { q: 0.7 });
    this.#hiss(place, 2, 0.25, "lowpass", [900, 150], { q: 2 });
    this.#tone(place, 1, 0.2, "sine", [220 * vary(0.1), 50]);
  }

  /** Fave going to pieces: a crack, and then bones all over the road. */
  bones(place: Place) {
    this.#hiss(place, 2, 0.12, "bandpass", [2400, 700], { q: 1.5 });
    this.#tone(place, 1, 0.18, "triangle", [320 * vary(0.1), 90]);
    for (let i = 0; i < 9; i++) {
      const pitch = 500 + Math.random() * 700;
      this.#tone(place, 0.5 * Math.random(), 0.06, "triangle", [
        pitch,
        pitch * 0.8,
      ], { delay: 0.15 + Math.random() * 0.8 });
    }
  }

  /** Fave jumping: a bellow from something very big and not at all friendly. */
  roar(place: Place) {
    const pitch = 62 * vary(0.12);
    // Rough notes that don't sit well together, rising, then breaking away.
    [1, 1.49, 2.03, 2.97, 4.02].forEach((ratio, i) => {
      const note = pitch * ratio;
      const level = 1 / (1 + i * 0.6);
      this.#tone(place, level, 0.8, "sawtooth", [note * 0.75, note * 1.3], {
        attack: 0.07,
      });
      this.#tone(
        place,
        level * 0.8,
        1.2,
        "sawtooth",
        [note * 1.3, note * 0.55],
        {
          delay: 0.55,
          attack: 0.12,
        },
      );
    });
    // The breath behind it, and the chest it comes from.
    this.#hiss(place, 2.2, 1.5, "bandpass", [700 * vary(0.2), 160], {
      attack: 0.1,
      q: 1.3,
    });
    this.#hiss(place, 6, 1.6, "lowpass", [160, 60], { attack: 0.15, q: 0.6 });
  }

  bullet(place: Place) {
    const pitch = vary(0.1);
    this.#hiss(place, 0.75, 0.03, "highpass", [2600, 1500]);
    this.#hiss(place, 0.95, 0.1, "bandpass", [1900 * pitch, 420]);
    this.#tone(place, 0.65, 0.08, "triangle", [210 * pitch, 58]);
  }

  shotgun(place: Place) {
    this.#hiss(place, 1.7, 0.05, "highpass", [1800, 900]);
    this.#hiss(place, 2, 0.5, "lowpass", [5200, 180]);
    this.#tone(place, 1.3, 0.3, "sine", [150, 38]);
    // Reloading.
    for (const [delay, pitch] of [[0.42, 1500], [0.56, 1050]]) {
      this.#hiss(place, 0.5, 0.05, "bandpass", [pitch, pitch * 0.7], {
        delay,
        q: 4,
      });
      this.#clang(place, 0.07, 0.09, pitch * 0.8, delay);
    }
  }

  /** A laser going off, after charging. */
  laser(place: Place) {
    // The snap, the scream, and the weight of it.
    this.#hiss(place, 2, 0.06, "highpass", [2200, 900]);
    for (const detune of [1, 1.012, 0.5]) {
      this.#tone(place, 0.4, 0.95, "sawtooth", [
        1500 * detune * vary(0.02),
        70 * detune,
      ]);
    }
    this.#tone(place, 1.4, 0.7, "sine", [170, 32]);
    this.#hiss(place, 9, 1.1, "lowpass", [220, 55], { q: 0.5 });
    this.#hiss(place, 1.1, 1, "bandpass", [4200, 500], { q: 1.5 });
    // Crackles as the air settles.
    for (let i = 0; i < 12; i++) {
      const pitch = 2500 + Math.random() * 4000;
      this.#hiss(place, 0.35 * Math.random(), 0.03, "bandpass", [
        pitch,
        pitch * 0.7,
      ], { delay: 0.4 + Math.random() * 0.9, q: 5 });
    }
  }

  /** The snake: a long hiss, and a rattle under it. */
  snake(place: Place) {
    this.#hiss(place, 2, 1.5, "highpass", [3200, 4600], { attack: 0.12 });
    this.#hiss(place, 2.4, 1.3, "bandpass", [5200 * vary(0.1), 2600], {
      attack: 0.06,
      q: 1.5,
    });
    for (let i = 0; i < 22; i++) {
      this.#hiss(place, 1.1, 0.03, "bandpass", [2300 * vary(0.1), 1700], {
        delay: i * 0.045,
        q: 4,
      });
    }
  }

  /** And its head running into a car. */
  bite(place: Place) {
    this.#tone(place, 1.4, 0.25, "sine", [170 * vary(0.1), 45]);
    this.#hiss(place, 1.8, 0.16, "lowpass", [2600, 300]);
    this.#hiss(place, 1.2, 0.4, "highpass", [4200, 3000], { attack: 0.03 });
  }

  /** As if in slow motion: see bionic.ts. */
  blink(place: Place) {
    const source = this.#ctx.createBufferSource();
    source.buffer = this.#recordBlink();
    source.playbackRate.value = vary(0.03);
    const gain = this.#ctx.createGain();
    gain.gain.value = BLINK_LEVEL;
    source.connect(gain).connect(this.#output(place).gain);
    source.start();
    this.#duck(place, BLINK_DUCK);
  }

  #recordBlink() {
    if (!this.#blink) {
      const samples = recordBionic();
      this.#blink = this.#ctx.createBuffer(1, samples.length, BIONIC_RATE);
      this.#blink.copyToChannel(samples, 0);
    }
    return this.#blink;
  }

  mortar(place: Place) {
    // Hollow, like the tube that it is.
    this.#tone(place, 1.5, 0.34, "sine", [240 * vary(0.05), 62]);
    this.#hiss(place, 2.2, 0.28, "bandpass", [330, 170], { q: 5 });
    this.#hiss(place, 0.7, 0.05, "highpass", [1300, 900]);
    this.#hiss(place, 0.3, 0.7, "bandpass", [1500, 500], { attack: 0.05 });
  }

  oil(place: Place) {
    this.#hiss(place, 0.8, 0.5, "lowpass", [800, 140], { attack: 0.03 });
    for (let i = 0; i < 4; i++) {
      const pitch = 150 * vary(0.25);
      this.#tone(place, 0.5, 0.13, "sine", [pitch, pitch * 2.3], {
        delay: i * 0.1,
        attack: 0.02,
      });
    }
  }

  mine(place: Place) {
    this.#tone(place, 0.8, 0.1, "triangle", [190, 80]);
    this.#clang(place, 0.3, 0.22, 520);
    for (const delay of [0.2, 0.34]) {
      this.#tone(place, 0.2, 0.07, "square", [1500, 1500], { delay });
    }
  }

  /** A big iron ball hitting something, with a force from 0 to 1. */
  knock({ pan, volume }: Place, force: number) {
    const place = { pan, volume: volume * (0.2 + 0.8 * force) };
    this.#tone(place, 1.6, 0.35, "sine", [95 * vary(0.1), 34]);
    this.#clang(place, 0.35, 0.9, 165 * vary(0.08));
    this.#hiss(place, 1, 0.08, "lowpass", [1800, 300]);
  }

  /** A car hitting something, with a force from 0 to 1. */
  crash({ pan, volume }: Place, against: Rubbed, force: number) {
    const place = { pan, volume: volume * (0.25 + 0.75 * force) };
    const { pitch, ring, thump } = CRASHES[against];
    const long = 0.5 + 0.5 * force;
    // The thump, the crunch of the bodywork, and whatever rings.
    this.#tone(place, thump, 0.3 * long, "sine", [130 * vary(0.15), 42]);
    this.#hiss(place, 1.9, 0.32 * long, "lowpass", [
      (900 + 3000 * force) * vary(0.2),
      200,
    ]);
    this.#clang(place, ring, 0.4 * long, pitch * vary(0.2));
    // Parts and glass that rattle, after harder ones.
    for (let i = 0; i < Math.round(7 * force); i++) {
      const note = 1500 + Math.random() * 2800;
      this.#hiss(place, 0.6 * Math.random(), 0.05, "bandpass", [
        note,
        note * 0.7,
      ], { delay: 0.05 + Math.random() * 0.35, q: 5 });
    }
  }

  /** Something as big as a car, falling into the sea. */
  splash(place: Place) {
    // The slap, the thump, the water thrown up, and then coming back down.
    this.#hiss(place, 1.6, 0.09, "bandpass", [1700 * vary(0.15), 600]);
    this.#tone(place, 1.5, 0.45, "sine", [105 * vary(0.1), 34]);
    this.#hiss(place, 2, 1, "lowpass", [2600 * vary(0.15), 260], {
      attack: 0.03,
    });
    this.#hiss(place, 0.6, 1.9, "bandpass", [3200 * vary(0.1), 1300], {
      attack: 0.35,
    });
    for (let i = 0; i < 14; i++) {
      const pitch = 1100 + Math.random() * 2200;
      this.#hiss(place, 0.5 * Math.random(), 0.07, "bandpass", [
        pitch,
        pitch * 0.6,
      ], { delay: 0.6 + Math.random() * 1.2, q: 4 });
    }
    // Air bubbling up from the car as it sinks.
    for (let i = 0; i < 9; i++) {
      const pitch = 130 + Math.random() * 230;
      this.#tone(place, 0.35 * vary(0.4), 0.11, "sine", [pitch, pitch * 2], {
        delay: 0.5 + i * 0.15 * vary(0.4),
        attack: 0.02,
      });
    }
  }

  /** Hits everyone alike, so it comes from nowhere in particular. */
  flashbang() {
    const middle = { pan: 0, volume: 1 };
    this.#hiss(middle, 2, 0.06, "highpass", [900, 1500]);
    this.#hiss(middle, 1.4, 0.4, "highpass", [500, 2500]);
    this.#tone(middle, 1, 0.3, "sine", [130, 45]);
    this.#tone(middle, 0.12, 2.8, "sine", [3400, 3300]);
  }

  /** Of a type of engine: as pairs, pulling and not. */
  #loop(type: number, i: number) {
    const loops = this.#loops.get(type) ?? [];
    this.#loops.set(type, loops);
    return loops[i] ??= [true, false].map((pulls) => {
      const samples = recordLoop(ENGINE_TYPES[type], LOOP_RPMS[i], pulls);
      const buffer = this.#ctx.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      return buffer;
    });
  }

  /**
   * Record a little of what engines and blinks need. Call it every frame, or the
   * first ones make the game stop for a moment.
   */
  prepare() {
    for (const type of ENGINE_TYPES.keys()) {
      for (const i of LOOP_RPMS.keys()) {
        if (this.#loops.get(type)?.[i]) continue;
        this.#loop(type, i);
        return;
      }
    }
    this.#recordBlink();
  }

  /** There are a few types. Engines of the same type can be detuned. */
  engine(type: number, detune: number): EngineVoice {
    const ctx = this.#ctx;
    const mix = ctx.createGain();
    // Engines further away sound duller.
    const filter = this.#filter("lowpass", 2000, 0.5);
    const { gain, panner } = this.#output({ pan: 0, volume: 0 }, true);
    mix.connect(filter).connect(gain);
    const now = ctx.currentTime;
    const loops = LOOP_RPMS.map((_, i) =>
      this.#loop(type % ENGINE_TYPES.length, i).map((buffer) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const level = ctx.createGain();
        level.gain.value = 0;
        source.connect(level).connect(mix);
        source.start(now, Math.random() * buffer.duration);
        return { source, level };
      })
    );
    const whistle = ctx.createOscillator();
    const whistling = ctx.createGain();
    whistling.gain.value = 0;
    whistle.connect(whistling).connect(mix);
    whistle.start();

    return {
      update: ({ pan, volume }, revs, load) => {
        const now = ctx.currentTime;
        const follow = (param: AudioParam, value: number, time = 0.02) =>
          param.setTargetAtTime(value, now, time);
        follow(gain.gain, volume * (0.5 + 0.3 * load + 0.2 * revs));
        follow(panner.pan, pan, FOLLOW);
        follow(
          filter.frequency,
          (1500 + 11000 * Math.min(1, volume * 1.6)) *
            (0.55 + 0.45 * load),
        );
        const rpm = rpmAt(revs) * detune;
        LOOP_RPMS.forEach((own, i) => {
          const share = blendAt(rpm, i);
          for (const [j, { source, level }] of loops[i].entries()) {
            follow(source.playbackRate, rpm / own);
            const part = j === 0 ? load : 1 - load;
            follow(level.gain, share * Math.sqrt(part) * (j === 0 ? 1 : 0.75));
          }
        });
        follow(whistle.frequency, 2600 + 5200 * revs, FOLLOW);
        follow(whistling.gain, 0.022 * load * revs ** 2, 0.12);
      },
      stop: () => {
        const now = ctx.currentTime;
        gain.gain.setTargetAtTime(0, now, FOLLOW);
        const end = now + FOLLOW * 6;
        for (const { source } of loops.flat()) source.stop(end);
        whistle.stop(end);
        whistle.onended = () => panner.disconnect();
      },
    };
  }

  /** Makes something waver, at random. */
  #flutter(target: AudioParam, speed: number, depth: number) {
    const source = this.#noiseSource(true);
    source.playbackRate.value = speed;
    const slow = this.#filter("lowpass", 14);
    const amount = this.#ctx.createGain();
    amount.gain.value = depth;
    source.connect(slow).connect(amount).connect(target);
    return source;
  }

  missile(): Voice {
    const roar = this.#noiseSource(true);
    const body = this.#filter("lowpass", 330, 0.8);
    const hiss = this.#noiseSource(true);
    const top = this.#filter("bandpass", 900);
    const faint = this.#ctx.createGain();
    faint.gain.value = 0.12;
    const mix = this.#ctx.createGain();
    mix.gain.value = 1.7;
    roar.connect(body).connect(mix);
    hiss.connect(top).connect(faint).connect(mix);
    const flutter = this.#flutter(mix.gain, 1, 7);
    return this.#voice([roar, hiss, flutter], mix);
  }

  flame(): Voice {
    const roar = this.#noiseSource(true);
    const filter = this.#filter("lowpass", 900, 1);
    const mix = this.#ctx.createGain();
    mix.gain.value = 1.2;
    roar.connect(filter).connect(mix);
    const gusts = this.#flutter(filter.frequency, 1, 9000);
    const flutter = this.#flutter(mix.gain, 0.8, 9);
    return this.#voice([roar, gusts, flutter], mix);
  }

  /** A starting boost: low and steady, as hissing sounds like slipping tyres. */
  boost(): Voice {
    const roar = this.#noiseSource(true);
    roar.playbackRate.value = 0.5;
    const filter = this.#filter("lowpass", 260, 1);
    const mix = this.#ctx.createGain();
    mix.gain.value = 2;
    roar.connect(filter).connect(mix);
    return this.#voice([roar], mix);
  }

  /** A quadcopter: four little motors that whine higher the harder they work. */
  rotors(): Voice {
    const mix = this.#ctx.createGain();
    const filter = this.#filter("lowpass", ROTOR_TONE[0], 1.5);
    filter.connect(mix);
    // Never quite in step, so they beat against each other.
    const motors = [0.96, 0.99, 1.017, 1.05].map((ratio) => {
      const motor = this.#ctx.createOscillator();
      motor.type = "sawtooth";
      const detune = ratio * vary(0.01);
      motor.frequency.value = ROTOR_PITCH[0] * detune;
      const level = this.#ctx.createGain();
      level.gain.value = 0.16;
      motor.connect(level).connect(filter);
      return { motor, detune };
    });
    // The air that they chop.
    const air = this.#noiseSource(true);
    const rush = this.#filter("bandpass", 1300, 0.7);
    const blowing = this.#ctx.createGain();
    blowing.gain.value = 0.1;
    air.connect(rush).connect(blowing).connect(mix);
    mix.gain.value = ROTOR_LEVEL[0];
    const sources = motors.map(({ motor }) => motor);
    const voice = this.#voice([...sources, air], mix);
    let busyUntil = 0;
    let hasLaunched = false;
    return {
      update: (place, wanted = 0) => {
        const now = this.#ctx.currentTime;
        if (wanted > 0) {
          if (wanted > 1 && !hasLaunched) this.#liftOff(place);
          else if (now >= busyUntil) this.#kickIn(place);
          hasLaunched = wanted > 1;
          busyUntil = now + ROTOR_BURST;
        }
        const effort = now < busyUntil ? 1 : 0;
        const follow = (param: AudioParam, [idle, full]: [number, number]) =>
          param.setTargetAtTime(idle + (full - idle) * effort, now, SPOOL);
        for (const { motor, detune } of motors) {
          const [idle, full] = ROTOR_PITCH;
          follow(motor.frequency, [idle * detune, full * detune]);
        }
        follow(filter.frequency, ROTOR_TONE);
        follow(blowing.gain, [0.1, 0.7]);
        follow(mix.gain, ROTOR_LEVEL);
        voice.update(place);
      },
      stop: () => voice.stop(),
    };
  }

  /** A quadcopter throwing its car upwards: a thump, and a rising scream. */
  #liftOff(place: Place) {
    this.#tone(place, 1.2, 0.2, "sine", [150, 45]);
    this.#tone(place, 1, 0.6, "sawtooth", [240, 1300], { attack: 0.02 });
    this.#hiss(place, 3, 0.8, "bandpass", [500, 3200], { attack: 0.04 });
  }

  /** A quadcopter waking up: two quick beeps, over a rising whirr. */
  #kickIn(place: Place) {
    for (const delay of [0, 0.1]) {
      this.#tone(place, 0.7, 0.07, "square", [1760, 1760], {
        delay,
        attack: 0.004,
      });
    }
    this.#tone(place, 0.8, 0.3, "sawtooth", [160, 900], { attack: 0.03 });
    this.#hiss(place, 1.6, 0.4, "bandpass", [700, 2600], { attack: 0.08 });
  }

  /** A laser charging: a hum that climbs, for this many seconds. */
  charge(seconds: number): Voice {
    const now = this.#ctx.currentTime;
    const mix = this.#ctx.createGain();
    mix.gain.setValueAtTime(0.12, now);
    mix.gain.linearRampToValueAtTime(0.5, now + seconds);
    const filter = this.#filter("lowpass", 500, 3);
    filter.frequency.setValueAtTime(500, now);
    filter.frequency.exponentialRampToValueAtTime(5200, now + seconds);
    filter.connect(mix);
    const notes = [1, 1.008, 1.5].map((ratio) => {
      const note = this.#ctx.createOscillator();
      note.type = "sawtooth";
      note.frequency.setValueAtTime(110 * ratio, now);
      note.frequency.exponentialRampToValueAtTime(880 * ratio, now + seconds);
      note.connect(filter);
      return note;
    });
    // It throbs, faster and faster.
    const throb = this.#ctx.createOscillator();
    throb.frequency.setValueAtTime(5, now);
    throb.frequency.linearRampToValueAtTime(26, now + seconds);
    const depth = this.#ctx.createGain();
    depth.gain.value = 0.1;
    throb.connect(depth).connect(mix.gain);
    return this.#voice([...notes, throb], mix);
  }

  /** Air rushing past, in gusts. The louder it gets, the higher it sounds. */
  wind(): Voice {
    const air = this.#noiseSource(true);
    const body = this.#filter("bandpass", 350, 0.6);
    const top = this.#filter("bandpass", 1100, 1.2);
    const faint = this.#ctx.createGain();
    faint.gain.value = 0.35;
    const mix = this.#ctx.createGain();
    mix.gain.value = 1;
    air.connect(body).connect(mix);
    air.connect(top).connect(faint).connect(mix);
    const gusts = this.#flutter(mix.gain, 0.3, 6);
    const voice = this.#voice([air, gusts], mix);
    return {
      update: (place) => {
        const now = this.#ctx.currentTime;
        const { volume } = place;
        body.frequency.setTargetAtTime(350 + 450 * volume, now, FOLLOW);
        top.frequency.setTargetAtTime(1100 + 1300 * volume, now, FOLLOW);
        voice.update(place);
      },
      stop: () => voice.stop(),
    };
  }

  /** A helicopter: blades that chop the air. Far away, only the thuds carry. */
  helicopter(): Voice {
    const ctx = this.#ctx;
    /** A short pulse for each blade that passes. */
    const pulses = (sharpness: number) => {
      const source = ctx.createOscillator();
      const real = new Float32Array(sharpness + 1).fill(1);
      real[0] = 0;
      source.setPeriodicWave(
        ctx.createPeriodicWave(real, new Float32Array(sharpness + 1)),
      );
      source.frequency.value = CHOPS;
      return source;
    };
    const mix = ctx.createGain();
    const thuds = pulses(14);
    const deep = this.#filter("lowpass", THUD_TONE, 0.8);
    const thudding = ctx.createGain();
    thudding.gain.value = 1.3;
    thuds.connect(deep).connect(thudding).connect(mix);
    // Air, louder with each blade.
    const chops = pulses(5);
    const chopping = ctx.createGain();
    chopping.gain.value = 0.55;
    const air = this.#noiseSource(true);
    const swish = this.#filter("lowpass", 700, 0.7);
    const gate = ctx.createGain();
    gate.gain.value = 0.3;
    chops.connect(chopping).connect(gate.gain);
    air.connect(swish).connect(gate).connect(mix);
    const turbine = ctx.createOscillator();
    turbine.type = "triangle";
    turbine.frequency.value = TURBINE;
    const whine = ctx.createGain();
    whine.gain.value = 0;
    turbine.connect(whine).connect(mix);
    const voice = this.#voice([thuds, chops, air, turbine], mix);
    return {
      update: (place, pitch = 1) => {
        const now = ctx.currentTime;
        for (
          const [param, usual] of [
            [thuds.frequency, CHOPS],
            [chops.frequency, CHOPS],
            [deep.frequency, THUD_TONE],
            [turbine.frequency, TURBINE],
            [air.playbackRate, 1],
          ] as const
        ) param.setTargetAtTime(usual * pitch, now, 0.1);
        const near = Math.min(1, place.volume);
        swish.frequency.setTargetAtTime(350 + 2600 * near, now, 0.2);
        whine.gain.setTargetAtTime(0.09 * near, now, 0.2);
        voice.update(place);
      },
      stop: () => voice.stop(),
    };
  }

  /** A cold wind over empty ice: a low moan, and a howl that comes and goes. */
  lonelyWind(): Voice {
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const mix = ctx.createGain();
    mix.gain.setValueAtTime(0, now);
    mix.gain.linearRampToValueAtTime(1, now + 3);
    const air = this.#noiseSource(true);
    const sources: AudioScheduledSourceNode[] = [air];
    /** Slowly up and down. These never line up, so it doesn't repeat. */
    const drift = (target: AudioParam, seconds: number, depth: number) => {
      const wave = ctx.createOscillator();
      wave.frequency.value = 1 / seconds;
      const amount = ctx.createGain();
      amount.gain.value = depth;
      wave.connect(amount).connect(target);
      sources.push(wave);
    };
    const low = this.#filter("lowpass", 230, 0.6);
    const rumble = ctx.createGain();
    rumble.gain.value = 0.5;
    drift(rumble.gain, 13, 0.25);
    air.connect(low).connect(rumble).connect(mix);
    for (
      const [note, level, slow, slower] of [
        [330, 1.5, 9.7, 23],
        [520, 1.1, 7.3, 17],
        [910, 0.5, 5.9, 29],
      ]
    ) {
      // Narrow enough to whistle.
      const howl = this.#filter("bandpass", note, 11);
      drift(howl.frequency, slow, note * 0.13);
      drift(howl.frequency, slower, note * 0.16);
      const swell = ctx.createGain();
      swell.gain.value = level * 0.55;
      drift(swell.gain, slow * 1.37, level * 0.45);
      air.connect(howl).connect(swell).connect(mix);
    }
    return this.#voice(sources, mix);
  }

  /** Bodywork that scrapes along something, higher as it gets louder. */
  grind(against: Rubbed): Voice {
    const { pitch, level } = GRINDS[against];
    const notes = pitch.map((p) => p * vary(0.08));
    const scrape = this.#noiseSource(true);
    const mix = this.#ctx.createGain();
    mix.gain.value = level;
    const filters = notes.map((note) => {
      const filter = this.#filter("bandpass", note, 3);
      scrape.connect(filter).connect(mix);
      return filter;
    });
    const judder = this.#flutter(mix.gain, 2.5, 12 * level);
    const voice = this.#voice([scrape, judder], mix);
    return {
      update: (place) => {
        const now = this.#ctx.currentTime;
        filters.forEach(({ frequency }, i) => {
          const note = notes[i] * (0.8 + 0.4 * Math.min(1, place.volume));
          frequency.setTargetAtTime(note, now, FOLLOW);
        });
        voice.update(place);
      },
      stop: () => voice.stop(),
    };
  }

  /** The fuse of a bomb, fizzing. */
  fuse(): Voice {
    const fizz = this.#noiseSource(true);
    const filter = this.#filter("highpass", 4200);
    const mix = this.#ctx.createGain();
    mix.gain.value = 0.7;
    fizz.connect(filter).connect(mix);
    const crackle = this.#flutter(mix.gain, 3, 9);
    return this.#voice([fizz, crackle], mix);
  }

  /** An iron ball rolling on ice: a deep rumble. */
  roll(): Voice {
    const rumble = this.#noiseSource(true);
    rumble.playbackRate.value = 0.6;
    const filter = this.#filter("lowpass", 170, 1.5);
    const mix = this.#ctx.createGain();
    mix.gain.value = 3;
    rumble.connect(filter).connect(mix);
    const lumps = this.#flutter(mix.gain, 0.8, 14);
    return this.#voice([rumble, lumps], mix);
  }

  /** Wheels that slide sideways on ice: a crisp hiss, over a low rumble. */
  skid(): Voice {
    const ice = this.#noiseSource(true);
    const hiss = this.#filter("bandpass", 2700 * vary(0.1), 0.9);
    const rumble = this.#filter("lowpass", 240);
    const mix = this.#ctx.createGain();
    mix.gain.value = 0.8;
    ice.connect(hiss).connect(mix);
    ice.connect(rumble).connect(mix);
    const grit = this.#flutter(mix.gain, 1.5, 6);
    return this.#voice([ice, grit], mix);
  }

  #voice(
    sources: AudioScheduledSourceNode[],
    last: AudioNode,
  ): Voice {
    const { gain, panner } = this.#output({ pan: 0, volume: 0 });
    last.connect(gain);
    for (const s of sources) s.start();
    return {
      update: ({ pan, volume }) => {
        const now = this.#ctx.currentTime;
        gain.gain.setTargetAtTime(volume, now, FOLLOW);
        panner.pan.setTargetAtTime(pan, now, FOLLOW);
      },
      stop: () => {
        const now = this.#ctx.currentTime;
        gain.gain.setTargetAtTime(0, now, FOLLOW);
        for (const s of sources) s.stop(now + FOLLOW * 6);
      },
    };
  }
}

/** How much of a loop to use. Two next to each other are as loud as one. */
function blendAt(rpm: number, loop: number) {
  const last = LOOP_RPMS.length - 1;
  const [below, own, above] = [loop - 1, loop, loop + 1].map((i) =>
    Math.log(LOOP_RPMS[i] ?? 1)
  );
  const at = Math.log(rpm);
  if (at < own) {
    if (loop === 0) return 1;
    return at <= below
      ? 0
      : Math.sin(Math.PI / 2 * (at - below) / (own - below));
  }
  if (loop === last) return 1;
  return at >= above ? 0 : Math.cos(Math.PI / 2 * (at - own) / (above - own));
}
