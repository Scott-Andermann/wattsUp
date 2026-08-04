import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  GATE_ONSET_LATENCY_SEC,
  GATE_WALL_GRADE_PCT,
  PROJECTION_CAP_SEC,
  secondsToGate,
  advanceGate,
  wallWritePending,
} from "@/game/speedGates";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RiderGate } from "@/utilities/types";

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

const track = deriveTrack(THE_BLOCK);
const T1 = track.corners[0];
const T2 = track.corners[1];
const armPointM = T1.entryDistanceM - T1.gateLeadM;
const base = { track, watts: 250, massKg: MASS_KG };
const heldAtT1: RiderGate = {
  cornerIndex: T1.index,
  held: true,
  exitDistanceM: T1.exitDistanceM,
};

describe("advanceGate — arming", () => {
  it("does not arm before the lead", () => {
    expect(
      advanceGate({ ...base, gate: null, distanceM: armPointM - 1, speedMps: 12 }),
    ).toBeNull();
  });

  it("arms held at the lead, recording the exit as an absolute distance", () => {
    expect(
      advanceGate({ ...base, gate: null, distanceM: armPointM, speedMps: 12 }),
    ).toEqual({
      cornerIndex: T1.index,
      held: true,
      exitDistanceM: T1.exitDistanceM,
    });
  });

  it("arms free when the rider is already under the gate", () => {
    const gate = advanceGate({
      ...base,
      gate: null,
      distanceM: armPointM,
      speedMps: T1.gateSpeedMps - 0.1,
    });
    expect(gate?.held).toBe(false);
  });

  it("arms free when the hold would be too short to render", () => {
    // A hair over the gate: the projection comes in well under GATE_MIN_HOLD_SEC.
    const gate = advanceGate({
      ...base,
      gate: null,
      distanceM: armPointM,
      speedMps: T1.gateSpeedMps + 0.05,
    });
    expect(gate?.held).toBe(false);
  });
});

describe("advanceGate — holding and clearing", () => {
  it("holds until the gate speed is reached, and clears exactly there", () => {
    expect(
      advanceGate({ ...base, gate: heldAtT1, distanceM: 100, speedMps: T1.gateSpeedMps + 0.01 }),
    ).toBe(heldAtT1);
    expect(
      advanceGate({ ...base, gate: heldAtT1, distanceM: 100, speedMps: T1.gateSpeedMps }),
    ).toEqual({ ...heldAtT1, held: false });
  });

  it("carries the wall past the corner when the gate is never met", () => {
    expect(
      advanceGate({
        ...base,
        gate: heldAtT1,
        distanceM: T1.exitDistanceM + 50,
        speedMps: 12,
      }),
    ).toBe(heldAtT1);
  });

  it("blocks the next corner from arming while a gate is held", () => {
    const atT2Lead = T2.entryDistanceM - T2.gateLeadM;
    const gate = advanceGate({ ...base, gate: heldAtT1, distanceM: atT2Lead, speedMps: 12 });
    expect(gate?.cornerIndex).toBe(T1.index);
  });
});

describe("advanceGate — disarming", () => {
  const cleared: RiderGate = { ...heldAtT1, held: false };

  it("holds the slot until the rider is past the exit", () => {
    expect(
      advanceGate({ ...base, gate: cleared, distanceM: T1.exitDistanceM, speedMps: 12 }),
    ).toBe(cleared);
  });

  it("disarms past the exit, freeing the next corner", () => {
    expect(
      advanceGate({ ...base, gate: cleared, distanceM: T1.exitDistanceM + 0.01, speedMps: 12 }),
    ).toBeNull();
  });

  it("disarms on absolute distance, so lap 2's gate is not confused with lap 1's", () => {
    const lap2Exit = track.lapDistanceM + T1.exitDistanceM;
    const onLap2: RiderGate = { ...cleared, exitDistanceM: lap2Exit };
    expect(
      advanceGate({ ...base, gate: onLap2, distanceM: lap2Exit - 1, speedMps: 12 }),
    ).toBe(onLap2);
    expect(
      advanceGate({ ...base, gate: onLap2, distanceM: lap2Exit + 1, speedMps: 12 }),
    ).toBeNull();
  });
});

describe("wallWritePending", () => {
  it("opens the write a full onset latency of travel ahead of the arm point", () => {
    const speedMps = 12;
    const writeFromM = armPointM - speedMps * GATE_ONSET_LATENCY_SEC;
    expect(
      wallWritePending({ ...base, gate: null, distanceM: writeFromM - 1, speedMps }),
    ).toBe(false);
    expect(
      wallWritePending({ ...base, gate: null, distanceM: writeFromM + 1, speedMps }),
    ).toBe(true);
  });

  it("stops driving the write once the gate itself has armed", () => {
    // From here `gate.held` owns the write, so this must not double-count.
    expect(
      wallWritePending({ ...base, gate: heldAtT1, distanceM: armPointM + 5, speedMps: 12 }),
    ).toBe(false);
  });

  it("never writes for a gate the rider will arrive under", () => {
    expect(
      wallWritePending({
        ...base,
        gate: null,
        distanceM: armPointM - 5,
        speedMps: T1.gateSpeedMps - 0.5,
      }),
    ).toBe(false);
  });
});
