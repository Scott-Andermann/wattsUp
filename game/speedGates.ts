import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";
import { nextCorner } from "@/game/lapPosition";
import type { RiderGate, Track, TrackCorner } from "@/utilities/types";

/**
 * A speed gate is a per-corner speed the rider must reach before the resistance
 * wall releases. Nothing clamps speed anywhere in racing — the wall is the only
 * brake, and reaching the gate is an input rather than something the model does
 * on the rider's behalf.
 *
 * Pure. The reducer runs this for every rider; the write-side latency leads
 * belong to `hooks/useRaceSession.ts` and are the player's alone.
 */

/**
 * The wall. An **absolute override** on the authored grade, never additive: a
 * gate authored on a descent must still be a wall. Moot on The Block, where all
 * four corners sit at 0%, and load-bearing the moment one does not.
 */
export const GATE_WALL_GRADE_PCT = 14;

/** Measured on a KICKR CORE: write to felt resistance. */
export const GATE_ONSET_LATENCY_SEC = 2.25;

/**
 * Measured release spread. Erring high frees the legs slightly before the gate
 * is truly met, which makes a gate marginally cheaper; erring low leaves the
 * wall standing. 2.9 aligns; drop it if gates start to feel soft.
 */
export const GATE_RELEASE_LATENCY_SEC = 2.9;

/**
 * A hold shorter than this cannot be rendered — the write would land and lift
 * inside the actuator's own latency. Such gates are treated as free, so the
 * model never slows a rider for something their legs never felt.
 */
export const GATE_MIN_HOLD_SEC = 1.0;

/** What stops the projection loop when a gate is unreachable at these watts. */
export const PROJECTION_CAP_SEC = 30;

const PROJECTION_STEP_SEC = 0.1;

export interface GateProjectionInput {
  watts: number;
  speedMps: number;
  gateSpeedMps: number;
  massKg: number;
}

/**
 * Seconds until the rider reaches the gate, holding watts constant and running
 * the *real* integrator at the wall grade, undrafted.
 *
 * Holding watts constant is not because watts barely matter — between 150 W and
 * 400 W a T1 hold moves from 5.0 s to 6.9 s. It is sound because this is
 * re-evaluated every tick and only has to be right over the last
 * `GATE_RELEASE_LATENCY_SEC` of the hold.
 */
export function secondsToGate(input: GateProjectionInput): number {
  const { watts, gateSpeedMps, massKg } = input;
  let speedMps = input.speedMps;
  let elapsedSec = 0;

  while (speedMps > gateSpeedMps && elapsedSec < PROJECTION_CAP_SEC) {
    speedMps = advanceVirtualSpeed({
      watts,
      gradePct: GATE_WALL_GRADE_PCT,
      massKg,
      speedMps,
      dt: PROJECTION_STEP_SEC,
      cwKgPerM: SIM_CW_KG_PER_M,
    });
    elapsedSec += PROJECTION_STEP_SEC;
  }

  return elapsedSec;
}

/** The corner a gate is serving. */
export function gateCorner(track: Track, gate: RiderGate): TrackCorner {
  const corner = track.corners.find((c) => c.index === gate.cornerIndex);
  if (!corner) {
    throw new Error(`gate names corner ${gate.cornerIndex}, which this track lacks`);
  }
  return corner;
}

export interface FreeGateInput {
  corner: TrackCorner;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * A gate the rider is already under, or one whose hold is too short for the
 * hardware to render. Neither walls nor sounds — a free gate is a non-event.
 */
export function isFreeGate(input: FreeGateInput): boolean {
  const { corner, speedMps, watts, massKg } = input;
  if (speedMps <= corner.gateSpeedMps) return true;
  return (
    secondsToGate({ watts, speedMps, gateSpeedMps: corner.gateSpeedMps, massKg }) <
    GATE_MIN_HOLD_SEC
  );
}

export interface GateAdvanceInput {
  track: Track;
  gate: RiderGate | null;
  distanceM: number;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * One step of the gate machine, evaluated against the position and speed the
 * rider has already reached. Returns the gate unchanged — by identity — when
 * nothing happened, so the reducer's structural sharing stays intact.
 */
export function advanceGate(input: GateAdvanceInput): RiderGate | null {
  const { track, gate, distanceM, speedMps, watts, massKg } = input;

  if (gate) {
    if (!gate.held) return distanceM > gate.exitDistanceM ? null : gate;
    const corner = gateCorner(track, gate);
    return speedMps <= corner.gateSpeedMps ? { ...gate, held: false } : gate;
  }

  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  if (distanceToEntryM > corner.gateLeadM) return null;

  return {
    cornerIndex: corner.index,
    held: !isFreeGate({ corner, speedMps, watts, massKg }),
    exitDistanceM: distanceM + distanceToEntryM + corner.arcLengthM,
  };
}

export interface WallWriteInput {
  track: Track;
  gate: RiderGate | null;
  distanceM: number;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * Is the wall write due *before* the gate itself arms?
 *
 * The write leads the model by `GATE_ONSET_LATENCY_SEC` so the wall lands on the
 * legs exactly at the arm point, where the model starts holding it. The alert
 * tone rides this edge, which is why the tone genuinely warns rather than
 * announcing a wall that already arrived.
 *
 * False once a gate exists — from there `gate.held` owns the write.
 *
 * The free-gate check runs against the rider's *current* speed, an onset
 * latency before they reach the arm point. If they change speed materially in
 * between, the write can open for a gate that then arms free. Bounded at one
 * latency of wall, and accepted for the prototype.
 */
export function wallWritePending(input: WallWriteInput): boolean {
  const { track, gate, distanceM, speedMps, watts, massKg } = input;
  if (gate) return false;

  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const toArmPointM = distanceToEntryM - corner.gateLeadM;
  if (toArmPointM > speedMps * GATE_ONSET_LATENCY_SEC) return false;

  return !isFreeGate({ corner, speedMps, watts, massKg });
}
