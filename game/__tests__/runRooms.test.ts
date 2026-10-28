import { advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  accruePoints,
  CLIMB_FLOOR_PCT,
  CLIMB_GRADE_PCT,
  CLIMB_PAR_PCT,
  CLIMB_SEC,
  climbParSpeedMps,
  crackFloorWatts,
  ERG_SETTLE_SEC,
  GRIND_PCT,
  GRIND_SEC,
  HOLD_BAND_PCT,
  HOLD_GRADE_PCT,
  HOLD_SEC,
  holdBandWatts,
  RAMP_CAP_PCT,
  RAMP_POINTS_PER_STEP,
  RAMP_START_PCT,
  RAMP_STEP_PCT,
  RAMP_STEP_SEC,
  rampStepsSurvived,
  roomCommand,
  roomDurationSec,
  SPRINT_GRADE_PCT,
  SPRINT_PEAK_WINDOW_SEC,
  SPRINT_SEC,
  sprintPoints,
} from "@/game/runRooms";
import { FTP, MASS_KG } from "@/game/testing/helpers";

const ctx = { ftp: FTP, massKg: MASS_KG };
/** Hold ignores speed. */
const SPEED = 0;

describe("Hold room", () => {
  it("pins the tuning constants", () => {
    expect(HOLD_SEC).toBe(240);
    expect(HOLD_GRADE_PCT).toBe(2);
    expect(HOLD_BAND_PCT).toEqual([0.88, 0.94]);
  });

  it("lasts HOLD_SEC", () => {
    expect(roomDurationSec("hold")).toBe(HOLD_SEC);
  });

  it("holds the sim grade for the whole room", () => {
    expect(roomCommand("hold", 0, ctx)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
    expect(roomCommand("hold", 239, ctx)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
  });

  it("puts the band edges at HOLD_BAND_PCT of FTP", () => {
    expect(holdBandWatts(ctx)).toEqual([220, 235]);
    expect(holdBandWatts(ctx)).toEqual([FTP * HOLD_BAND_PCT[0], FTP * HOLD_BAND_PCT[1]]);
  });

  it("earns one point per second inside the band and none outside it", () => {
    expect(accruePoints("hold", 0, 230, 1, SPEED, ctx)).toBe(1);
    expect(accruePoints("hold", 0, 215, 1, SPEED, ctx)).toBe(0);
    expect(accruePoints("hold", 0, 236, 1, SPEED, ctx)).toBe(0);
  });

  it("counts both band edges as inside", () => {
    expect(accruePoints("hold", 0, 220, 1, SPEED, ctx)).toBe(1);
    expect(accruePoints("hold", 0, 235, 1, SPEED, ctx)).toBe(1);
  });

  it("scales the earning with the sample length", () => {
    expect(accruePoints("hold", 0, 230, 0.5, SPEED, ctx)).toBe(0.5);
  });

  it("puts the crack floor at the band's low edge, all room long", () => {
    expect(crackFloorWatts("hold", 0, ctx)).toBe(220);
    expect(crackFloorWatts("hold", 239, ctx)).toBe(FTP * HOLD_BAND_PCT[0]);
  });
});

describe("Climb room", () => {
  const par = climbParSpeedMps(ctx);

  it("pins the tuning constants", () => {
    expect(CLIMB_SEC).toBe(240);
    expect(CLIMB_GRADE_PCT).toBe(5);
    expect(CLIMB_PAR_PCT).toBe(0.9);
  });

  it("lasts CLIMB_SEC", () => {
    expect(roomDurationSec("climb")).toBe(CLIMB_SEC);
  });

  it("holds the climb grade for the whole room", () => {
    expect(roomCommand("climb", 0, ctx)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
    expect(roomCommand("climb", 239, ctx)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
  });

  it("sets par at the speed 90 % FTP holds on the climb", () => {
    // 225 W up 5 % at 93 kg settles near 4.26 m/s.
    expect(par).toBeCloseTo(4.26, 2);
    const parWatts = FTP * CLIMB_PAR_PCT;
    const next = advanceVirtualSpeed({
      watts: parWatts,
      gradePct: CLIMB_GRADE_PCT,
      massKg: MASS_KG,
      speedMps: par,
      dt: 1,
    });
    expect(Math.abs(next - par)).toBeLessThan(1e-6);
  });

  it("gives a lighter rider a faster par", () => {
    expect(climbParSpeedMps({ ftp: FTP, massKg: MASS_KG - 15 })).toBeGreaterThan(par);
  });

  it("earns exactly 1 for a second at par and 2 at twice par", () => {
    expect(accruePoints("climb", 0, 0, 1, par, ctx)).toBe(1);
    expect(accruePoints("climb", 0, 0, 1, 2 * par, ctx)).toBe(2);
  });

  it("pays for speed, not watts, and scales with the sample length", () => {
    expect(accruePoints("climb", 0, 1000, 0.5, par, ctx)).toBe(0.5);
    expect(accruePoints("climb", 0, 1000, 1, 0, ctx)).toBe(0);
  });

  it("puts the crack floor at CLIMB_FLOOR_PCT of FTP, all room long", () => {
    expect(CLIMB_FLOOR_PCT).toBe(0.85);
    expect(crackFloorWatts("climb", 0, ctx)).toBe(212.5);
    expect(crackFloorWatts("climb", 239, ctx)).toBe(FTP * CLIMB_FLOOR_PCT);
  });
});

describe("Sprint room", () => {
  const steady = (watts: number, seconds: number) =>
    Array.from({ length: seconds }, () => ({ watts, dtSec: 1 }));

  it("pins the tuning constants", () => {
    expect(SPRINT_SEC).toBe(20);
    expect(SPRINT_GRADE_PCT).toBe(1);
    expect(SPRINT_PEAK_WINDOW_SEC).toBe(5);
  });

  it("lasts SPRINT_SEC at SPRINT_GRADE_PCT", () => {
    expect(roomDurationSec("sprint")).toBe(SPRINT_SEC);
    expect(roomCommand("sprint", 0, ctx)).toEqual({ mode: "sim", gradePct: SPRINT_GRADE_PCT });
    expect(roomCommand("sprint", 19, ctx)).toEqual({ mode: "sim", gradePct: SPRINT_GRADE_PCT });
  });

  it("has no crack floor", () => {
    expect(crackFloorWatts("sprint", 0, ctx)).toBeNull();
    expect(crackFloorWatts("sprint", 19, ctx)).toBeNull();
  });

  it("accrues nothing per sample; sprintPoints scores it", () => {
    expect(accruePoints("sprint", 0, 1000, 1, SPEED, ctx)).toBe(0);
  });

  it("scores a constant 500 W at 250 W FTP as 200", () => {
    expect(sprintPoints(steady(500, 20), FTP)).toBe(200);
  });

  it("scores the best 5 s window, not the average", () => {
    // 5 s at 750 W inside a 20 s effort otherwise at 250 W: 100 × 750 / 250.
    const effort = [...steady(250, 8), ...steady(750, 5), ...steady(250, 7)];
    expect(sprintPoints(effort, FTP)).toBe(300);
  });

  it("finds a peak that straddles uneven samples", () => {
    // 0.5 s at 0, 2.5 s at 1000 W, 2.5 s at 1000 W, 1 s at 0: the 5 s at 1000 W.
    const effort = [
      { watts: 0, dtSec: 0.5 },
      { watts: 1000, dtSec: 2.5 },
      { watts: 1000, dtSec: 2.5 },
      { watts: 0, dtSec: 1 },
    ];
    expect(sprintPoints(effort, FTP)).toBe(400);
  });

  it("counts time short of the window as 0 W", () => {
    expect(sprintPoints(steady(500, 2), FTP)).toBe(80);
    expect(sprintPoints([], FTP)).toBe(0);
  });
});

describe("Grind room", () => {
  it("pins the tuning constants", () => {
    expect(GRIND_SEC).toBe(180);
    expect(GRIND_PCT).toBe(1);
    expect(ERG_SETTLE_SEC).toBe(3);
  });

  it("lasts GRIND_SEC", () => {
    expect(roomDurationSec("grind")).toBe(GRIND_SEC);
  });

  it("holds ERG at FTP for the whole room", () => {
    expect(roomCommand("grind", 0, ctx)).toEqual({ mode: "erg", watts: 250 });
    expect(roomCommand("grind", 179, ctx)).toEqual({ mode: "erg", watts: FTP * GRIND_PCT });
  });

  it("has no crack floor while the trainer settles, then puts it at the ERG target", () => {
    expect(crackFloorWatts("grind", 0, ctx)).toBeNull();
    expect(crackFloorWatts("grind", 2.9, ctx)).toBeNull();
    expect(crackFloorWatts("grind", 3, ctx)).toBe(250);
    expect(crackFloorWatts("grind", 179, ctx)).toBe(250);
  });

  it("earns nothing while the trainer settles, then one point per second survived", () => {
    expect(accruePoints("grind", 0, 250, 1, SPEED, ctx)).toBe(0);
    expect(accruePoints("grind", 2, 250, 1, SPEED, ctx)).toBe(0);
    expect(accruePoints("grind", 3, 250, 1, SPEED, ctx)).toBe(1);
    // Survival pays, not watts: the crack floor is what holds the rider to the target.
    expect(accruePoints("grind", 100, 0, 1, SPEED, ctx)).toBe(1);
  });

  it("pays only the settled part of a sample that straddles the settle", () => {
    expect(accruePoints("grind", 2.5, 250, 1, SPEED, ctx)).toBe(0.5);
  });
});
describe("Ramp room", () => {
  it("pins the tuning constants", () => {
    expect(RAMP_START_PCT).toBe(0.9);
    expect(RAMP_STEP_PCT).toBe(0.05);
    expect(RAMP_CAP_PCT).toBe(1.2);
    expect(RAMP_STEP_SEC).toBe(30);
    expect(RAMP_POINTS_PER_STEP).toBe(30);
  });

  it("lasts seven steps, 0.90 to 1.20 of FTP, 210 s", () => {
    expect(roomDurationSec("ramp")).toBe(210);
    expect(roomDurationSec("ramp")).toBe(7 * RAMP_STEP_SEC);
  });

  it("holds ERG from 90 % FTP, rising 5 % each step to 120 %", () => {
    expect(roomCommand("ramp", 0, ctx)).toEqual({ mode: "erg", watts: 225 });
    expect(roomCommand("ramp", 29, ctx)).toEqual({ mode: "erg", watts: 225 });
    expect(roomCommand("ramp", 30, ctx)).toEqual({ mode: "erg", watts: 237.5 });
    expect(roomCommand("ramp", 180, ctx)).toEqual({ mode: "erg", watts: FTP * RAMP_CAP_PCT });
    expect(roomCommand("ramp", 209, ctx)).toEqual({ mode: "erg", watts: 300 });
  });

  it("counts a step survived each time one is completed", () => {
    expect(rampStepsSurvived(0)).toBe(0);
    expect(rampStepsSurvived(29)).toBe(0);
    expect(rampStepsSurvived(30)).toBe(1);
    expect(rampStepsSurvived(59)).toBe(1);
    expect(rampStepsSurvived(60)).toBe(2);
    expect(rampStepsSurvived(210)).toBe(7);
  });

  it("has no crack floor while the trainer settles, then floors at the current step", () => {
    expect(crackFloorWatts("ramp", 0, ctx)).toBeNull();
    expect(crackFloorWatts("ramp", 2.9, ctx)).toBeNull();
    expect(crackFloorWatts("ramp", ERG_SETTLE_SEC, ctx)).toBe(225);
    expect(crackFloorWatts("ramp", 30, ctx)).toBe(237.5);
    expect(crackFloorWatts("ramp", 185, ctx)).toBe(300);
  });

  it("pays RAMP_POINTS_PER_STEP as each step is completed, and nothing between", () => {
    expect(accruePoints("ramp", 0, 225, 1, SPEED, ctx)).toBe(0);
    expect(accruePoints("ramp", 29, 225, 1, SPEED, ctx)).toBe(30);
    expect(accruePoints("ramp", 30, 237.5, 1, SPEED, ctx)).toBe(0);
    expect(accruePoints("ramp", 29.5, 225, 1, SPEED, ctx)).toBe(RAMP_POINTS_PER_STEP);
  });

  it("pays 210 for the whole ramp, ridden second by second", () => {
    let points = 0;
    for (let t = 0; t < 210; t++) points += accruePoints("ramp", t, 300, 1, SPEED, ctx);
    expect(points).toBe(7 * RAMP_POINTS_PER_STEP);
  });
});
