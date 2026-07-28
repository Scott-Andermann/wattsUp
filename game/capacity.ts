/** One ride's contribution to the capacity model. */
export interface RideOutcome {
  rideId: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  endReason: "completed" | "abandoned";
  /**
   * Optional so documents written before free ride existed still count.
   * Free rides are excluded entirely: with no target there is no shortfall to
   * detect, so `cracked` is structurally false even for a ride the rider blew
   * up on — which would inflate the survived-burn lower bound.
   */
  freeRide?: boolean;
}

export interface CapacityEstimate {
  /** Highest burn survived without cracking. Null until any such ride exists. */
  lowerJ: number | null;
  /** Lowest burn at which the rider cracked. Null at cold start. */
  upperJ: number | null;
  inverted: boolean;
  sampleCount: number;
}

export interface CapacityBracket {
  lowerMatches: number | null;
  upperMatches: number | null;
  showBracket: boolean;
}

export const DEFAULT_WINDOW_DAYS = 90;

const MS_PER_DAY = 86_400_000;

/**
 * Floor, in joules, below which a recorded crack burn is treated as
 * meaningless for the capacity ceiling. `tempo` and `climb` archetypes target
 * below FTP, so `updateBudget` accrues zero burn there — a rider can crack on
 * a sweet-spot interval with `burnAtCrackJ` structurally stuck at 0. That is
 * an aerobic/fatigue failure, not a match-capacity failure, and says nothing
 * about how many matches the rider can spend. Letting it into the `Math.min`
 * would pin `upperJ` at 0 for the whole window, which silently hides the
 * capacity feature (an inverted bracket reads as indistinguishable from cold
 * start). 1 kJ is well under one match but decisively above zero, so it
 * filters out the structural-zero case without excluding any real crack.
 * Exported so it stays tunable.
 */
export const MIN_MEANINGFUL_CRACK_BURN_J = 1000;

/**
 * Bracket the rider's capacity between the most they have survived and the least
 * that has cracked them. A rolling window keeps one bad day from permanently
 * depressing the ceiling, and stops the bracket mixing rides measured against
 * materially different FTPs.
 */
export function estimateCapacity(
  outcomes: RideOutcome[],
  nowMs: number,
  windowDays: number = DEFAULT_WINDOW_DAYS
): CapacityEstimate {
  const cutoff = nowMs - windowDays * MS_PER_DAY;
  const inWindow = outcomes.filter((o) => !o.freeRide && o.endedAtMs >= cutoff);

  // Non-cracked rides include abandoned ones on purpose: burning 300 matches and
  // leaving early still proves the rider survived 300 matches.
  const survived = inWindow.filter((o) => !o.cracked).map((o) => o.totalBurnJ);

  const crackBurns = inWindow
    .filter(
      (o) =>
        o.cracked &&
        o.burnAtCrackJ !== null &&
        o.burnAtCrackJ >= MIN_MEANINGFUL_CRACK_BURN_J
    )
    .map((o) => o.burnAtCrackJ as number);

  const lowerJ = survived.length > 0 ? Math.max(...survived) : null;
  const upperJ = crackBurns.length > 0 ? Math.min(...crackBurns) : null;

  return {
    lowerJ,
    upperJ,
    inverted: lowerJ !== null && upperJ !== null && lowerJ > upperJ,
    sampleCount: inWindow.length,
  };
}

/**
 * Present the estimate in matches. The bracket is only shown once it is both
 * complete and coherent; otherwise the caller falls back to the lower bound
 * alone ("most you've handled: 42 matches") rather than inventing a ceiling.
 */
export function selectCapacityBracket(
  estimate: CapacityEstimate,
  joulesPerMatch: number
): CapacityBracket {
  const toMatches = (value: number | null) =>
    value === null ? null : Math.floor(value / joulesPerMatch);

  return {
    lowerMatches: toMatches(estimate.lowerJ),
    upperMatches: toMatches(estimate.upperJ),
    showBracket:
      estimate.lowerJ !== null && estimate.upperJ !== null && !estimate.inverted,
  };
}
