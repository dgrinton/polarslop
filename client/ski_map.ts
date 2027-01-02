/** Where the ski lifts and the pistes are, on the side of the town. */

type Spot = readonly [x: number, z: number];

const BLUE = 0x2767b5;
const RED = 0xc9342b;
const BLACK = 0x22262b;
/**
 * From the top down. Each starts by the top of a lift, or by the street, and ends
 * at the bottom of one, without crossing the road: see LIFTS.
 */
export const PISTES: { color: number; half: number; path: Spot[] }[] = [
  // From the summit straight down to the town.
  {
    ...{ color: RED, half: 8 },
    path: [[76, 47], [79, 20], [82, -25], [96, -58], [116, -82], [140, -93]],
  },
  // The long way round to the same place, past the top of the short lift.
  {
    ...{ color: BLUE, half: 8 },
    path: [
      ...[[62, 58], [50, 20], [45, -20], [41, -62], [54, -84]] as Spot[],
      ...[[80, -92], [108, -91], [140, -93]] as Spot[],
    ],
  },
  // From the street by the clock tower into the bowl.
  {
    ...{ color: BLACK, half: 7 },
    path: [[160, -40], [176, -33], [190, -25], [200, -18]],
  },
];

/** From the bottom to the top of each. The runs join them up. */
export const LIFTS: { from: Spot; to: Spot }[] = [
  // From the middle of the town over the bend by the clock tower, to the summit.
  { from: [153, -94], to: [78, 70] },
  // Out of the bowl, over the road at the lookout, to the summit.
  { from: [208, -14], to: [94, 58] },
  // From the lower side of the town over its street, to halfway down the long run.
  { from: [98, -158], to: [62, -56] },
];
