import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  GATE_WALL_GRADE_PCT,
  PROJECTION_CAP_SEC,
  secondsToGate,
} from "@/game/speedGates";

const MASS_KG = 93;
const mps = (kph: number) => kph / 3.6;

/** The Block's T1: a 42 kph approach onto an 18 kph gate. */
const t1 = (watts: number) =>
  secondsToGate({ watts, speedMps: mps(42), gateSpeedMps: mps(18), massKg: MASS_KG });

describe("secondsToGate", () => {
  it("is zero when the rider is already at or under the gate", () => {
    expect(secondsToGate({ watts: 250, speedMps: 5, gateSpeedMps: 5, massKg: MASS_KG })).toBe(0);
    expect(secondsToGate({ watts: 250, speedMps: 4, gateSpeedMps: 5, massKg: MASS_KG })).toBe(0);
  });

  it("projects T1's hold at race watts", () => {
    // The spec's tuned figure is 5.6 s. Banded, not pinned: the integrator's
    // step size is an implementation detail and should be free to move.
    expect(t1(250)).toBeGreaterThan(5);
    expect(t1(250)).toBeLessThan(6.5);
  });

  it("takes materially longer at higher watts — power fights the wall", () => {
    expect(t1(400)).toBeGreaterThan(t1(150) * 1.25);
  });

  it("runs the wall grade undrafted, not the terrain", () => {
    // One projection step must be one step of the real integrator at the wall,
    // so the estimate and the truth cannot drift apart.
    const speedMps = mps(42);
    const afterOneStep = advanceVirtualSpeed({
      watts: 250,
      gradePct: GATE_WALL_GRADE_PCT,
      massKg: MASS_KG,
      speedMps,
      dt: 0.1,
      cwKgPerM: SIM_CW_KG_PER_M,
    });
    const fromStepped = secondsToGate({
      watts: 250,
      speedMps: afterOneStep,
      gateSpeedMps: mps(18),
      massKg: MASS_KG,
    });
    expect(t1(250)).toBeCloseTo(fromStepped + 0.1, 6);
  });

  it("caps rather than looping forever when the wall cannot hold the rider", () => {
    const unreachable = secondsToGate({
      watts: 5000,
      speedMps: 10,
      gateSpeedMps: 1,
      massKg: MASS_KG,
    });
    expect(unreachable).toBeCloseTo(PROJECTION_CAP_SEC, 6);
  });
});
