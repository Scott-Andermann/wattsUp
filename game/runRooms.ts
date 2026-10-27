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
    case "sprint":
      return SPRINT_SEC;
  }
}

export function roomCommand(
  kind: RunRoomKind,
  _elapsedSec: number,
  _ctx: RoomContext,
): TrainerCommand {
  switch (kind) {
    case "hold":
      return { mode: "sim", gradePct: HOLD_GRADE_PCT };
    case "climb":
      return { mode: "sim", gradePct: CLIMB_GRADE_PCT };
    case "sprint":
      return { mode: "sim", gradePct: SPRINT_GRADE_PCT };
  }
}

/** [low, high] watts of the Hold band. */
export function holdBandWatts(ctx: Pick<RoomContext, "ftp">): [number, number] {
  return [ctx.ftp * HOLD_BAND_PCT[0], ctx.ftp * HOLD_BAND_PCT[1]];
}

/** The speed CLIMB_PAR_PCT of FTP holds up the climb, for this rider's mass. */
export function climbParSpeedMps(ctx: RoomContext): number {
  return steadySpeedMps(ctx.ftp * CLIMB_PAR_PCT, CLIMB_GRADE_PCT, ctx.massKg);
}

/**
 * Watts the shared crack detector measures this room's shortfall against.
 * Hold: the band's low edge. Climb: CLIMB_FLOOR_PCT of FTP. Sprint: null, no
 * crack check, so it never latches.
 */
export function crackFloorWatts(
  kind: RunRoomKind,
  _elapsedSec: number,
  ctx: RoomContext,
): number | null {
  switch (kind) {
    case "hold":
      return holdBandWatts(ctx)[0];
    case "climb":
      return ctx.ftp * CLIMB_FLOOR_PCT;
    case "sprint":
      return null;
  }
}

/**
 * Base points earned by one sample. A Climb is time-boxed, so it pays for
 * speed: each second earns virtual speed over par. A Sprint earns nothing per
 * sample; sprintPoints scores it.
 */
export function accruePoints(
  kind: RunRoomKind,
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
