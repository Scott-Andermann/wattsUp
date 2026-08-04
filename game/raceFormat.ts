import { mulberry32 } from "@/game/storySignature";
import type { RaceDifficulty, RacingSkills } from "@/utilities/types";

export const RACE_LAPS = 6;

/**
 * Field size is primary; bot count is derived. "3rd of 8" is what the rider is
 * told and what the result reports, so the seven is the incidental number.
 */
export const RACE_FIELD_SIZE = 8;

/**
 * The reducer sub-steps at this resolution so corner entry, exit and draft gaps
 * resolve to a tenth of a second. The clock stays at 1 Hz: the trainer
 * broadcasts Indoor Bike Data at ~1 Hz, and a faster clock would interpolate
 * the same watts while pretending to a fidelity the sensor does not have.
 */
export const RACE_SUBSTEP_SEC = 0.1;

/**
 * 36 km/h, deliberately above T1's ceiling. The line sits at the top of the
 * -5% drop, 150 m from the tightest corner and the most braking room on the
 * lap — so the first ten seconds of every race teach braking with the widest
 * margin available. Low-stakes either way: any start speed is scrubbed to T1's
 * ceiling within 150 m.
 */
export const ROLLING_START_SPEED_MPS = 10;

export const START_GRID_SPACING_M = 2;

/** 1-based, mid-pack. */
export const PLAYER_GRID_SLOT = 4;

export const RACE_SIGNATURE_PREFIX = "race:";

/** Per eligible 1 Hz tick, late-biased. Same curve at every difficulty. */
export const ATTACK_ROLL_MIN = 0.008;
export const ATTACK_ROLL_MAX = 0.055;

export interface DifficultyProfile {
  ftpMultiplier: number;
  skillMean: number;
  skillSpread: number;
  matchCeiling: number;
}

/**
 * The dial moves means and ceilings. It never touches the %FTP bands, and
 * nothing here reads the player's state during a race — scaling is off player
 * FTP at generation time only.
 *
 * The 0..100 skill scale is asymmetric on purpose: 0-30 builds weak fields,
 * 30-100 is the progression runway. So easy pulls below BASELINE_SKILLS and
 * hard lands at 50 — halfway to specialist, without making the player's fixed
 * baseline uncompetitive on skill alone.
 */
export const DIFFICULTY_TABLE: Record<RaceDifficulty, DifficultyProfile> = {
  easy: { ftpMultiplier: 0.88, skillMean: 18, skillSpread: 8, matchCeiling: 4 },
  standard: { ftpMultiplier: 0.98, skillMean: 30, skillSpread: 10, matchCeiling: 6 },
  hard: { ftpMultiplier: 1.08, skillMean: 50, skillSpread: 12, matchCeiling: 8 },
};

interface LadderRung {
  role: "captain" | "midfield" | "weak";
  count: number;
  ftpDelta: number;
  ceilingDelta: number;
}

/** A uniform pack is a time trial. The captain is someone to mark. */
export const FIELD_LADDER: LadderRung[] = [
  { role: "captain", count: 1, ftpDelta: 0.1, ceilingDelta: 2 },
  { role: "midfield", count: 4, ftpDelta: 0, ceilingDelta: 0 },
  { role: "weak", count: 2, ftpDelta: -0.1, ceilingDelta: -1 },
];

export interface BotSpec {
  riderId: string;
  name: string;
  ftp: number;
  skills: RacingSkills;
  matchCeiling: number;
  gridSlot: number;
}

/**
 * Slot i starts at -(i-1) * spacing, every rider at the same speed, and the
 * finish is absolute — so the grid is a real 14 m handicap, exactly as a real
 * grid is. The string keeps every rider inside the draft envelope of the one
 * ahead, which is the substantive reason to stagger at all.
 */
export function gridStartDistanceM(slot: number): number {
  return (1 - slot) * START_GRID_SPACING_M;
}

const clampLevel = (v: number): number =>
  Math.max(0, Math.min(100, Math.round(v)));

export function generateField(
  playerFtp: number,
  difficulty: RaceDifficulty,
  seed: number
): BotSpec[] {
  const profile = DIFFICULTY_TABLE[difficulty];
  const rng = mulberry32(seed);
  const meanFtp = playerFtp * profile.ftpMultiplier;

  const slots = Array.from({ length: RACE_FIELD_SIZE }, (_, i) => i + 1).filter(
    (slot) => slot !== PLAYER_GRID_SLOT
  );

  const rungs = FIELD_LADDER.flatMap((rung) =>
    Array.from({ length: rung.count }, () => rung)
  );

  // Roles are assigned in seed order, so a replay of the same seed produces the
  // same captain in the same grid slot.
  return rungs.map((rung, i) => {
    const jitter = rung.role === "midfield" ? (rng() - 0.5) * 0.04 : 0;
    const drawLevel = () =>
      clampLevel(profile.skillMean + (rng() * 2 - 1) * profile.skillSpread);

    return {
      riderId: `bot-${i + 1}`,
      name: `Rider ${i + 1}`,
      ftp: meanFtp * (1 + rung.ftpDelta + jitter),
      skills: {
        braking: drawLevel(),
        cornering: drawLevel(),
        drafting: drawLevel(),
        attacking: drawLevel(),
      },
      matchCeiling: profile.matchCeiling + rung.ceilingDelta,
      gridSlot: slots[i],
    };
  });
}
