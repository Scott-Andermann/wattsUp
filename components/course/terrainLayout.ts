import type { CourseTerrainView } from "@/utilities/types";

/** The terrain box the HUD has always drawn, in frame pixels. */
export const TERRAIN_COMPACT_WIDTH = 300;
export const TERRAIN_COMPACT_HEIGHT = 90;

/** Share of the screen the expanded terrain box takes. The one tuning knob. */
export const TERRAIN_EXPANDED_HEIGHT_FRACTION = 0.35;

export const GRADE_COMPACT_FONT_SIZE = 30;
export const GRADE_EXPANDED_FONT_SIZE = 18;

/**
 * Horizontal chrome between the window edge and the terrain box: the page's
 * 12px and the scroll view's 18px, both sides. Kept here beside the widths it
 * constrains — `courseRide`'s stylesheet is the other half of this number, so
 * the two move together.
 */
export const HUD_HORIZONTAL_PADDING_PX = 60;

export interface TerrainLayout {
  width: number;
  height: number;
  gradeFontSize: number;
  lookaheadVisible: boolean;
}

/**
 * Whether a view is one the HUD gives the screen over to.
 *
 * The map views are: a GPS line is a shape, and a shape needs room. The
 * elevation profile reads fine as a strip, so it keeps the compact layout.
 */
export function isTerrainExpanded(view: CourseTerrainView): boolean {
  return view !== "profile";
}

/**
 * The terrain box and the readouts around it, at one end of the transition.
 *
 * Both ends are computed from the same rule and the screen interpolates
 * between them, so the compact and expanded layouts cannot drift apart.
 */
export function terrainLayout(
  expanded: boolean,
  windowHeight: number,
  availableWidth: number,
): TerrainLayout {
  return {
    width: expanded
      ? availableWidth
      : Math.min(TERRAIN_COMPACT_WIDTH, availableWidth),
    height: expanded
      ? windowHeight * TERRAIN_EXPANDED_HEIGHT_FRACTION
      : TERRAIN_COMPACT_HEIGHT,
    gradeFontSize: expanded
      ? GRADE_EXPANDED_FONT_SIZE
      : GRADE_COMPACT_FONT_SIZE,
    lookaheadVisible: !expanded,
  };
}
