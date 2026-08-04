import type { AuthoredTrack } from "@/tracks/types";

/**
 * Four corners around a city block, none of them alike, and a wall on the far
 * side. 1200.5 m, closing at 0.000 m with a zero net rise — authored to close,
 * never auto-corrected.
 *
 * Validated on issue #9. The comments are load-bearing: the 30 m at element 10
 * is the only braking room T4 gets, and it is coupled to the lap closing.
 */
export const THE_BLOCK: AuthoredTrack = {
  slug: "block-crit",
  name: "The Block",
  description:
    "Four corners around a city block, none of them alike, and a wall on the far side.",
  elements: [
    { kind: "straight", m: 150, pct: -5 }, //  1  drop away from the line
    { kind: "corner", r: 8, turnDeg: 90, pct: 0, gateKph: 18, leadM: 95 }, //  2  T1 — arms at 55 m, the hardest gate on the lap
    { kind: "straight", m: 286, pct: 0 }, //  3  back straight
    { kind: "corner", r: 18, turnDeg: 90, pct: 0, gateKph: 24, leadM: 55 }, //  4  T2
    { kind: "straight", m: 180, pct: -2.5 }, //  5  false flat down
    { kind: "straight", m: 67, pct: 0 }, //  6  levels out before T3
    { kind: "corner", r: 40, turnDeg: 90, pct: 0, gateKph: 48, leadM: 25 }, //  7  T3 — the sweeper; gate sits above arrival speed, so it never fires
    { kind: "straight", m: 80, pct: 0 }, //  8  run to the wall
    { kind: "straight", m: 150, pct: 8 }, //  9  the wall
    { kind: "straight", m: 30, pct: 0 }, // 10  crest — T4's lead is exactly this
    { kind: "corner", r: 12, turnDeg: 90, pct: 0, gateKph: 27, leadM: 30 }, // 11  T4 — the climb dumps you under the gate, so it never fires
    { kind: "straight", m: 135, pct: 0 }, // 12  sprint to the line
  ],
};
