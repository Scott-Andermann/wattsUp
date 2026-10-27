import {
  advanceVirtualSpeed,
  BIKE_MASS_KG,
  DEFAULT_RIDER_MASS_KG,
  mpsToKph,
  SIM_CW_KG_PER_M,
  steadySpeedMps,
  totalMassKg,
} from "@/game/coursePhysics";

/** Run the integrator to its fixed point at 1 Hz. */
function settle(watts: number, gradePct: number, massKg: number): number {
  let speedMps = 0;
  for (let i = 0; i < 900; i++) {
    speedMps = advanceVirtualSpeed({ watts, gradePct, massKg, speedMps, dt: 1 });
  }
  return speedMps;
}

describe("totalMassKg", () => {
  it("adds the bike to the rider's weight", () => {
    expect(totalMassKg(70)).toBe(70 + BIKE_MASS_KG);
  });

  it("falls back when the profile has no usable weight", () => {
    expect(totalMassKg(null)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
    expect(totalMassKg(0)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
    expect(totalMassKg(undefined)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
  });
});

describe("advanceVirtualSpeed", () => {
  // Regression fixture. At 93kg total the resistive force on a 6% grade is
  // 58.26 N (gravity plus rolling). FE-C defines cw as Cd·A·ρ, so drag power
  // is ½·cw·v³ and 250 = 58.26·v + 0.5·SIM_CW_KG_PER_M·v³ settles at
  // 4.06 m/s (14.6 km/h). Any change to the constants or the force balance
  // moves this.
  it("settles at the analytic steady state on a climb", () => {
    const settled = settle(250, 6, DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);

    expect(settled).toBeGreaterThan(4.0);
    expect(settled).toBeLessThan(4.15);
  });

  it("makes a heavier rider slower up the same climb", () => {
    const light = settle(250, 6, 63);
    const heavy = settle(250, 6, 103);

    expect(heavy).toBeLessThan(light);
  });

  it("accelerates from a standstill without diverging", () => {
    const first = advanceVirtualSpeed({
      watts: 250,
      gradePct: 6,
      massKg: 83,
      speedMps: 0,
      dt: 1,
    });

    expect(Number.isFinite(first)).toBe(true);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10);
  });

  it("stalls the rider who stops pedalling on a climb", () => {
    let speedMps = 5;
    for (let i = 0; i < 60; i++) {
      speedMps = advanceVirtualSpeed({
        watts: 0,
        gradePct: 6,
        massKg: 83,
        speedMps,
        dt: 1,
      });
    }

    expect(speedMps).toBe(0);
  });

  it("lets a rider coast down a descent at zero watts", () => {
    const coasting = advanceVirtualSpeed({
      watts: 0,
      gradePct: -5,
      massKg: 83,
      speedMps: 0,
      dt: 1,
    });

    expect(coasting).toBeGreaterThan(0);
  });

  it("holds speed when no time passes", () => {
    expect(
      advanceVirtualSpeed({ watts: 250, gradePct: 0, massKg: 83, speedMps: 8, dt: 0 }),
    ).toBe(8);
  });

  it("converts to kph", () => {
    expect(mpsToKph(10)).toBeCloseTo(36, 6);
  });
});

describe("advanceVirtualSpeed cwKgPerM", () => {
  const base = { watts: 250, gradePct: 0, massKg: 93, speedMps: 11, dt: 1 };

  it("defaults to SIM_CW_KG_PER_M", () => {
    expect(advanceVirtualSpeed(base)).toBe(
      advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M })
    );
  });

  it("accelerates harder in the draft than in the wind", () => {
    const sheltered = advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M * 0.6 });
    expect(sheltered).toBeGreaterThan(advanceVirtualSpeed(base));
  });

  it("removes exactly the drag the halved coefficient accounts for", () => {
    // drag = 0.5 * cw * v^2, so halving cw returns half the drag force to the rider.
    const halved = advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M / 2 });
    const recovered = (0.5 * (SIM_CW_KG_PER_M / 2) * 11 * 11) / 93;
    expect(halved - advanceVirtualSpeed(base)).toBeCloseTo(recovered, 12);
  });
});

describe("steadySpeedMps", () => {
  const massKg = DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG;
  const accelAt = (watts: number, gradePct: number, speedMps: number) =>
    advanceVirtualSpeed({ watts, gradePct, massKg, speedMps, dt: 1 }) - speedMps;

  it.each([
    [225, 5],
    [250, 6],
    [400, 0],
    [150, -3],
  ])("is the speed %d W holds on %d%% with zero acceleration", (watts, gradePct) => {
    const v = steadySpeedMps(watts, gradePct, massKg);
    expect(v).toBeGreaterThan(0);
    expect(Math.abs(accelAt(watts, gradePct, v))).toBeLessThan(1e-6);
  });

  it("agrees with the integrator's fixed point", () => {
    expect(steadySpeedMps(250, 6, massKg)).toBeCloseTo(settle(250, 6, massKg), 6);
  });

  it("is zero when the watts cannot turn the pedals over on the grade", () => {
    expect(steadySpeedMps(20, 10, massKg)).toBe(0);
  });
});
