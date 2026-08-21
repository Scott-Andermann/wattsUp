/**
 * The authored unit of a track. A track is written as ordered elements; the
 * grade profile, the corner table and the 2-D map polyline are all derived
 * from them, never authored alongside them.
 *
 * Types only — the derivations live in `geometry.ts`.
 */

/**
 * `turnDeg` is signed: positive turns right, negative turns left. Grade is
 * constant across an element; a grade change is a new element.
 */
export type TrackElement =
  | { kind: "straight"; m: number; pct: number }
  | {
      kind: "corner";
      r: number;
      turnDeg: number;
      pct: number;
      /** Speed the rider must reach before the resistance wall releases. */
      gateKph: number;
      /**
       * Road before the entry over which the wall is held. The tuning knob:
       * it alone decides whether a gate is passable at the top of the watt
       * range. See the spec's tuned table before changing one.
       */
      leadM: number;
    };

/**
 * Distance runs from the start/finish line. The final element ends on the
 * line, so a lap wraps last → first without a seam.
 */
export interface AuthoredTrack {
  slug: string;
  name: string;
  description: string;
  elements: TrackElement[];
}
