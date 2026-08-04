import { toMatches } from "@/game/effortBudget";
import { gapBetween } from "@/game/lapPosition";
import { ATTACK_ROLL_MAX, ATTACK_ROLL_MIN } from "@/game/raceFormat";
import { reactionLatency } from "@/game/racingSkills";
import { mulberry32 } from "@/game/storySignature";
import type { BotMemory, BotTacticalState } from "@/game/types";
import type { LiveAttack, RaceRider, RaceState } from "@/utilities/types";

export const SIT_IN_PCT_FTP = 90;
export const COVER_PCT_FTP = 110;
export const ATTACK_PCT_FTP = 150;
export const CHASE_PCT_FTP = 132;
export const CRACKED_PCT_FTP = 65;

export const COVER_GAP_M = 6;
export const SETTLE_GAP_M = 3;

export const EXIT_KICK_PP = 30;
export const EXIT_KICK_SEC = 4;
export const EXIT_KICK_CAP_PCT = 150;
export const TOKEN_PULL_PCT = 105;
export const TOKEN_PULL_SEC = 10;
export const HANDOFF_PCT = 85;

export const ATTACK_DETECT_PCT_FTP = 140;
export const ATTACK_DETECT_SEC = 3;
export const ATTACK_DETECT_PROXIMITY_M = 10;

export const ATTACK_END_PCT_FTP = 120;
export const ATTACK_END_SEC = 2;
export const ATTACK_CAUGHT_GAP_M = 3;

const BAND: Record<BotTacticalState, number> = {
  "sitting in": SIT_IN_PCT_FTP,
  covering: COVER_PCT_FTP,
  attacking: ATTACK_PCT_FTP,
  chasing: CHASE_PCT_FTP,
  cracked: CRACKED_PCT_FTP,
};

