export const RACE_SUBSTEP_SEC = 0.1;
export const RACE_LAPS = 6;
export const RACE_FIELD_SIZE = 8;
export const RACE_ROLLING_START_MPS = 10;
export const RACE_GRID_SPACING_M = 2;
export const PLAYER_START_SLOT = 4;

export type RaceDifficulty = "Easy" | "Standard" | "Hard";

export function computeBotCount(
  fieldSize: number,
  playerSlot: number,
): number {
  return fieldSize - 1;
}

/**
 * Staggers riders single-file to negative distances, leader on the line.
 * The player at `playerSlot` sits `playerSlot × spacingM` behind the leader,
 * at a negative distance. The absolute finish means drafting is live from
 * the first tick.
 */
export function makeRiderGrid(
  fieldSize: number,
  spacingM: number,
  playerSlot: number,
): number[] {
  const grid: number[] = [0];
  for (let i = 1; i < fieldSize; i++) {
    grid.push(-i * spacingM);
  }
  return grid;
}
