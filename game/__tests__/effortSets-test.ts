import { detectEffortSets } from "@/game/effortSets";
import type { Landmark, LandmarkArchetype } from "@/utilities/types";

let nextIndex = 0;
beforeEach(() => {
  nextIndex = 0;
});

const landmark = (
  archetype: LandmarkArchetype,
  durationSec: number,
  isWork: boolean
): Landmark => ({
  index: nextIndex++,
  name: `${archetype}-${durationSec}`,
  archetype,
  durationSec,
  targetWatts: 300,
  isWork,
});

const work = (durationSec: number, archetype: LandmarkArchetype = "climb") =>
  landmark(archetype, durationSec, true);
const recovery = (durationSec: number) => landmark("recovery", durationSec, false);
const warmup = () => landmark("warmup", 600, false);
const cooldown = () => landmark("cooldown", 300, false);

describe("detectEffortSets", () => {
  it("returns nothing when there is no work", () => {
    expect(detectEffortSets([warmup(), cooldown()])).toEqual([]);
  });

  it("detects a single effort as a 1x set", () => {
    const sets = detectEffortSets([warmup(), work(240), cooldown()]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("1x240");
    expect(sets[0].reps).toBe(1);
    expect(sets[0].landmarkIndices).toEqual([1]);
  });

  it("groups reps separated by recovery into one set", () => {
    const sets = detectEffortSets([
      warmup(),
      work(120),
      recovery(120),
      work(120),
      recovery(120),
      work(120),
      recovery(120),
      work(120),
      cooldown(),
    ]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("4x120");
    expect(sets[0].reps).toBe(4);
    expect(sets[0].landmarkIndices).toEqual([1, 3, 5, 7]);
  });

  it("buckets jittered rep durations into the same set", () => {
    const sets = detectEffortSets([work(120), recovery(60), work(123), recovery(60), work(117)]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("3x120");
  });

  it("splits sets when the rep duration changes", () => {
    const sets = detectEffortSets([
      work(240),
      recovery(120),
      work(240),
      recovery(120),
      work(60),
      recovery(60),
      work(60),
    ]);
    expect(sets.map((s) => s.patternKey)).toEqual(["2x240", "2x60"]);
  });

  it("closes a set at a cooldown even without a duration change", () => {
    const sets = detectEffortSets([work(120), cooldown(), work(120)]);
    expect(sets.map((s) => s.patternKey)).toEqual(["1x120", "1x120"]);
  });

  it("closes a set at a warmup", () => {
    const sets = detectEffortSets([work(120), warmup(), work(120)]);
    expect(sets.map((s) => s.patternKey)).toEqual(["1x120", "1x120"]);
  });

  it("records the archetype as metadata without keying on it", () => {
    const sets = detectEffortSets([work(60, "sprint"), recovery(60), work(60, "sprint")]);
    expect(sets[0].patternKey).toBe("2x60");
    expect(sets[0].archetype).toBe("sprint");
  });

  it("groups mixed archetypes of equal duration into one set", () => {
    const sets = detectEffortSets([work(60, "sprint"), recovery(60), work(60, "climb")]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("2x60");
  });

  it("ignores a trailing recovery", () => {
    const sets = detectEffortSets([work(120), recovery(120)]);
    expect(sets).toHaveLength(1);
    expect(sets[0].reps).toBe(1);
  });

  it("handles an empty stage", () => {
    expect(detectEffortSets([])).toEqual([]);
  });
});