export const INITIAL_BOT_MEMORY: BotMemory = {
  state: "sitting in",
  kickUntilSec: null,
  pullUntilSec: null,
  chaseCommitted: null,
  overThresholdSec: 0,
  underThresholdSec: 0,
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function botTargetWatts(
  rider: RaceRider,
  state: RaceState,
  memory: BotMemory = INITIAL_BOT_MEMORY,
): number {
  if (rider.isPlayer) return 0;

  let pct = BAND[memory.state];

  if (memory.state !== "cracked") {
    if (memory.pullUntilSec !== null && state.elapsedSec < memory.pullUntilSec) {
      pct = TOKEN_PULL_PCT;
    } else if (memory.pullUntilSec !== null) {
      pct = HANDOFF_PCT;
    }
    if (
      memory.kickUntilSec !== null &&
      state.elapsedSec < memory.kickUntilSec &&
      memory.state !== "attacking"
    ) {
      pct = Math.min(EXIT_KICK_CAP_PCT, pct + EXIT_KICK_PP);
    }
  }

  return rider.ftp * (pct / 100);
}

function gapAhead(state: RaceState, rider: RaceRider): number {
  let best = Number.POSITIVE_INFINITY;
  for (const other of state.riders) {
    if (other.riderId === rider.riderId) continue;
    if (other.distanceM <= rider.distanceM) continue;
    best = Math.min(best, gapBetween(other.distanceM, rider.distanceM));
  }
  return best;
}

function gapBehind(state: RaceState, rider: RaceRider): number {
  let best = Number.POSITIVE_INFINITY;
  for (const other of state.riders) {
    if (other.riderId === rider.riderId) continue;
    if (other.distanceM >= rider.distanceM) continue;
    best = Math.min(best, gapBetween(rider.distanceM, other.distanceM));
  }
  return best;
}

function nextState(
  rider: RaceRider,
  memory: BotMemory,
  state: RaceState,
): BotTacticalState {
  if (memory.state === "cracked") return "cracked";
  if (toMatches(rider.effort.burnedJ, rider.budget) >= rider.matchCeiling) {
    return "cracked";
  }

  if (memory.state === "attacking" || memory.state === "chasing") {
    return memory.state;
  }

  const gapM = gapAhead(state, rider);
  if (memory.state === "covering") {
    return gapM <= SETTLE_GAP_M ? "sitting in" : "covering";
  }
  return gapM > COVER_GAP_M ? "covering" : "sitting in";
}

export function chaseProbability(
  remainingMatches: number,
  matchCeiling: number,
  lapsDone: number,
  laps: number,
): number {
  const m = Math.max(0, Math.min(1, remainingMatches / matchCeiling));
  const p = lapsDone / laps;
  const base = 0.15 + (0.95 - 0.15) * m;
  return base + (1 - base) * p * p;
}

export function detectAttack(
  state: RaceState,
  memories: Record<string, BotMemory>,
): LiveAttack | null {
  for (const rider of state.riders) {
    const memory = memories[rider.riderId] ?? INITIAL_BOT_MEMORY;
    if (rider.cracked || memory.state === "cracked") continue;

    const pctFtp = rider.ftp > 0 ? (rider.watts / rider.ftp) * 100 : 0;
    const aheadGapM = gapAhead(state, rider);

    const overThreshold =
      pctFtp >= ATTACK_DETECT_PCT_FTP &&
      aheadGapM <= ATTACK_DETECT_PROXIMITY_M;

    const underThreshold = pctFtp < ATTACK_END_PCT_FTP;

    const overSec = overThreshold
      ? memory.overThresholdSec + 1
      : underThreshold
        ? 0
        : memory.overThresholdSec;

    if (overSec >= ATTACK_DETECT_SEC) {
      return {
        riderId: rider.riderId,
        latchedAtSec: state.elapsedSec,
        latencySec: reactionLatency(rider.skills),
      };
    }
  }
  return null;
}

function endLiveAttack(
  liveAttack: LiveAttack | null,
  state: RaceState,
  memories: Record<string, BotMemory>,
): LiveAttack | null {
  if (!liveAttack) return null;

  const attacker = state.riders.find((r) => r.riderId === liveAttack.riderId);
  if (!attacker || attacker.cracked) return null;

  const pctFtp = attacker.ftp > 0 ? (attacker.watts / attacker.ftp) * 100 : 0;
  const mem = memories[attacker.riderId] ?? INITIAL_BOT_MEMORY;

  const underSec = pctFtp < ATTACK_END_PCT_FTP
    ? mem.underThresholdSec + 1
    : 0;

  if (underSec >= ATTACK_END_SEC) return null;

  const behindGapM = gapBehind(state, attacker);
  if (behindGapM <= ATTACK_CAUGHT_GAP_M) return null;

  return liveAttack;
}

export function tacticalPhase(
  state: RaceState,
  memories: Record<string, BotMemory>,
): { memories: Record<string, BotMemory>; rngCursor: number; liveAttack: LiveAttack | null } {
  const rng = mulberry32(state.seed);
  for (let i = 0; i < state.rngCursor; i += 1) rng();
  let rngCursor = state.rngCursor;

  const nextMemories: Record<string, BotMemory> = {};

  for (const rider of state.riders) {
    if (rider.isPlayer) continue;
    const memory = memories[rider.riderId] ?? INITIAL_BOT_MEMORY;

    const tacticalState = nextState(rider, memory, state);

    const onFront = gapAhead(state, rider) === Number.POSITIVE_INFINITY;
    const canPull =
      tacticalState === "sitting in" &&
      onFront &&
      memory.pullUntilSec === null &&
      toMatches(rider.effort.burnedJ, rider.budget) < rider.matchCeiling - 1;

    let pullUntilSec = memory.pullUntilSec;
    if (canPull) {
      rngCursor += 1;
      if (rng() < 0.5) pullUntilSec = state.elapsedSec + TOKEN_PULL_SEC;
    }

    const pctFtp = rider.ftp > 0 ? (rider.watts / rider.ftp) * 100 : 0;
    const overThreshold =
      pctFtp >= ATTACK_DETECT_PCT_FTP &&
      gapAhead(state, rider) <= ATTACK_DETECT_PROXIMITY_M;
    const underThreshold = pctFtp < ATTACK_END_PCT_FTP;

    const overThresholdSec = overThreshold
      ? memory.overThresholdSec + 1
      : underThreshold
        ? 0
        : memory.overThresholdSec;
    const underThresholdSec = underThreshold
      ? memory.underThresholdSec + 1
      : memory.underThresholdSec;

    nextMemories[rider.riderId] = {
      ...memory,
      state: tacticalState,
      pullUntilSec,
      overThresholdSec,
      underThresholdSec,
    };
  }

  let liveAttack = endLiveAttack(
    state.liveAttack,
    { ...state, botMemories: nextMemories },
    nextMemories,
  );

  if (!liveAttack) {
    const detected = detectAttack(
      { ...state, botMemories: nextMemories },
      nextMemories,
    );
    if (detected) {
      liveAttack = detected;
    }
  }

  if (!liveAttack) {
    for (const rider of state.riders) {
      if (rider.isPlayer) continue;
      const mem = nextMemories[rider.riderId];
      if (!mem) continue;
      if (mem.state === "attacking" || mem.state === "cracked" || mem.state === "chasing")
        continue;
      if (rider.cracked) continue;
      if (toMatches(rider.effort.burnedJ, rider.budget) >= rider.matchCeiling - 1) continue;

      const position = [...state.riders]
        .sort((a, b) => b.distanceM - a.distanceM)
        .findIndex((r) => r.riderId === rider.riderId);
      if (position < 0 || position >= state.riders.length / 2) continue;

      if (mem.kickUntilSec !== null && state.elapsedSec < mem.kickUntilSec) continue;

      const p = Math.max(0, rider.distanceM) / (state.lapDistanceM * state.laps);
      const rollThreshold = lerp(ATTACK_ROLL_MIN, ATTACK_ROLL_MAX, p * p);
      const roll = rng();
      rngCursor += 1;

      if (roll < rollThreshold) {
        nextMemories[rider.riderId] = {
          ...mem,
          state: "attacking",
          kickUntilSec: null,
          pullUntilSec: null,
        };
        break;
      }
    }
  }

  if (liveAttack) {
    const attacked = state.riders.find((r) => r.riderId === liveAttack!.riderId);
    for (const rider of state.riders) {
      if (rider.isPlayer) continue;
      const mem = nextMemories[rider.riderId];
      if (!mem) continue;
      if (rider.riderId === liveAttack.riderId) continue;
      if (rider.cracked || mem.state === "cracked") continue;

      if (attacked && rider.distanceM > attacked.distanceM) continue;

      const elapsed = state.elapsedSec - liveAttack.latchedAtSec;
      if (elapsed < liveAttack.latencySec) continue;

      if (mem.chaseCommitted === false) continue;

      if (mem.chaseCommitted === null && mem.state !== "chasing") {
        const remaining = Math.max(
          0,
          rider.matchCeiling - toMatches(rider.effort.burnedJ, rider.budget),
        );
        const lapsDone = Math.max(0, rider.distanceM) / state.lapDistanceM;
        const p = chaseProbability(remaining, rider.matchCeiling, lapsDone, state.laps);
        const roll = rng();
        rngCursor += 1;

        if (roll < p) {
          nextMemories[rider.riderId] = {
            ...mem,
            state: "chasing",
            chaseCommitted: true,
          };
        } else {
          nextMemories[rider.riderId] = {
            ...mem,
            state: "chasing",
            chaseCommitted: false,
          };
        }
      } else if (mem.chaseCommitted === true || mem.state === "chasing") {
        nextMemories[rider.riderId] = {
          ...mem,
          state: "chasing",
          chaseCommitted: true,
        };
      }
    }
  }

  return { memories: nextMemories, rngCursor, liveAttack };
}
