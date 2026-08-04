import type { RaceRider, RaceState } from "@/utilities/types";

/**
 * Target bands as a percentage of the bot's *own* FTP. Traits never scale these
 * — `cornering` already shapes a corner exit through the speed ceiling, so a
 * tactical cross-term would double-count it. Difficulty never scales them
 * either; that would be rubber-banding through the back door.
 */
export const SIT_IN_PCT_FTP = 90;

/**
 * Constant pace, for now. Task 13 replaces this body with the state machine;
 * the seam — one target in watts per rider per tick — does not change.
 *
 * A pack riding a fixed band is enough to feel a draft and a corner, which is
 * the question the slice exists to answer. Tactics are not.
 */
export function botTargetWatts(rider: RaceRider, _state: RaceState): number {
  if (rider.isPlayer) return 0;
  return rider.ftp * (SIT_IN_PCT_FTP / 100);
}
