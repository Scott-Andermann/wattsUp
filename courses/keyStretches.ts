import { expandCourse } from "@/courses/expand";
import type { Course, CourseSegment, KeyStretch } from "@/utilities/types";

/** Most stretches a lap may carry, the finale included. */
export const MAX_KEY_STRETCHES = 10;
/** Grades inside this band, either way, are flat road. */
export const FLAT_GRADE_PCT = 1.0;
/** The longest interruption a run swallows rather than ending on. */
export const ABSORB_M = 300;
/** Metres gained or dropped before a run is worth naming. */
export const MIN_RELIEF_M = 20;
/** The shortest stretch worth keeping after the finale cuts one short. */
export const MIN_STRETCH_M = 200;
/** The longest run-in to the finish. */
export const FINALE_MAX_M = 5000;
/** ...and its share of a course too short to give it that. */
export const FINALE_MAX_FRACTION = 0.25;

/** A key stretch before it is placed on a lap. Distances are lap-local. */
export interface StretchTemplate {
  id: string;
  name: string;
  kind: "climb" | "descent";
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
  reliefM: number;
}

/** Anything with a place and a gradient: a placed segment or an expanded one. */
interface Span {
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}

type RunKind = "climb" | "descent" | "flat";

interface Run {
  kind: RunKind;
  startM: number;
  endM: number;
}

const classify = (gradePct: number): RunKind => {
  if (gradePct >= FLAT_GRADE_PCT) return "climb";
  if (gradePct <= -FLAT_GRADE_PCT) return "descent";
  return "flat";
};

/** Authored segments given their lap-local start distances. */
const place = (segments: CourseSegment[]): Span[] => {
  let startDistanceM = 0;

  return segments.map((segment) => {
    const span = {
      startDistanceM,
      distanceM: segment.distanceM,
      gradePct: segment.gradePct,
    };
    startDistanceM += segment.distanceM;
    return span;
  });
};

/**
 * Distance-weighted grade and net relief over an arbitrary range.
 *
 * Net, not gross: a dip absorbed into a climb gives some height back, and the
 * stretch should say so. Works in whichever distance domain its spans are in.
 */
export function statsOver(
  spans: Span[],
  startM: number,
  endM: number,
): { gradePct: number; reliefM: number } {
  const span = endM - startM;
  if (span <= 0) return { gradePct: 0, reliefM: 0 };

  let weighted = 0;
  for (const s of spans) {
    const from = Math.max(startM, s.startDistanceM);
    const to = Math.min(endM, s.startDistanceM + s.distanceM);
    if (to > from) weighted += s.gradePct * (to - from);
  }

  return { gradePct: weighted / span, reliefM: Math.abs(weighted) / 100 };
}

/**
 * Group spans into runs of one character, swallowing interruptions shorter
 * than `ABSORB_M` — but only into a climb or a descent, never into flat road.
 *
 * The rewind is the point: when an interruption is too long to swallow, the
 * run ends before it and the walk resumes *at* the interruption, so the road
 * that broke the climb gets its own chance to become a run.
 */
const buildRuns = (spans: Span[]): Run[] => {
  const runs: Run[] = [];
  let i = 0;

  while (i < spans.length) {
    const kind = classify(spans[i].gradePct);
    const startM = spans[i].startDistanceM;
    let endM = startM + spans[i].distanceM;

    let j = i + 1;
    let pendingM = 0;
    let pendingFrom = -1;

    while (j < spans.length) {
      const span = spans[j];

      if (classify(span.gradePct) === kind) {
        // Reaching the same character again swallows whatever was buffered.
        endM = span.startDistanceM + span.distanceM;
        pendingM = 0;
        pendingFrom = -1;
      } else {
        if (pendingFrom === -1) pendingFrom = j;
        pendingM += span.distanceM;
        // Only a climb or a descent absorbs. Absorption is there to keep a
        // climb whole across a lull; let flat road do it and quiet ground
        // swallows the wall that was the one thing worth naming.
        if (kind === "flat" || pendingM > ABSORB_M) break;
      }

      j++;
    }

    runs.push({ kind, startM, endM });
    i = pendingFrom === -1 ? j : pendingFrom;
  }

  return runs;
};

