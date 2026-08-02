/**
 * The gap to the rider ahead and the gap to the leader, and which riders
 * those are.
 *
 * PROTOTYPE — throwaway, but pure and tested, because both halves of it are
 * jitter suppression and jitter is invisible in a screenshot. A raw per-tick
 * figure flickers, and two riders swapping wheels flips the label every tick.
 */

export interface RiderSnapshot {
  id: string;
  /** Cumulative, not lap-local. Riders on different laps must still compare. */
  distanceM: number;
}

export interface AheadState {
  /** The rider the readout is about. Null when the player leads the race. */
  riderId: string | null;
  /** Whoever is trying to take the label, and for how many ticks. */
  challengerId: string | null;
  challengerTicks: number;
  /** Smoothed, in metres. */
  gapM: number;
}

export const INITIAL_AHEAD: AheadState = {
  riderId: null,
  challengerId: null,
  challengerTicks: 0,
  gapM: 0,
};

/** A challenger must beat the incumbent by more than this to count at all. */
export const AHEAD_MIN_LEAD_M = 1;
/** ...and must do it this many ticks running before the label moves. */
export const AHEAD_HOLD_TICKS = 2;
/** Time constant of the gap average. Two seconds reads as steady without lagging. */
export const GAP_TAU_SEC = 2;

/** Exponential moving average, framed in time rather than in ticks so a late
 *  tick weighs correctly. */
export function smoothGapM(prevM: number, nextM: number, dtSec: number): number {
  const alpha = 1 - Math.exp(-Math.max(dtSec, 0) / GAP_TAU_SEC);
  return prevM + (nextM - prevM) * alpha;
}

export function gapSeconds(gapM: number, playerSpeedMps: number): number {
  return playerSpeedMps > 0 ? gapM / playerSpeedMps : 0;
}

export function updateAhead(
  prev: AheadState,
  riders: RiderSnapshot[],
  playerId: string,
  dtSec: number,
): AheadState {
  const player = riders.find((r) => r.id === playerId);
  if (!player) return INITIAL_AHEAD;

  const ahead = riders
    .filter((r) => r.id !== playerId && r.distanceM > player.distanceM)
    .sort((a, b) => a.distanceM - b.distanceM);

  const nearest = ahead[0];
  if (!nearest) return INITIAL_AHEAD;

  const incumbent = prev.riderId
    ? ahead.find((r) => r.id === prev.riderId)
    : undefined;

  let riderId: string;
  let challengerId: string | null = null;
  let challengerTicks = 0;

  if (!incumbent) {
    // No incumbent, or the player has ridden past them. Nothing to defend.
    riderId = nearest.id;
  } else if (nearest.id === incumbent.id) {
    riderId = incumbent.id;
  } else {
    const marginM = incumbent.distanceM - nearest.distanceM;
    const ticks = prev.challengerId === nearest.id ? prev.challengerTicks + 1 : 1;

    if (marginM > AHEAD_MIN_LEAD_M && ticks >= AHEAD_HOLD_TICKS) {
      riderId = nearest.id;
    } else {
      riderId = incumbent.id;
      challengerId = nearest.id;
      challengerTicks = ticks;
    }
  }

  const subject = ahead.find((r) => r.id === riderId)!;
  const rawGapM = subject.distanceM - player.distanceM;
  // Smoothing across a change of subject would average two different gaps.
  const gapM =
    prev.riderId === riderId ? smoothGapM(prev.gapM, rawGapM, dtSec) : rawGapM;

  return { riderId, challengerId, challengerTicks, gapM };
}

export interface LeaderState {
  /** Null when the player is the leader. */
  riderId: string | null;
  /** Smoothed, in metres. */
  gapM: number;
}

export const INITIAL_LEADER: LeaderState = { riderId: null, gapM: 0 };

/**
 * The gap to the race leader. No hysteresis: the leader is whoever is
 * furthest up the road, and a change of leader is the event the readout
 * exists to show. Only the distance is smoothed.
 */
export function updateLeader(
  prev: LeaderState,
  riders: RiderSnapshot[],
  playerId: string,
  dtSec: number,
): LeaderState {
  const player = riders.find((r) => r.id === playerId);
  if (!player) return INITIAL_LEADER;

  const leader = riders
    .filter((r) => r.id !== playerId)
    .reduce<RiderSnapshot | null>(
      (best, r) => (best && best.distanceM >= r.distanceM ? best : r),
      null,
    );

  if (!leader || leader.distanceM <= player.distanceM) return INITIAL_LEADER;

  const rawGapM = leader.distanceM - player.distanceM;
  const gapM =
    prev.riderId === leader.id ? smoothGapM(prev.gapM, rawGapM, dtSec) : rawGapM;

  return { riderId: leader.id, gapM };
}
