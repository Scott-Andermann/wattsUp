import {
  mulberry32,
  resolveTargetWatts,
  seedFromSignature,
  storySignature,
} from "@/game/storySignature";
import { isWorkArchetype } from "@/game/types";
import type {
  Landmark,
  LandmarkArchetype,
  RideInterval,
  Stage,
} from "@/utilities/types";

/** Supra-threshold efforts at or under this duration read as sprints. */
export const SPRINT_MAX_SEC = 120;

export const THEMES: readonly string[] = [
  "Alpine Col",
  "Coastal Circuit",
  "Cobbled Classic",
  "Desert Crossing",
  "Forest Gravel",
  "Volcano Ascent",
];

export const NAME_POOLS: Record<LandmarkArchetype, readonly string[]> = {
  warmup: ["The Village Roll-out", "Neutral Zone", "Valley Approach", "Morning Lanes"],
  climb: ["Switchback", "The Wall", "Hairpin Rise", "Summit Push", "The Long Drag"],
  sprint: ["Town Sign Sprint", "The Attack", "Bridge Jump", "Cobble Kicker"],
  tempo: ["Rolling Plateau", "The False Flat", "Ridge Traverse", "Headwind Section"],
  recovery: ["The Descent", "Feed Zone", "Shaded Hollow", "The Lull"],
  cooldown: ["Valley Spin Home", "The Long Descent", "Riverside Return", "Cafe Stop"],
};

/**
 * Classify each interval into a story archetype from its intensity and length,
 * then promote the leading and trailing easy blocks to warmup and cooldown.
 */
export function classifyArchetypes(
  intervals: RideInterval[],
  ftp: number
): LandmarkArchetype[] {
  const archetypes: LandmarkArchetype[] = intervals.map((interval) => {
    const intensity = resolveTargetWatts(interval, ftp) / ftp;
    if (intensity >= 1.2) {
      return interval.duration <= SPRINT_MAX_SEC ? "sprint" : "climb";
    }
    if (intensity >= 0.9) return "climb";
    if (intensity >= 0.75) return "tempo";
    return "recovery";
  });

  for (let i = 0; i < archetypes.length && archetypes[i] === "recovery"; i++) {
    archetypes[i] = "warmup";
  }
  for (let i = archetypes.length - 1; i >= 0 && archetypes[i] === "recovery"; i--) {
    archetypes[i] = "cooldown";
  }

  return archetypes;
}

/**
 * Build the stage story for a workout. Fully deterministic: the signature seeds
 * the RNG, so the same workout always yields the same theme and landmark names.
 */
export function generateStage(intervals: RideInterval[], ftp: number): Stage {
  const workoutSignature = storySignature(intervals, ftp);
  const rng = mulberry32(seedFromSignature(workoutSignature));
  const theme = THEMES[Math.floor(rng() * THEMES.length)];
  const archetypes = classifyArchetypes(intervals, ftp);

  // Insertion order here follows `archetypes`, so base-name draws are deterministic.
  const totals = new Map<LandmarkArchetype, number>();
  for (const archetype of archetypes) {
    totals.set(archetype, (totals.get(archetype) ?? 0) + 1);
  }

  const baseNames = new Map<LandmarkArchetype, string>();
  for (const archetype of totals.keys()) {
    const pool = NAME_POOLS[archetype];
    baseNames.set(archetype, pool[Math.floor(rng() * pool.length)]);
  }

  const seen = new Map<LandmarkArchetype, number>();
  const landmarks: Landmark[] = intervals.map((interval, index) => {
    const archetype = archetypes[index];
    const ordinal = (seen.get(archetype) ?? 0) + 1;
    seen.set(archetype, ordinal);

    const base = baseNames.get(archetype) as string;
    const name = (totals.get(archetype) ?? 0) > 1 ? `${base} ${ordinal}` : base;

    return {
      index,
      name,
      archetype,
      durationSec: interval.duration,
      targetWatts: resolveTargetWatts(interval, ftp),
      isWork: isWorkArchetype(archetype),
    };
  });

  return {
    workoutSignature,
    theme,
    landmarks,
    totalDurationSec: landmarks.reduce((sum, l) => sum + l.durationSec, 0),
  };
}
