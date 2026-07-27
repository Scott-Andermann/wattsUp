import { deriveMetadata, targetCurvePct } from "@/workouts/derive";
import { FTP, repeat, ride, seg, workout } from "@/workouts/testing/helpers";

describe("targetCurvePct", () => {
  it("emits one sample per second", () => {
    expect(targetCurvePct(workout([seg("s0", ride(10, 80))]), FTP)).toHaveLength(10);
  });

  it("holds a constant interval flat", () => {
    expect(targetCurvePct(workout([seg("s0", ride(3, 80))]), FTP)).toEqual([80, 80, 80]);
  });

  it("interpolates a ramp from its start to its end inclusive", () => {
    expect(targetCurvePct(workout([seg("s0", ride(5, 50, 90))]), FTP)).toEqual([
      50, 60, 70, 80, 90,
    ]);
  });

  it("converts a watts target to a percentage of FTP", () => {
    const wattsInterval = { ...ride(2, 0), powerValue: 125, powerType: "watts" as const };
    expect(targetCurvePct(workout([seg("s0", wattsInterval)]), FTP)).toEqual([50, 50]);
  });
});

describe("deriveMetadata", () => {
  it("sums total duration across expanded repeats", () => {
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 50)), repeat("s1", 3, [ride(120, 100), ride(60, 50)])]),
      FTP
    );
    expect(meta.totalDurationSec).toBe(600 + 3 * 180);
  });

  it("gives a steady workout a normalized power equal to its steady power", () => {
    const meta = deriveMetadata(workout([seg("s0", ride(3600, 85))]), FTP);
    expect(meta.normalizedPowerPct).toBeCloseTo(85, 5);
    expect(meta.intensityFactor).toBeCloseTo(0.85, 5);
  });

  it("computes TSS from duration and intensity factor", () => {
    // One hour at FTP is 100 TSS by definition.
    const meta = deriveMetadata(workout([seg("s0", ride(3600, 100))]), FTP);
    expect(meta.tss).toBeCloseTo(100, 3);
  });

  it("rates a variable workout above its average power", () => {
    const variable = deriveMetadata(
      workout([repeat("s0", 10, [ride(120, 120), ride(120, 40)])]),
      FTP
    );
    expect(variable.normalizedPowerPct).toBeGreaterThan(80);
  });

  it("accumulates seconds per zone", () => {
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 50)), seg("s1", ride(1200, 100))]),
      FTP
    );
    expect(meta.zoneSeconds.recovery).toBe(600);
    expect(meta.zoneSeconds.threshold).toBe(1200);
  });

  it("picks the highest-intensity zone that clears its own minimum", () => {
    // 20 min sweet spot and 5 min VO2: VO2 needs only 240s, so it wins.
    const meta = deriveMetadata(
      workout([seg("s0", ride(1200, 90)), seg("s1", ride(300, 115))]),
      FTP
    );
    expect(meta.primaryType).toBe("vo2max");
  });

  it("ignores a zone that falls short of its minimum", () => {
    // 60s of VO2 is under the 240s bar; 20 min of sweet spot clears 480s.
    const meta = deriveMetadata(
      workout([seg("s0", ride(1200, 90)), seg("s1", ride(60, 115))]),
      FTP
    );
    expect(meta.primaryType).toBe("sweetSpot");
  });

  it("classifies a short anaerobic session as anaerobic", () => {
    // 6 x 30s at 150% is only 180s, but anaerobic's bar is 120s.
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 45, 80)), repeat("s1", 6, [ride(30, 150), ride(150, 50)])]),
      FTP
    );
    expect(meta.primaryType).toBe("anaerobic");
  });

  it("never classifies a workout as recovery", () => {
    const meta = deriveMetadata(workout([seg("s0", ride(1800, 45))]), FTP);
    expect(meta.primaryType).not.toBe("recovery");
  });

  it("falls back to the zone holding the most time when none qualifies", () => {
    // 200s tempo, 100s endurance — neither clears its bar, tempo holds more.
    const meta = deriveMetadata(
      workout([seg("s0", ride(200, 80)), seg("s1", ride(100, 65))]),
      FTP
    );
    expect(meta.primaryType).toBe("tempo");
  });

  it("produces identical metadata at any FTP for a percent-only workout", () => {
    const w = workout([seg("s0", ride(600, 60)), repeat("s1", 4, [ride(240, 105)])]);
    expect(deriveMetadata(w, 180)).toEqual(deriveMetadata(w, 320));
  });

  it("returns zeroed metadata for an empty workout", () => {
    const meta = deriveMetadata(workout([]), FTP);
    expect(meta.totalDurationSec).toBe(0);
    expect(meta.tss).toBe(0);
  });
});
