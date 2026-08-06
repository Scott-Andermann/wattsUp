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
 * Which view to open on, given what the rider last chose.
 *
 * A stored view outlives the course it was chosen on, so it is validated
 * against this one rather than trusted: a course with no route always opens on
 * the profile, and a `follow` window the course is too short for falls back to
 * the whole route rather than to a view that would look broken.
 */
export function resolveTerrainView(
  stored: CourseTerrainView | null,
  hasRoute: boolean,
  totalDistanceM: number,
  followRadiusM: number,
): CourseTerrainView {
  if (!hasRoute || stored === null) return "profile";
  if (stored === "follow" && !isFollowUseful(totalDistanceM, followRadiusM))
    return "route";

  return stored;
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
