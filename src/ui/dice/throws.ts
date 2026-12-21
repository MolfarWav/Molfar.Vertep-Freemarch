// Ways to throw the dice. Each says how a die travels from its start to its place and how many whole turns the cube
// makes on the way; where it lands and which number shows are not its business. `s` is the die's size in pixels,
// `side` is -1 for the left die and 1 for the right one. x and y run over the tray, z lifts the die off it.
export interface Throw {
  ms: number;
  /** Whole turns around the cube's x and y axes. */
  turns: [number, number];
  path: (s: number, side: number) => Keyframe[];
}

// No opacity here: anything below 1 on a die's parent flattens the cube.
const at = (x: number, y: number, z: number, offset: number, easing = "ease-in-out"): Keyframe =>
  ({ transform: `translate3d(${x}px, ${y}px, ${z}px)`, offset, easing });

export const THROWS: Record<string, Throw> = {
  // thrown in from both sides
  toss: {
    ms: 1400,
    turns: [2, 1],
    path: (s, side) => [
      at(side * 3 * s, -0.6 * s, s, 0, "ease-in"),
      at(side * 1.4 * s, 0.5 * s, 0, 0.3, "ease-out"),
      at(side * 0.6 * s, 0, 1.4 * s, 0.5, "ease-in"),
      at(side * -0.1 * s, -0.1 * s, 0, 0.74, "ease-out"),
      at(0, 0, 0.45 * s, 0.86, "ease-in"),
      at(0, 0, 0, 1),
    ],
  },
  // dropped from the hand above the tray
  drop: {
    ms: 1300,
    turns: [1, 1],
    path: (s, side) => [
      at(side * 0.4 * s, -0.3 * s, 3.2 * s, 0, "ease-in"),
      at(side * 0.1 * s, 0, 0, 0.4, "ease-out"),
      at(side * -0.2 * s, 0, 1.2 * s, 0.57, "ease-in"),
      at(0, 0, 0, 0.73, "ease-out"),
      at(0, 0, 0.35 * s, 0.86, "ease-in"),
      at(0, 0, 0, 1),
    ],
  },
  // rolled across the tray, both from the left
  across: {
    ms: 1500,
    turns: [1, 3],
    path: (s, side) => [
      at(-3 * s + side * 0.5 * s, side * 0.4 * s, 0.6 * s, 0, "ease-in"),
      at(-2 * s, side * 0.3 * s, 0, 0.22, "ease-out"),
      at(-1.1 * s, side * 0.2 * s, 0.9 * s, 0.4, "ease-in"),
      at(-0.4 * s, 0, 0, 0.6, "ease-out"),
      at(-0.15 * s, 0, 0.3 * s, 0.74, "ease-in"),
      at(0, 0, 0, 1, "ease-out"),
    ],
  },
  // shaken together in the middle, then let go
  shake: {
    ms: 1600,
    turns: [2, 2],
    path: (s, side) => {
      const mid = side * -0.55 * s;
      return [
        at(mid, 0, s, 0),
        at(mid - 0.35 * s, -0.2 * s, 1.2 * s, 0.09),
        at(mid + 0.35 * s, 0.15 * s, s, 0.18),
        at(mid - 0.3 * s, 0.2 * s, 1.2 * s, 0.27),
        at(mid + 0.3 * s, -0.15 * s, s, 0.36, "ease-out"),
        at(side * 0.7 * s, -0.8 * s, 1.7 * s, 0.55, "ease-in"),
        at(side * 0.2 * s, 0.25 * s, 0, 0.78, "ease-out"),
        at(0, 0, 0.3 * s, 0.89, "ease-in"),
        at(0, 0, 0, 1),
      ];
    },
  },
  // lifted, spun like a top, set down
  spin: {
    ms: 1500,
    turns: [0, 4],
    path: (s, side) => [
      at(0, 0, 0, 0, "ease-out"),
      at(side * 0.25 * s, -0.2 * s, 1.9 * s, 0.3),
      at(side * -0.25 * s, 0.1 * s, 1.9 * s, 0.6, "ease-in"),
      at(0, 0, 0, 0.8, "ease-out"),
      at(0, 0, 0.3 * s, 0.9, "ease-in"),
      at(0, 0, 0, 1),
    ],
  },
};

let last = "";
/** A way of throwing, never the same one twice running. */
export function pickThrow(): Throw {
  const names = Object.keys(THROWS).filter((n) => n !== last);
  last = names[Math.floor(Math.random() * names.length)];
  return THROWS[last];
}
