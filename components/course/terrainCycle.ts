import type { CourseTerrainView } from "@/utilities/types";

/**
 * The next view in the HUD's tap cycle.
 *
 * `follow` drops out when the window would cover the whole route: the slice
 * would be the route, so the tap would appear to do nothing. A course with no
 * route never leaves `profile`, which is also how a stale stored view recovers.
 */
export function nextTerrainView(
  current: CourseTerrainView,
  hasRoute: boolean,
  totalDistanceM: number,
  followRadiusM: number,
): CourseTerrainView {
  if (!hasRoute) return "profile";

  const followUseful = totalDistanceM > followRadiusM * 2;

  if (current === "profile") return "route";
  if (current === "route") return followUseful ? "follow" : "profile";
  return "profile";
}
