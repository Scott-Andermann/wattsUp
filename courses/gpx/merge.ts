import type { GradeSample } from "@/courses/gpx/sample";
import type { CourseSegment } from "@/utilities/types";

/**
 * How far a sample's grade may sit from the run it is joining.
 *
 * The number to tune after riding a real import. Too tight and a steady climb
 * shatters into dozens of near-identical segments; too loose and a descent
 * gets averaged into the climb before it.
 */
export const MERGE_TOLERANCE_PCT = 1.5;

type SegmentKind = "Climb" | "Rise" | "Flat" | "Descent";

const kindFor = (gradePct: number): SegmentKind => {
  if (gradePct >= 3) return "Climb";
  if (gradePct >= 0.5) return "Rise";
  if (gradePct > -0.5) return "Flat";
  return "Descent";
};

interface Run {
  distanceM: number;
  /** Sum of grade * distance, so the average stays distance-weighted. */
  weighted: number;
}

const gradeOf = (run: Run): number => run.weighted / run.distanceM;

const extend = (run: Run, sample: GradeSample): Run => ({
  distanceM: run.distanceM + sample.distanceM,
  weighted: run.weighted + sample.gradePct * sample.distanceM,
});

const runFrom = (sample: GradeSample): Run => ({
  distanceM: sample.distanceM,
  weighted: sample.gradePct * sample.distanceM,
});

/**
 * Collapse 100 m samples into the segments a course is actually stored as.
 *
 * A segment's grade is the distance-weighted average of its samples, so the
 * merged profile climbs exactly as much as the sampled one did — rounding to
 * one decimal, which is the resolution every screen displays anyway.
 */
export function mergeSamples(samples: GradeSample[]): CourseSegment[] {
  if (samples.length === 0) return [];

  const runs: Run[] = [];
  let current = runFrom(samples[0]);

  for (let i = 1; i < samples.length; i++) {
    const sample = samples[i];

    if (Math.abs(sample.gradePct - gradeOf(current)) <= MERGE_TOLERANCE_PCT) {
      current = extend(current, sample);
    } else {
      runs.push(current);
      current = runFrom(sample);
    }
  }
  runs.push(current);

  const counts: Record<SegmentKind, number> = {
    Climb: 0,
    Rise: 0,
    Flat: 0,
    Descent: 0,
  };

  return runs.map((run, index) => {
    const gradePct = Math.round(gradeOf(run) * 10) / 10;
    const kind = kindFor(gradePct);
    counts[kind] += 1;

    return {
      id: `s${index}`,
      name: `${kind} ${counts[kind]}`,
      distanceM: run.distanceM,
      gradePct,
    };
  });
}
