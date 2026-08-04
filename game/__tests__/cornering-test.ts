import {
  BRAKE_RELEASE_LEAD_SEC,
  BRAKE_WRITE_LEAD_SEC,
  MIN_BRAKE_ZONE_SEC,
  brakeArmed,
  brakingZoneM,
  cornerTargetSpeedMps,
  speedCeilingMps,
} from "@/game/cornering";
import { BASELINE_SKILLS, lateralGrip, maxDecel } from "@/game/racingSkills";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

const track = deriveTrack(THE_BLOCK);
const T1 = track.corners[0]; // r 8
const T3 = track.corners[2]; // r 40 — the sweeper

describe("cornerTargetSpeedMps", () => {
  it("is sqrt(lateral grip * radius) and reads cornering only", () => {
    expect(cornerTargetSpeedMps(BASELINE_SKILLS, 8)).toBeCloseTo(
      Math.sqrt(lateralGrip(BASELINE_SKILLS) * 8),
      10
    );
  });

  it("sorts The Block's corners by radius alone", () => {
    const speeds = track.corners.map((c) =>
      cornerTargetSpeedMps(BASELINE_SKILLS, c.radiusM)
    );
    expect(speeds[0]).toBeLessThan(speeds[3]); // T1 (r8) slower than T4 (r12)
    expect(speeds[3]).toBeLessThan(speeds[1]); // T4 slower than T2 (r18)
    expect(speeds[1]).toBeLessThan(speeds[2]); // T2 slower than T3 (r40)
  });
});

describe("brakingZoneM", () => {
  it("is the physical distance when it exceeds the time floor", () => {
    const v = 20; // deliberately fast, so physics wins
    const vt = 8;
    const physical = (v * v - vt * vt) / (2 * maxDecel(BASELINE_SKILLS));
    expect(physical).toBeGreaterThan(v * MIN_BRAKE_ZONE_SEC);
    expect(brakingZoneM(v, vt, BASELINE_SKILLS)).toBeCloseTo(physical, 10);
  });

  it("stretches to the time floor when the physical zone is shorter", () => {
    const v = 12.5; // 45 km/h
    const vt = cornerTargetSpeedMps(BASELINE_SKILLS, 15);
    const physical = (v * v - vt * vt) / (2 * maxDecel(BASELINE_SKILLS));
    expect(physical).toBeLessThan(v * MIN_BRAKE_ZONE_SEC);
    expect(brakingZoneM(v, vt, BASELINE_SKILLS)).toBeCloseTo(v * MIN_BRAKE_ZONE_SEC, 10);
  });

  it("is zero for a free corner", () => {
    const vt = cornerTargetSpeedMps(BASELINE_SKILLS, 40);
    expect(brakingZoneM(vt - 1, vt, BASELINE_SKILLS)).toBe(0);
  });
});

describe("speedCeilingMps", () => {
  const approach = 12.5;

  it("is unbounded well before the zone", () => {
    expect(speedCeilingMps(track, BASELINE_SKILLS, 10, approach)).toBe(Infinity);
  });

  it("falls to the target by the corner entry", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    expect(speedCeilingMps(track, BASELINE_SKILLS, T1.entryDistanceM, approach)).toBeCloseTo(
      target,
      6
    );
  });

  it("holds the target through the whole arc", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const mid = (T1.entryDistanceM + T1.exitDistanceM) / 2;
    expect(speedCeilingMps(track, BASELINE_SKILLS, mid, approach)).toBeCloseTo(target, 6);
  });

  it("drops sharply at the exit — the sprint out is the reward", () => {
    expect(speedCeilingMps(track, BASELINE_SKILLS, T1.exitDistanceM + 0.01, approach)).toBe(
      Infinity
    );
  });

  it("leaves a free corner unbounded — no baked radius threshold", () => {
    const slow = cornerTargetSpeedMps(BASELINE_SKILLS, T3.radiusM) - 1;
    expect(speedCeilingMps(track, BASELINE_SKILLS, T3.entryDistanceM - 5, slow)).toBe(Infinity);
  });
});

describe("brakeArmed", () => {
  const v = 12.5;

  it("arms BRAKE_WRITE_LEAD_SEC of travel before the zone opens", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const zone = brakingZoneM(v, target, BASELINE_SKILLS);
    const armAt = T1.entryDistanceM - zone - v * BRAKE_WRITE_LEAD_SEC;
    expect(brakeArmed(track, BASELINE_SKILLS, armAt - 1, v)).toBe(false);
    expect(brakeArmed(track, BASELINE_SKILLS, armAt + 1, v)).toBe(true);
  });

  it("releases BRAKE_RELEASE_LEAD_SEC of travel before the exit", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const releaseAt = T1.exitDistanceM - target * BRAKE_RELEASE_LEAD_SEC;
    expect(brakeArmed(track, BASELINE_SKILLS, releaseAt - 1, target)).toBe(true);
    expect(brakeArmed(track, BASELINE_SKILLS, releaseAt + 1, target)).toBe(false);
  });

  it("never arms for a free corner", () => {
    const slow = cornerTargetSpeedMps(BASELINE_SKILLS, T3.radiusM) - 1;
    expect(brakeArmed(track, BASELINE_SKILLS, T3.entryDistanceM - 5, slow)).toBe(false);
  });
});
