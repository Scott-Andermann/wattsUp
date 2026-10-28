import { steadySpeedMps } from "@/game/coursePhysics";
import type { RunRoomKind, TrainerCommand } from "@/utilities/types";

/**
 * Room definitions for a run: what each room has the trainer hold and how it
 * pays out. Every number is a tuning guess, exported so tests pin it.
 */

export const HOLD_SEC = 240;
/** Set so ~90 % FTP is the natural effort. */
export const HOLD_GRADE_PCT = 2;
/** Share of FTP, both edges inclusive, that earns Hold points. */
export const HOLD_BAND_PCT = [0.88, 0.94] as const;

export const CLIMB_SEC = 240;
export const CLIMB_GRADE_PCT = 5;
/** Share of FTP whose steady speed up the climb is par. */
export const CLIMB_PAR_PCT = 0.9;
/** Share of FTP a Climb's crack floor sits at. */
export const CLIMB_FLOOR_PCT = 0.85;

export const GRIND_SEC = 180;
/** Share of FTP a Grind holds in ERG. */
export const GRIND_PCT = 1.0;

/** The boss: ERG from RAMP_START_PCT of FTP, up RAMP_STEP_PCT every RAMP_STEP_SEC to RAMP_CAP_PCT. */
export const RAMP_START_PCT = 0.9;
export const RAMP_STEP_PCT = 0.05;
export const RAMP_CAP_PCT = 1.2;
export const RAMP_STEP_SEC = 30;
/** Paid as each step is completed. */
export const RAMP_POINTS_PER_STEP = 30;
/** 0.90 → 1.20 in 0.05 steps: seven. */
const RAMP_STEPS = Math.round((RAMP_CAP_PCT - RAMP_START_PCT) / RAMP_STEP_PCT) + 1;

/**
 * Opening seconds of an ERG room in which the trainer settles onto its target:
 * no points and no crack floor.
 */
export const ERG_SETTLE_SEC = 3;
export const SPRINT_SEC = 20;
export const SPRINT_GRADE_PCT = 1;
/** A Sprint scores its best average over this many seconds. */
export const SPRINT_PEAK_WINDOW_SEC = 5;

export interface RoomContext {
  ftp: number;
  /** Rider plus bike. */
  massKg: number;
}

export function roomDurationSec(kind: RunRoomKind): number {
  switch (kind) {
    case "hold":
      return HOLD_SEC;
    case "climb":
      return CLIMB_SEC;
    case "grind":
      return GRIND_SEC;
    case "sprint":
      return SPRINT_SEC;
    case "ramp":
      return RAMP_STEPS * RAMP_STEP_SEC;
  }
}

export function roomCommand(
  kind: RunRoomKind,
  elapsedSec: number,
  ctx: RoomContext,
): TrainerCommand {
  switch (kind) {
    case "hold":
      return { mode: "sim", gradePct: HOLD_GRADE_PCT };
    case "climb":
      return { mode: "sim", gradePct: CLIMB_GRADE_PCT };
    case "grind":
      return { mode: "erg", watts: grindWatts(ctx) };
    case "sprint":
      return { mode: "sim", gradePct: SPRINT_GRADE_PCT };
    case "ramp":
      return { mode: "erg", watts: rampWatts(elapsedSec, ctx) };
  }
}

/** Ramp steps completed by `elapsedSec` into the room. */
export function rampStepsSurvived(elapsedSec: number): number {
  return Math.min(RAMP_STEPS, Math.floor(elapsedSec / RAMP_STEP_SEC));
}

/** The Ramp's ERG target at `elapsedSec`: the current step, held at the cap once reached. */
export function rampWatts(elapsedSec: number, ctx: Pick<RoomContext, "ftp">): number {
  const step = Math.min(RAMP_STEPS - 1, rampStepsSurvived(elapsedSec));
  // Summed rather than multiplied by (start + step × pct), which drifts off the half-watt.
  return ctx.ftp * RAMP_START_PCT + ctx.ftp * RAMP_STEP_PCT * step;
}

