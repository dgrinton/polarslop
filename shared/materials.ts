/** What the ground is made of, and how well tyres hold on to it. */

export interface Grip {
  /**
   * How hard the tyres can push the car, all together, in m/s². Each axle has
   * half of it, and shares that between cornering and changing speed.
   */
  grip: number;
  /** Tyres push hardest when they slide at this angle, in radians. */
  peakSlip: number;
  /**
   * Past that they let go, down to this part of their grip. The lower it is, the
   * more suddenly that happens, and the harder it is to catch.
   */
  slidingGrip: number;
  /**
   * The rear tyres have this many times the grip of the front ones. The lower it
   * is, the sooner the tail slides out. The higher, the more cars run wide.
   */
  rearGrip: number;
  /**
   * How much weight moves onto the front wheels when slowing down. 1 is what a
   * car this tall would really do. The higher, the more braking in a turn swings
   * the tail out.
   */
  weightTransfer: number;
}

export interface Material extends Grip {
  /** Spinning wheels throw up bits of it. On firm ground, they smoke. */
  loose: boolean;
}

export const MATERIALS = {
  /** Long, smooth slides. */
  ice: {
    grip: 18,
    peakSlip: 0.2,
    slidingGrip: 0.9,
    rearGrip: 0.95,
    weightTransfer: 1,
    loose: true,
  },
  /** Packed down: it gives a little, but predictably. */
  snow: {
    grip: 25,
    peakSlip: 0.18,
    slidingGrip: 0.85,
    rearGrip: 1.15,
    weightTransfer: 0.6,
    loose: true,
  },
  /** A cleared road: lots of grip, but the throttle brings the tail out. */
  asphalt: {
    grip: 30,
    peakSlip: 0.15,
    slidingGrip: 0.8,
    rearGrip: 1.05,
    weightTransfer: 0.6,
    loose: false,
  },
  concrete: {
    grip: 32,
    peakSlip: 0.14,
    slidingGrip: 0.75,
    rearGrip: 1.3,
    weightTransfer: 0.6,
    loose: false,
  },
  /** Beside the mountain road: cars ride up it, but slide back down. */
  rock: {
    grip: 16,
    peakSlip: 0.15,
    slidingGrip: 0.8,
    rearGrip: 1.1,
    weightTransfer: 0.6,
    loose: false,
  },
  /** It slows nobody down, but there's little to hold on to. */
  grass: {
    grip: 17,
    peakSlip: 0.2,
    slidingGrip: 0.85,
    rearGrip: 1,
    weightTransfer: 0.6,
    loose: true,
  },
} satisfies Record<string, Material>;

export type MaterialName = keyof typeof MATERIALS;
