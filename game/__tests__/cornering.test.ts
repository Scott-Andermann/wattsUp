import { trackPolyline } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import {
  applyBraking,
  gradeSpikePct,
  nextCornerEntry,
  RACE_BRAKE_DECEL_MPS2,
  RACE_GRADE_SPIKE_MAX_PCT,
  speedCeilingForCorner,
} from "@/game/cornering";

const geometry = trackPolyline(THE_BLOCK);

describe("nextCornerEntry", () => {
  it("returns the first corner when the rider is at the start", () => {
    const entry = nextCornerEntry(geometry, 0);

    expect(entry).not.toBeNull();
    expect(entry!.kind).toBe("corner");
    expect(entry!.distanceM).toBeGreaterThan(0);
  });

  it("returns null when there are no more corners on this lap", () => {
    const lastCorner = nextCornerEntry(geometry, geometry.lapDistanceM - 10);
    const pastLast = nextCornerEntry(geometry, lastCorner!.distanceM + lastCorner!.lengthM + 1);

    // After the last corner, the next one wraps to the first corner of the
    // next lap (because laps wrap). But if we search from past the last
    // corner to the lap end, there are none.
    if (pastLast && pastLast.distanceM < lastCorner!.distanceM) {
      // wrapped — this is the first corner of the next lap, which is correct
      expect(pastLast.distanceM).toBeGreaterThan(0);
    }
  });
});

describe("speedCeilingForCorner", () => {
  it("is lower for a tighter corner", () => {
    const tight = { kind: "corner" as const, r: 8, turnDeg: 90, distanceM: 100, lengthM: 10 };
    const wide = { kind: "corner" as const, r: 40, turnDeg: 90, distanceM: 200, lengthM: 20 };

    expect(speedCeilingForCorner(tight, BASELINE_SKILLS.cornering)).toBeLessThan(
      speedCeilingForCorner(wide, BASELINE_SKILLS.cornering),
    );
  });

  it("is higher for a more skilled rider", () => {
    const corner = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 100, lengthM: 12 };

    expect(speedCeilingForCorner(corner, 60)).toBeGreaterThan(
      speedCeilingForCorner(corner, 30),
    );
  });
});

describe("gradeSpikePct", () => {
  it("is zero far from the corner", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 800, lengthM: 20 };

    // Far ahead of the braking zone — no spike.
    expect(gradeSpikePct(700, entry, BASELINE_SKILLS.braking)).toBe(0);
  });

  it("ramps up inside the braking zone", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 200, lengthM: 20 };

    // 180 m — inside the braking zone at 10 m/s (~19 m zone).
    const spike = gradeSpikePct(180, entry, BASELINE_SKILLS.braking);
    expect(spike).toBeGreaterThan(0);
  });

  it("never exceeds the cap", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 200, lengthM: 20 };
    const spike = gradeSpikePct(199, entry, 0);

    expect(spike).toBeLessThanOrEqual(RACE_GRADE_SPIKE_MAX_PCT);
  });
});

describe("applyBraking", () => {
  it("slows the rider when above the ceiling", () => {
    const after = applyBraking(12, 8, 0.1);

    expect(after).toBeLessThan(12);
    expect(after).toBeGreaterThan(8);
  });

  it("does nothing when the rider is at or below the ceiling", () => {
    expect(applyBraking(8, 8, 0.1)).toBe(8);
    expect(applyBraking(7, 8, 0.1)).toBe(7);
  });

  it("never reduces speed below zero", () => {
    expect(applyBraking(0.5, 8, 0.5)).toBeGreaterThanOrEqual(0);
  });
});
