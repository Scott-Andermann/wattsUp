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
 * Hold: the band's low edge. Climb: CLIMB_FLOOR_PCT of FTP.
 */
export function crackFloorWatts(
  kind: RunRoomKind,
  _elapsedSec: number,
  ctx: RoomContext,
): number {
  switch (kind) {
    case "hold":
      return holdBandWatts(ctx)[0];
    case "climb":
      return ctx.ftp * CLIMB_FLOOR_PCT;
  }
}

/**
 * Base points earned by one sample. A Climb is time-boxed, so it pays for
 * speed: each second earns virtual speed over par.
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
  }
}
