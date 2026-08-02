import { gradeAtDistance, type TrackGeometry } from "@/tracks/geometry";

/**
 * PROTOTYPE — throwaway. A scripted race, not a simulated one.
 *
 * The screen exists to be judged by eye, and the things worth judging — a
 * solo attack, a rider cracking, a pack compressing — have to happen on
 * demand rather than whenever a simulation gets round to them. Nothing here
 * is physics; `advanceVirtualSpeed` is not involved and no rider pays for
 * anything. That is issue #12–#14's work.
 */

export type RiderState = "normal" | "attacking" | "cracked";

export interface RiderSample {
  id: string;
  /** Cumulative across laps. */
  distanceM: number;
  speedMps: number;
  watts: number;
  state: RiderState;
  /** Grade under this rider, for the HUD readout. */
  gradePct: number;
  /** 0 in the wind, 1 fully sheltered. */
  shelter: number;
}

export const PLAYER_ID = "you";
export const RIDER_IDS = [PLAYER_ID, "b1", "b2", "b3", "b4", "b5", "b6", "b7"];
export const RACE_LAPS = 6;
export const RACE_DURATION_SEC = 700;

/** Flat-road pace of the field, about 41 km/h. */
const BASE_SPEED_MPS = 11.4;
/** How hard a gradient bites. 8% costs about a third of the speed. */
const GRADE_SENSITIVITY = 0.045;
const STEP_SEC = 1;

const ATTACKER_ID = "b3";
const ATTACK_START_SEC = 150;
const ATTACK_END_SEC = 200;
/** The catch has to give back everything the attack took, or the "attack" is
 *  just a rider who rode away and stayed away. 50 s at +2.4 m/s buys about
 *  110 m; at −1.6 m/s that takes about 70 s to repay. */
const CAUGHT_BY_SEC = 270;

const CRACKER_ID = "b6";
const CRACK_START_SEC = 300;

/**
 * Each bot's steady offset from the field pace, so the pack is never a single
 * body moving as one. Fixed, not random — the race must replay.
 *
 * These are small on purpose. A steady offset strings the field out linearly
 * for the whole race, so the spread between fastest and slowest is the range
 * of this table times the elapsed time: 0.1 m/s over ten minutes is 60 m, and
 * anything much wider stops reading as a pack well before the finish.
 */
const PACE_OFFSET_MPS: Record<string, number> = {
  [PLAYER_ID]: 0.0,
  b1: 0.055,
  b2: 0.03,
  b3: 0.045,
  b4: 0.012,
  b5: -0.018,
  b6: 0.025,
  b7: -0.045,
};

/** A slow jostle inside the pack, so dots move relative to each other even
 *  when nothing is happening. */
function jostleMps(id: string, tSec: number): number {
  const phase = RIDER_IDS.indexOf(id) * 0.8;
  return 0.35 * Math.sin(tSec / 9 + phase);
}

function scriptedOffsetMps(id: string, tSec: number): number {
  if (id === ATTACKER_ID) {
    if (tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) return 2.4;
    if (tSec >= ATTACK_END_SEC && tSec < CAUGHT_BY_SEC) return -1.6;
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return -1.9;
  return 0;
}

function stateAt(id: string, tSec: number): RiderState {
  if (id === ATTACKER_ID && tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) {
    return "attacking";
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return "cracked";
  return "normal";
}

function speedMpsAt(
  geometry: TrackGeometry,
  id: string,
  tSec: number,
  distanceM: number,
): number {
  const gradePct = gradeAtDistance(geometry, distanceM);
  const gradeFactor = Math.max(0.35, 1 - GRADE_SENSITIVITY * gradePct);
  const flat =
    BASE_SPEED_MPS +
    PACE_OFFSET_MPS[id] +
    jostleMps(id, tSec) +
    scriptedOffsetMps(id, tSec);
  return Math.max(1, flat * gradeFactor);
}

/**
 * The field at time `t`. Pure: same geometry and same `t`, same answer, so
 * the replay can jump anywhere without the race diverging.
 */
export function raceSampleAt(
  geometry: TrackGeometry,
  tSec: number,
): RiderSample[] {
  const clamped = Math.max(0, Math.min(tSec, RACE_DURATION_SEC));

  return RIDER_IDS.map((id) => {
    let distanceM = 0;

    for (let t = 0; t < clamped; t += STEP_SEC) {
      const step = Math.min(STEP_SEC, clamped - t);
      distanceM += speedMpsAt(geometry, id, t, distanceM) * step;
    }

    // Reported at the sampled position, not at the start of the last step:
    // otherwise speed and grade disagree by a step, and a rider cresting the
    // wall reads as slow on the flat.
    const speedMps = speedMpsAt(geometry, id, clamped, distanceM);
    const gradePct = gradeAtDistance(geometry, distanceM);
    const state = stateAt(id, clamped);

    return {
      id,
      distanceM,
      speedMps,
      // Watts are decoration here — a plausible number, not a model.
      watts: Math.round(220 + speedMps * 12 + gradePct * 14),
      state,
      gradePct,
      shelter: shelterFor(id, clamped),
    };
  });
}

/** Scripted, not derived from gaps — the drafting model is issue #11's. */
function shelterFor(id: string, tSec: number): number {
  if (id === ATTACKER_ID && tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) {
    return 0;
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return 0;
  return id === PLAYER_ID ? 0.7 : 0.6;
}