/** [low, high] watts of the Hold band. */
export function holdBandWatts(ctx: Pick<RoomContext, "ftp">): [number, number] {
  return [ctx.ftp * HOLD_BAND_PCT[0], ctx.ftp * HOLD_BAND_PCT[1]];
}

/** The ERG target a Grind holds. */
export function grindWatts(ctx: Pick<RoomContext, "ftp">): number {
  return ctx.ftp * GRIND_PCT;
}

/** The speed CLIMB_PAR_PCT of FTP holds up the climb, for this rider's mass. */
export function climbParSpeedMps(ctx: RoomContext): number {
  return steadySpeedMps(ctx.ftp * CLIMB_PAR_PCT, CLIMB_GRADE_PCT, ctx.massKg);
}

/**
 * Watts the shared crack detector measures this room's shortfall against.
 * Hold: the band's low edge. Climb: CLIMB_FLOOR_PCT of FTP. Sprint: null, no
 * crack check, so it never latches. Grind: the ERG target, once the trainer
 * has settled. Ramp: the current step's target, once settled at the room's
 * open. Null means no crack check.
 */
export function crackFloorWatts(
  kind: RunRoomKind,
  elapsedSec: number,
  ctx: RoomContext,
): number | null {
  switch (kind) {
    case "hold":
      return holdBandWatts(ctx)[0];
    case "climb":
      return ctx.ftp * CLIMB_FLOOR_PCT;
    case "grind":
      return elapsedSec < ERG_SETTLE_SEC ? null : grindWatts(ctx);
    case "ramp":
      return elapsedSec < ERG_SETTLE_SEC ? null : rampWatts(elapsedSec, ctx);
    case "sprint":
      return null;
  }
}

/**
 * Base points earned by one sample starting `elapsedSec` into the room. A
 * Climb is time-boxed, so it pays for speed: each second earns virtual speed
 * over par. A Sprint earns nothing per sample; sprintPoints scores it. A Grind
 * pays each second survived past the settle; its crack floor is what holds the
 * rider to the target. A Ramp pays RAMP_POINTS_PER_STEP as each step completes.
 */
export function accruePoints(
  kind: RunRoomKind,
  elapsedSec: number,
  watts: number,
  dtSec: number,
  speedMps: number,
  ctx: RoomContext,
): number {
  switch (kind) {
    case "hold": {
      const [low, high] = holdBandWatts(ctx);
      return watts >= low && watts <= high ? dtSec : 0;
    }
    case "climb":
      return dtSec * (speedMps / climbParSpeedMps(ctx));
    case "grind":
      return Math.max(0, elapsedSec + dtSec - Math.max(elapsedSec, ERG_SETTLE_SEC));
    case "ramp":
      return (
        RAMP_POINTS_PER_STEP *
        (rampStepsSurvived(elapsedSec + dtSec) - rampStepsSurvived(elapsedSec))
      );
    case "sprint":
      return 0;
  }
}

/**
 * Sprint points: 100 × the best SPRINT_PEAK_WINDOW_SEC average watts ÷ FTP.
 * Samples hold their watts for their length, so the best window starts or
 * ends on a sample edge; every such window is tried. Time short of a full
 * window counts as 0 W.
 */
export function sprintPoints(recent: { watts: number; dtSec: number }[], ftp: number): number {
  const edges = [0];
  for (const s of recent) edges.push(edges[edges.length - 1] + s.dtSec);
  const total = edges[edges.length - 1];
  const W = SPRINT_PEAK_WINDOW_SEC;

  /** Joules over [from, to]. */
  const energy = (from: number, to: number) =>
    recent.reduce(
      (sum, s, i) => sum + s.watts * Math.max(0, Math.min(to, edges[i + 1]) - Math.max(from, edges[i])),
      0,
    );

  let best = energy(0, Math.min(W, total));
  for (const edge of edges) {
    if (edge + W <= total) best = Math.max(best, energy(edge, edge + W));
    if (edge - W >= 0) best = Math.max(best, energy(edge - W, edge));
  }
  return (100 * (best / W)) / ftp;
}
