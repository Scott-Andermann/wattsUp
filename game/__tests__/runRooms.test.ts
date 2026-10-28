import { advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  accruePoints,
  ALL_IN_TARGET_SCALE,
  CLIMB_FLOOR_PCT,
  CLIMB_GRADE_PCT,
  CLIMB_PAR_PCT,
  CLIMB_SEC,
  climbParSpeedMps,
  crackFloorWatts,
  ERG_MAX_WATTS,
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
  TAILWIND_ERG_SCALE,
  TAILWIND_GRADE_DROP_PCT,
} from "@/game/runRooms";
import { FTP, MASS_KG } from "@/game/testing/helpers";

const ctx = { ftp: FTP, massKg: MASS_KG, intensity: 1, tailwind: false, allIn: false };
/** Every room but a Climb ignores speed. */
const SPEED = { speedMps: 0, parSpeedMps: 0 };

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
    expect(climbParSpeedMps({ ...ctx, massKg: MASS_KG - 15 })).toBeGreaterThan(par);
  });

  it("earns exactly 1 for a second at par and 2 at twice par", () => {
    expect(accruePoints("climb", 0, 0, 1, { speedMps: par, parSpeedMps: par }, ctx)).toBe(1);
    expect(accruePoints("climb", 0, 0, 1, { speedMps: 2 * par, parSpeedMps: par }, ctx)).toBe(2);
  });

  it("pays for speed, not watts, and scales with the sample length", () => {
    expect(accruePoints("climb", 0, 1000, 0.5, { speedMps: par, parSpeedMps: par }, ctx)).toBe(0.5);
    expect(accruePoints("climb", 0, 1000, 1, { speedMps: 0, parSpeedMps: par }, ctx)).toBe(0);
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

describe("Tailwind", () => {
  const tailwind = { ...ctx, tailwind: true };

  it("pins the modifier constants", () => {
    expect(TAILWIND_GRADE_DROP_PCT).toBe(1);
    expect(TAILWIND_ERG_SCALE).toBe(0.95);
  });

  it("lowers every sim grade by 1", () => {
    expect(roomCommand("climb", 0, tailwind)).toEqual({ mode: "sim", gradePct: 4 });
    expect(roomCommand("hold", 0, tailwind)).toEqual({ mode: "sim", gradePct: 1 });
    expect(roomCommand("sprint", 0, tailwind)).toEqual({ mode: "sim", gradePct: 0 });
  });

  it("lowers the Grind target and its crack floor by 5 %", () => {
    expect(roomCommand("grind", 0, tailwind)).toEqual({ mode: "erg", watts: 237.5 });
    expect(crackFloorWatts("grind", 3, tailwind)).toBe(237.5);
  });

  it("lowers each Ramp step and its crack floor by 5 %", () => {
    // 225 and 300 W × 0.95.
    expect(roomCommand("ramp", 0, tailwind)).toEqual({ mode: "erg", watts: 213.75 });
    expect(crackFloorWatts("ramp", 185, tailwind)).toBe(285);
  });

  it("keeps Climb par on the un-modified grade, so the same watts earn more", () => {
    expect(climbParSpeedMps(tailwind)).toBe(climbParSpeedMps(ctx));
    // Par watts up the 4 % road settle faster than par on the 5 % one.
    const parWatts = FTP * CLIMB_PAR_PCT;
    const par = climbParSpeedMps(ctx);
    const next = advanceVirtualSpeed({ watts: parWatts, gradePct: 4, massKg: MASS_KG, speedMps: par, dt: 1 });
    expect(accruePoints("climb", 0, parWatts, 1, { speedMps: next, parSpeedMps: par }, tailwind)).toBeGreaterThan(1);
  });

  it("leaves the Hold band and the Climb floor alone", () => {
    expect(holdBandWatts(tailwind)).toEqual([220, 235]);
    expect(crackFloorWatts("climb", 0, tailwind)).toBe(212.5);
  });
});

describe("All In", () => {
  const allIn = { ...ctx, allIn: true };

  it("pins the target scale", () => {
    expect(ALL_IN_TARGET_SCALE).toBe(1.1);
  });

  it("scales the Hold band and its floor by 1.10", () => {
    expect(holdBandWatts(allIn)[0]).toBeCloseTo(242, 9);
    expect(holdBandWatts(allIn)[1]).toBeCloseTo(258.5, 9);
    expect(crackFloorWatts("hold", 0, allIn)).toBeCloseTo(242, 9);
    expect(accruePoints("hold", 0, 230, 1, SPEED, allIn)).toBe(0);
    expect(accruePoints("hold", 0, 250, 1, SPEED, allIn)).toBe(1);
  });

  it("scales the Grind target and its floor by 1.10", () => {
    expect(roomCommand("grind", 0, allIn)).toEqual({ mode: "erg", watts: 275 });
    expect(crackFloorWatts("grind", 3, allIn)).toBeCloseTo(275, 9);
  });

  it("scales each Ramp step and its crack floor by 1.10", () => {
    const command = roomCommand("ramp", 0, allIn);
    expect(command.mode).toBe("erg");
    expect(command.mode === "erg" && command.watts).toBeCloseTo(247.5, 9);
    expect(crackFloorWatts("ramp", 185, allIn)).toBeCloseTo(330, 9);
  });

  it("scales the Climb grade, floor and par watts by 1.10", () => {
    const command = roomCommand("climb", 0, allIn);
    expect(command.mode).toBe("sim");
    expect(command.mode === "sim" && command.gradePct).toBeCloseTo(5.5, 9);
    expect(crackFloorWatts("climb", 0, allIn)).toBeCloseTo(233.75, 9);
    // Par is what 1.10 × 90 % FTP holds up the 5.5 % road.
    const par = climbParSpeedMps(allIn);
    const next = advanceVirtualSpeed({
      watts: FTP * CLIMB_PAR_PCT * 1.1,
      gradePct: 5.5,
      massKg: MASS_KG,
      speedMps: par,
      dt: 1,
    });
    expect(Math.abs(next - par)).toBeLessThan(1e-6);
  });

  it("leaves the Hold and Sprint grades alone", () => {
    expect(roomCommand("hold", 0, allIn)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
    expect(roomCommand("sprint", 0, allIn)).toEqual({ mode: "sim", gradePct: SPRINT_GRADE_PCT });
  });
});

describe("endless intensity", () => {
  /** Room 7's. */
  const endless = { ...ctx, intensity: 1.04 };

  it("scales the Hold band and its floor by 1.04", () => {
    expect(holdBandWatts(endless)[0]).toBeCloseTo(228.8, 9);
    expect(holdBandWatts(endless)[1]).toBeCloseTo(244.4, 9);
    expect(crackFloorWatts("hold", 0, endless)).toBeCloseTo(228.8, 9);
    expect(accruePoints("hold", 0, 225, 1, SPEED, endless)).toBe(0);
    expect(accruePoints("hold", 0, 240, 1, SPEED, endless)).toBe(1);
  });

  it("scales the Grind target and its floor by 1.04", () => {
    const command = roomCommand("grind", 0, endless);
    expect(command.mode === "erg" && command.watts).toBeCloseTo(260, 9);
    expect(crackFloorWatts("grind", 3, endless)).toBeCloseTo(260, 9);
  });

  it("scales each Ramp step by 1.04", () => {
    const command = roomCommand("ramp", 0, endless);
    expect(command.mode === "erg" && command.watts).toBeCloseTo(234, 9);
    expect(crackFloorWatts("ramp", 185, endless)).toBeCloseTo(312, 9);
  });

  it("scales the Climb grade, floor and par watts by 1.04", () => {
    const command = roomCommand("climb", 0, endless);
    expect(command.mode === "sim" && command.gradePct).toBeCloseTo(5.2, 9);
    expect(crackFloorWatts("climb", 0, endless)).toBeCloseTo(221, 9);
    const par = climbParSpeedMps(endless);
    const next = advanceVirtualSpeed({
      watts: FTP * CLIMB_PAR_PCT * 1.04,
      gradePct: 5.2,
      massKg: MASS_KG,
      speedMps: par,
      dt: 1,
    });
    expect(Math.abs(next - par)).toBeLessThan(1e-6);
  });

  it("leaves the Hold and Sprint grades alone", () => {
    expect(roomCommand("hold", 0, endless)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
    expect(roomCommand("sprint", 0, endless)).toEqual({ mode: "sim", gradePct: SPRINT_GRADE_PCT });
  });

  it("caps every ERG target and its crack floor at the trainer's ERG_MAX_WATTS", () => {
    expect(ERG_MAX_WATTS).toBe(1000);
    // 400 W FTP at intensity 2.6: an uncapped Grind would ask 1040 W, a Ramp's last step 1248 W.
    const deep = { ...ctx, ftp: 400, intensity: 2.6 };
    expect(roomCommand("grind", 0, deep)).toEqual({ mode: "erg", watts: 1000 });
    expect(crackFloorWatts("grind", 3, deep)).toBe(1000);
    expect(roomCommand("ramp", 185, deep)).toEqual({ mode: "erg", watts: 1000 });
    expect(crackFloorWatts("ramp", 185, deep)).toBe(1000);
    // Below the cap a Ramp step is untouched: 400 × 0.9 × 2.6 = 936 W.
    const first = roomCommand("ramp", 0, deep);
    expect(first.mode === "erg" && first.watts).toBeCloseTo(936, 9);
  });

  it("compounds with All In: the Grind at 1.04 × 1.10", () => {
    const command = roomCommand("grind", 0, { ...endless, allIn: true });
    expect(command.mode === "erg" && command.watts).toBeCloseTo(286, 9);
  });

  it("is under Tailwind's grade drop and ERG cut", () => {
    const tailwind = { ...endless, tailwind: true };
    const climb = roomCommand("climb", 0, tailwind);
    expect(climb.mode === "sim" && climb.gradePct).toBeCloseTo(4.2, 9);
    const grind = roomCommand("grind", 0, tailwind);
    expect(grind.mode === "erg" && grind.watts).toBeCloseTo(247, 9);
  });
});
