import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { BRAKE_GRADE_OFFSET_PCT, brakeArmed } from "@/game/cornering";
import { SIM_CRR, SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import {
  DEFAULT_DRAFT_GAIN_KAPPA,
  draftGradeOffsetPct,
  effectiveShelter,
  quantiseDraftOffsetPct,
} from "@/game/drafting";
import {
  gapAheadM,
  initRaceState,
  makeRaceReducer,
  playerRider,
} from "@/game/raceReducer";
import { useRideClock } from "@/hooks/useRideClock";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty, RaceState, SensorTick } from "@/utilities/types";

export interface ComposeGradeInput {
  terrainPct: number;
  /** Is the *write* window open — not whether the model is braking. */
  braking: boolean;
  shelter: number;
  speedMps: number;
  massKg: number;
  kappa: number;
  lastDraftPct: number;
}

/**
 * The one grade field carries three things at once, in priority order:
 * terrain, the corner spike, and the draft offset.
 *
 * The spike has priority because it is 8-10% and unmistakable, where the draft
 * is sub-percent and never resolves as an event. Zeroing the draft for the whole
 * armed window keeps the wall clean; the model and the HUD stay sheltered
 * throughout, so only the feel changes.
 */
export function composeRaceGradePct(input: ComposeGradeInput): {
  gradePct: number;
  draftPct: number;
} {
  const { terrainPct, braking, shelter, speedMps, massKg, kappa, lastDraftPct } = input;

  if (braking) {
    return { gradePct: terrainPct + BRAKE_GRADE_OFFSET_PCT, draftPct: 0 };
  }

  const desired = draftGradeOffsetPct(shelter, speedMps, massKg, kappa);
  const draftPct = quantiseDraftOffsetPct(desired, lastDraftPct);
  return { gradePct: terrainPct + draftPct, draftPct };
}

/** The full simulation snapshot this hook wants the trainer to hold. Mirrors
 *  `SimulationParameters` in `services/ble/ftmsControl.ts`, so the write seam
 *  passes straight through to `setDesiredSim`. */
export interface RaceSimParameters {
  gradePct: number;
  crr: number;
  cw: number;
  windSpeedMps: number;
}

/** Flat road, no wind: the sim snapshot every neutral/flat write is built on. */
export const FLAT_SIM_PARAMS: RaceSimParameters = {
  gradePct: 0,
  crr: SIM_CRR,
  cw: SIM_CW_KG_PER_M,
  windSpeedMps: 0,
};

export interface UseRaceSessionOptions {
  playerFtp: number;
  massKg: number;
  difficulty: RaceDifficulty;
  seed: number;
  draftGainKappa?: number;
  /** Absent in tests and on a dumb trainer. */
  onSimParameters?: (params: RaceSimParameters) => void;
  /**
   * False while the rider is still warming up. The race must not advance and
   * must not touch the trainer's grade before the screen hands over.
   */
  enabled?: boolean;
}

export interface RaceSession {
  state: RaceState;
  gradePct: number;
  /** Effective draft shelter, 0..1, for the HUD's chevron indicator. */
  shelter: number;
  pause: () => void;
  resume: () => void;
  end: () => void;
}

const track = deriveTrack(THE_BLOCK);
const raceReducer = makeRaceReducer(track);

/**
 * Runs one race off the live trainer feed. Same clock as a course ride; the
 * terrain, the corner spike and the draft offset are summed into one grade.
 */
export function useRaceSession(
  lastTick: SensorTick | null,
  opts: UseRaceSessionOptions,
): RaceSession {
  const { playerFtp, massKg, difficulty, seed, onSimParameters } = opts;
  const enabled = opts.enabled ?? true;
  const kappa = opts.draftGainKappa ?? DEFAULT_DRAFT_GAIN_KAPPA;

  const [state, dispatch] = useReducer(
    raceReducer,
    { track, playerFtp, massKg, difficulty, seed, draftGainKappa: kappa },
    initRaceState,
  );

  const lastDraftPct = useRef(0);
  const [gradePct, setGradePct] = useState(0);
  const [shelter, setShelter] = useState(0);

  const ended = state.status === "ended";

  useRideClock(lastTick, enabled && !ended, (tick, dt) => {
    dispatch({ type: "tick", watts: tick.watts, dtSec: dt });
  });

  const player = playerRider(state);

  // The reducer has already folded the latest tick by the time this runs, so
  // the write is computed off the position the model actually reached.
  useEffect(() => {
    if (ended || !enabled) return;

    // Neutral is an easy pedal by definition: flat, no corner spike, no draft.
    // The first real grade write is the terrain under the line itself.
    if (state.phase === "neutral") {
      lastDraftPct.current = 0;
      setShelter(0);
      setGradePct(0);
      onSimParameters?.(FLAT_SIM_PARAMS);
      return;
    }

    const gapM = gapAheadM(state, player.riderId);
    const nextShelter = effectiveShelter(gapM, player.skills);
    const terrainPct = trackGradeAt(player.distanceM);
    const braking = brakeArmed(track, player.skills, player.distanceM, player.speedMps);

    const { gradePct: next, draftPct } = composeRaceGradePct({
      terrainPct,
      braking,
      shelter: nextShelter,
      speedMps: player.speedMps,
      massKg: state.massKg,
      kappa: state.draftGainKappa,
      lastDraftPct: lastDraftPct.current,
    });

    lastDraftPct.current = draftPct;
    setShelter(nextShelter);
    setGradePct(next);

    // Dedup, indication gating and desired-to-applied reconciliation all live in
    // the BLE layer. This hook writes what it wants and does not rate-limit.
    onSimParameters?.({
      ...FLAT_SIM_PARAMS,
      gradePct: next, // `cw` is pinned flat — the grade carries the draft
    });
  }, [state, player, onSimParameters, ended, enabled]);

  const pause = useCallback(() => dispatch({ type: "pause" }), []);
  const resume = useCallback(() => dispatch({ type: "resume" }), []);
  const end = useCallback(
    () => dispatch({ type: "end", reason: "abandoned" }),
    [],
  );

  return useMemo(
    () => ({ state, gradePct, shelter, pause, resume, end }),
    [state, gradePct, shelter, pause, resume, end],
  );
}

function trackGradeAt(distanceM: number): number {
  const lapLocalM =
    distanceM - Math.floor(distanceM / track.lapDistanceM) * track.lapDistanceM;
  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }
  return gradePct;
}
