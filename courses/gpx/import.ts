import { MAX_IMPORTED_GRADE_PCT } from "@/courses/catalog";
import { mergeSamples } from "@/courses/gpx/merge";
import { parseGpx } from "@/courses/gpx/parse";
import { sampleGrades } from "@/courses/gpx/sample";
import { toRoute } from "@/courses/gpx/toRoute";
import { ROUTE_SIMPLIFY_TOLERANCE_M } from "@/courses/route/simplify";
import type { Course, CourseArchetype, CourseSegment } from "@/utilities/types";

/** Gain per kilometre above which a route reads as a climb. */
const CLIMB_GAIN_PER_KM = 25;
/** ...and above which it at least rolls. */
const ROLLING_GAIN_PER_KM = 10;

export interface GpxImportResult {
  course: Course;
  /** What the rider should know before saving. Empty when nothing is notable. */
  notices: string[];
}

const stripExtension = (fileName: string): string =>
  fileName.replace(/\.gpx$/i, "").trim();

/**
 * `crit` is a lap format, not a shape of terrain, so it is never inferred —
 * an imported GPX is always a single pass.
 */
const archetypeFor = (segments: CourseSegment[]): CourseArchetype => {
  let totalM = 0;
  let gainM = 0;

  for (const segment of segments) {
    totalM += segment.distanceM;
    if (segment.gradePct > 0) {
      gainM += segment.distanceM * (segment.gradePct / 100);
    }
  }

  const gainPerKm = totalM > 0 ? gainM / (totalM / 1000) : 0;

  if (gainPerKm >= CLIMB_GAIN_PER_KM) return "climb";
  if (gainPerKm >= ROLLING_GAIN_PER_KM) return "rolling";
  return "flat";
};

/**
 * GPX text to a course the rider can save. Throws `GpxParseError` with a
 * rider-facing message rather than returning a half-built course.
 *
 * `id` is empty because Firestore assigns it on save, matching how
 * `saveUserWorkout` treats an unsaved workout.
 */
export function importGpx(
  gpxText: string,
  fileName: string,
): GpxImportResult {
  const parsed = parseGpx(gpxText);
  const samples = sampleGrades(parsed.points);
  const segments = mergeSamples(samples);
  const { route, toleranceUsedM } = toRoute(parsed.points);

  const clamped = samples.filter((sample) => sample.clamped);
  const notices: string[] = [];

  if (clamped.length > 0) {
    // Signed, so a clamped descent reads as a descent. The steepest is the one
    // furthest from flat in either direction.
    const steepest = clamped.reduce((worst, sample) =>
      Math.abs(sample.rawPct) > Math.abs(worst.rawPct) ? sample : worst,
    );

    notices.push(
      `${clamped.length} of ${samples.length} stretches hit ${MAX_IMPORTED_GRADE_PCT}%, ` +
        `the cap for imported courses. ` +
        `The steepest is really ${steepest.rawPct.toFixed(1)}%.`,
    );
  }

  if (toleranceUsedM > ROUTE_SIMPLIFY_TOLERANCE_M) {
    notices.push(
      `This route has more detail than the map stores, so it was drawn coarser — to within ${Math.round(toleranceUsedM)} m of the road.`,
    );
  }

  return {
    course: {
      id: "",
      name: parsed.name ?? stripExtension(fileName),
      description: parsed.description,
      archetype: archetypeFor(segments),
      source: "user",
      segments,
      route,
    },
    notices,
  };
}
