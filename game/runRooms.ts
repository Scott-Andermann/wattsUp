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

export interface RoomContext {
  ftp: number;
}

export function roomDurationSec(kind: RunRoomKind): number {
  switch (kind) {
    case "hold":
      return HOLD_SEC;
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
  }
}

/** [low, high] watts of the Hold band. */
export function holdBandWatts(ctx: RoomContext): [number, number] {
  return [ctx.ftp * HOLD_BAND_PCT[0], ctx.ftp * HOLD_BAND_PCT[1]];
}

/**
 * Watts the shared crack detector measures this room's shortfall against.
 * Hold: the band's low edge.
 */
export function crackFloorWatts(
  kind: RunRoomKind,
  _elapsedSec: number,
  ctx: RoomContext,
): number {
  switch (kind) {
    case "hold":
      return holdBandWatts(ctx)[0];
  }
}

/** Base points earned by one sample. */
export function accruePoints(
  kind: RunRoomKind,
  watts: number,
  dtSec: number,
  ctx: RoomContext,
): number {
  switch (kind) {
    case "hold": {
      const [low, high] = holdBandWatts(ctx);
      return watts >= low && watts <= high ? dtSec : 0;
    }
  }
}
