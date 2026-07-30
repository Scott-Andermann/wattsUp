import { bucketDuration } from "@/game/durationBuckets";
import type { EffortSet, Landmark, LandmarkArchetype } from "@/utilities/types";

/**
 * Group consecutive work landmarks of equal bucketed duration into effort sets,
 * e.g. 4x2min. Recovery landmarks separate reps without closing the set;
 * warmup/cooldown landmarks close it. The resulting `patternKey` deliberately
 * omits archetype so records unify across climb and sprint variants.
 */
export function detectEffortSets(landmarks: Landmark[]): EffortSet[] {
  const sets: EffortSet[] = [];

  let repIndices: number[] = [];
  let repDuration = 0;
  let repArchetype: LandmarkArchetype = "climb";

  const flush = () => {
    if (repIndices.length === 0) return;
    sets.push({
      patternKey: `${repIndices.length}x${repDuration}`,
      reps: repIndices.length,
      durationSec: repDuration,
      landmarkIndices: repIndices,
      archetype: repArchetype,
    });
    repIndices = [];
  };

  for (const landmark of landmarks) {
    if (!landmark.isWork) {
      // Recovery is the rest between reps, so it separates without closing.
      if (landmark.archetype !== "recovery") flush();
      continue;
    }

    const bucketed = bucketDuration(landmark.durationSec);
    if (repIndices.length > 0 && repDuration === bucketed) {
      repIndices.push(landmark.index);
    } else {
      flush();
      repDuration = bucketed;
      repArchetype = landmark.archetype;
      repIndices = [landmark.index];
    }
  }

  flush();
  return sets;
}

/**
 * Render a `patternKey` for a human, e.g. "2x240" -> "2 x 4:00". The key's own
 * format is a storage contract, so anything that does not parse is shown as-is
 * rather than dropped — a summary row with an odd label beats a missing one.
 */
export function formatPatternKey(patternKey: string): string {
  const match = /^(\d+)x(\d+)$/.exec(patternKey);
  if (!match) return patternKey;

  const reps = Number(match[1]);
  const seconds = Number(match[2]);
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const duration =
    mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${secs}s`;

  return `${reps} x ${duration}`;
}