/**
 * The climbs and descents of one lap worth naming, ranked and capped.
 *
 * Scored on relief alone. Relief already scales with length times steepness,
 * so a long shallow drag and a short wall are compared on the thing that
 * actually costs the rider, with no invented weighting between them.
 *
 * The cap leaves one slot for the finale, which `courseKeyStretches` adds.
 */
export function rankedRuns(segments: CourseSegment[]): StretchTemplate[] {
  const spans = place(segments);

  const candidates = buildRuns(spans)
    .filter((run) => run.kind !== "flat")
    .map((run) => ({
      kind: run.kind as "climb" | "descent",
      startM: run.startM,
      endM: run.endM,
      ...statsOver(spans, run.startM, run.endM),
    }))
    .filter((candidate) => candidate.reliefM >= MIN_RELIEF_M);

  // Sort is stable, so equal relief keeps course order and the result is
  // deterministic — which is what lets ids be stable across rides.
  const kept = [...candidates]
    .sort((a, b) => b.reliefM - a.reliefM)
    .slice(0, MAX_KEY_STRETCHES - 1)
    .sort((a, b) => a.startM - b.startM);

  const counts = { climb: 0, descent: 0 };

  return kept.map((candidate, index) => {
    counts[candidate.kind] += 1;

    return {
      id: `k${index}`,
      name: `${candidate.kind === "climb" ? "Climb" : "Descent"} ${counts[candidate.kind]}`,
      kind: candidate.kind,
      startDistanceM: candidate.startM,
      distanceM: candidate.endM - candidate.startM,
      gradePct: candidate.gradePct,
      reliefM: candidate.reliefM,
    };
  });
}

/**
 * The key stretches of a whole ride: the lap's ranked runs repeated, then the
 * run-in to the finish.
 *
 * The finale is carved from the true finish, so a lapped course has exactly
 * one — it is the end of the race, not the end of a lap. Everything that
 * crosses into it yields: a stretch inside it is dropped, and one straddling
 * the line is cut back to it and re-measured over what is left.
 *
 * A cut stretch takes a `-cut` id. A climb ridden three-quarters of the way is
 * a faster effort than the same climb ridden whole, and the two must never
 * compete for one record.
 */
export function courseKeyStretches(course: Course): KeyStretch[] {
  const expanded = expandCourse(course);
  if (expanded.length === 0) return [];

  const last = expanded[expanded.length - 1];
  const totalM = last.startDistanceM + last.distanceM;
  if (totalM <= 0) return [];

  const lapM = course.segments.reduce((m, s) => m + s.distanceM, 0);
  const laps = course.laps && course.laps > 0 ? course.laps : 1;

  const finaleM = Math.min(FINALE_MAX_M, FINALE_MAX_FRACTION * totalM);
  const finaleStartM = totalM - finaleM;

  const templates = rankedRuns(course.segments);
  const out: KeyStretch[] = [];

  for (let lap = 0; lap < laps; lap++) {
    for (const template of templates) {
      const startDistanceM = lap * lapM + template.startDistanceM;
      const endDistanceM = startDistanceM + template.distanceM;

      // The finale speaks for this road instead.
      if (startDistanceM >= finaleStartM) continue;

      if (endDistanceM <= finaleStartM) {
        out.push({ ...template, lap, startDistanceM });
        continue;
      }

      const distanceM = finaleStartM - startDistanceM;
      const stats = statsOver(expanded, startDistanceM, finaleStartM);

      if (distanceM < MIN_STRETCH_M || stats.reliefM < MIN_RELIEF_M) continue;

      out.push({
        id: `${template.id}-cut`,
        name: template.name,
        kind: template.kind,
        lap,
        startDistanceM,
        distanceM,
        gradePct: stats.gradePct,
        reliefM: stats.reliefM,
      });
    }
  }

  out.push({
    id: "finale",
    name: `Last ${(finaleM / 1000).toFixed(1)} km`,
    kind: "finale",
    lap: laps - 1,
    startDistanceM: finaleStartM,
    distanceM: finaleM,
    ...statsOver(expanded, finaleStartM, totalM),
  });

  return out;
}
