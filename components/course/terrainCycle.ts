import type { CourseTerrainView } from "@/utilities/types";

/**
 * Whether a `follow` window narrower than the whole route is worth offering.
 * Below this, the slice would be the route, so the tap would appear to do
 * nothing. The one place this rule is expressed — `nextTerrainView` and any
 * caller that needs to validate a stored `follow` view both read it from
 * here rather than restating the threshold.
 */
export function isFollowUseful(
  totalDistanceM: number,
  followRadiusM: number,
): boolean {
  return totalDistanceM > followRadiusM * 2;
}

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

  if (current === "profile") return "route";
  if (current === "route")
    return isFollowUseful(totalDistanceM, followRadiusM) ? "follow" : "profile";
  return "profile";
}
