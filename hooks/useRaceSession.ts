import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { SIM_CRR, SIM_CW_KG_PER_M, mpsToKph } from "@/game/coursePhysics";
import {
  DEFAULT_DRAFT_GAIN_KAPPA,
  draftGradeOffsetPct,
  effectiveShelter,
  quantiseDraftOffsetPct,
} from "@/game/drafting";
import { nextCorner } from "@/game/lapPosition";
import {
  GATE_RELEASE_LATENCY_SEC,
  GATE_WALL_GRADE_PCT,
  gateCorner,
  secondsToGate,
  wallWritePending,
} from "@/game/speedGates";
import {
  gapAheadM,
  initRaceState,
  makeRaceReducer,
  playerRider,
} from "@/game/raceReducer";
import { useRideClock } from "@/hooks/useRideClock";
import { useRideRecorder } from "@/hooks/useRideRecorder";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type {
  RaceDifficulty,
  RaceState,
  ResolvedTick,
  RideRecording,
  SensorTick,
} from "@/utilities/types";

export interface ComposeGradeInput {
  terrainPct: number;
  /** Is the wall being *written* — not whether the model is holding a gate. */
  wall: boolean;
  shelter: number;
  speedMps: number;
  massKg: number;
  kappa: number;
  lastDraftPct: number;
}

/**
 * The one grade field carries terrain, the gate wall and the draft offset.
 *
 * The wall *replaces* the other two rather than summing with them. It is an
 * absolute 14% because it is a brake, not a hill: adding it to The Block's 8%
 * climb would write 22%, past where hardware clamps silently. Zeroing the draft
 * for the whole write window keeps the wall clean; the model and the HUD stay
 * sheltered throughout, so only the feel changes.
 */
export function composeRaceGradePct(input: ComposeGradeInput): {
  gradePct: number;
  draftPct: number;
} {
  const { terrainPct, wall, shelter, speedMps, massKg, kappa, lastDraftPct } = input;

  if (wall) return { gradePct: GATE_WALL_GRADE_PCT, draftPct: 0 };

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
  /** True while the wall is written. Drives the alert tone and the HUD cue. */
  wallWrite: boolean;
  /** True while the model holds a gate. Its falling edge is the confirm tone. */
  gateHeld: boolean;
  /** The gate being served, in kph, or null when there is none to show. */
  gateTargetKph: number | null;
  /** The samples recorded so far. Taken once, at commit time. */
  snapshotRecording: () => RideRecording;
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
  /** The corner whose release write has already gone out. One shot per gate. */
  const releaseLatch = useRef<number | null>(null);
  const [wallWrite, setWallWrite] = useState(false);
  const [gateHeld, setGateHeld] = useState(false);
  const [gateTargetKph, setGateTargetKph] = useState<number | null>(null);

  const ended = state.status === "ended";

  const recorder = useRideRecorder();
  const pendingSample = useRef<{ tick: ResolvedTick; dt: number } | null>(null);

  useRideClock(lastTick, enabled && !ended, (tick, dt) => {
    // Held rather than recorded here: the speed a race sample carries is the
    // reducer's, and the reducer has not folded this tick yet. A course ride
    // recomputes its own step instead, which a race cannot — the step is
    // sub-stepped against a whole field of drafting bots.
    pendingSample.current = { tick, dt };
    dispatch({ type: "tick", watts: tick.watts, dtSec: dt });
  });

  const player = playerRider(state);

  // Keyed on elapsedSec, which advances only on a tick the reducer actually
  // ran. A tick swallowed by a pause therefore leaves its held sample to be
  // overwritten by the next live one rather than recorded at a stale speed.
  useEffect(() => {
    const pending = pendingSample.current;
    if (!pending) return;
    pendingSample.current = null;

    // Substituting the racing speed is what keeps the recorder's distance
    // honest: in simulation mode the trainer reports its own flywheel speed,
    // which has nothing to do with where the rider is on the track.
    recorder.record(
      { ...pending.tick, speedKph: mpsToKph(player.speedMps) },
      pending.dt,
      Date.now(),
    );
  }, [state.elapsedSec, player, recorder]);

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

    const gate = player.gate;
    if (gate === null) releaseLatch.current = null;

    const held = gate?.held ?? false;
    const corner = gate ? gateCorner(track, gate) : null;

    // Fire the release a latency early, projected off the real integrator, so
    // the legs come free at the moment the model reaches the gate. Latched:
    // a surge after this point buys early relief rather than re-arming a wall.
    if (
      gate &&
      corner &&
      held &&
      releaseLatch.current !== gate.cornerIndex &&
      secondsToGate({
        watts: player.watts,
        speedMps: player.speedMps,
        gateSpeedMps: corner.gateSpeedMps,
        massKg: state.massKg,
      }) <= GATE_RELEASE_LATENCY_SEC
    ) {
      releaseLatch.current = gate.cornerIndex;
    }

    const released = gate !== null && releaseLatch.current === gate.cornerIndex;
    const pending = wallWritePending({
      track,
      gate,
      distanceM: player.distanceM,
      speedMps: player.speedMps,
      watts: player.watts,
      massKg: state.massKg,
    });
    const wall = (pending || held) && !released;

    const gapM = gapAheadM(state, player.riderId);
    const nextShelter = wall ? 0 : effectiveShelter(gapM, player.skills);
    const terrainPct = trackGradeAt(player.distanceM);

    const { gradePct: next, draftPct } = composeRaceGradePct({
      terrainPct,
      wall,
      shelter: nextShelter,
      speedMps: player.speedMps,
      massKg: state.massKg,
      kappa: state.draftGainKappa,
      lastDraftPct: lastDraftPct.current,
    });

    // The cue tracks the write, so it appears with the alert tone rather than
    // with the wall it is warning about.
    const served = corner ?? nextCorner(track, player.distanceM).corner;
    lastDraftPct.current = draftPct;
    setShelter(nextShelter);
    setGradePct(next);
    setWallWrite(wall);
    setGateHeld(held);
    setGateTargetKph(wall || held ? mpsToKph(served.gateSpeedMps) : null);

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
  const snapshotRecording = useCallback(() => recorder.snapshot(), [recorder]);

  return useMemo(
    () => ({
      state,
      gradePct,
      shelter,
      wallWrite,
      gateHeld,
      gateTargetKph,
      snapshotRecording,
      pause,
      resume,
      end,
    }),
    [
      state,
      gradePct,
      shelter,
      wallWrite,
      gateHeld,
      gateTargetKph,
      snapshotRecording,
      pause,
      resume,
      end,
    ],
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
