import {
  ATTACK_ROLL_MAX,
  ATTACK_ROLL_MIN,
  DIFFICULTY_TABLE,
  PLAYER_GRID_SLOT,
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_SUBSTEP_SEC,
  ROLLING_START_SPEED_MPS,
  START_GRID_SPACING_M,
  generateField,
  gridStartDistanceM,
} from "@/game/raceFormat";

describe("format constants", () => {
  it("locks the format the setup screen renders", () => {
    expect(RACE_LAPS).toBe(6);
    expect(RACE_FIELD_SIZE).toBe(8);
    expect(RACE_SUBSTEP_SEC).toBe(0.1);
    expect(ROLLING_START_SPEED_MPS).toBeCloseTo(30 / 3.6, 10);
    expect(START_GRID_SPACING_M).toBe(2);
    expect(PLAYER_GRID_SLOT).toBe(4);
    expect(ATTACK_ROLL_MIN).toBe(0.008);
    expect(ATTACK_ROLL_MAX).toBe(0.055);
  });
});

describe("gridStartDistanceM", () => {
  it("puts slot 1 on the line and staggers the rest backwards", () => {
    expect(gridStartDistanceM(1)).toBe(0);
    expect(gridStartDistanceM(4)).toBe(-6);
    expect(gridStartDistanceM(RACE_FIELD_SIZE)).toBe(-14);
  });

  it("keeps the whole field inside one draft envelope", () => {
    // 14 m of string against a 10 m shelter boundary: every rider is on a wheel
    // at tick 0, so drafting is live rather than degenerate.
    expect(Math.abs(gridStartDistanceM(RACE_FIELD_SIZE))).toBe(
      (RACE_FIELD_SIZE - 1) * START_GRID_SPACING_M
    );
  });
});

describe("generateField", () => {
  it("fills every slot except the player's", () => {
    const field = generateField(250, "standard", 42);
    expect(field).toHaveLength(RACE_FIELD_SIZE - 1);
    expect(field.map((b) => b.gridSlot)).not.toContain(PLAYER_GRID_SLOT);
    expect(new Set(field.map((b) => b.gridSlot)).size).toBe(RACE_FIELD_SIZE - 1);
  });

  it("is deterministic for a seed", () => {
    expect(generateField(250, "hard", 7)).toEqual(generateField(250, "hard", 7));
  });

  it("scales bot FTP off the player's, so the field tracks fitness", () => {
    const a = generateField(200, "standard", 1);
    const b = generateField(400, "standard", 1);
    a.forEach((bot, i) => expect(b[i].ftp).toBeCloseTo(bot.ftp * 2, 6));
  });

  it("stratifies into one captain, four midfield and two weak", () => {
    const field = generateField(250, "standard", 3);
    const ftps = field.map((b) => b.ftp).sort((x, y) => y - x);
    const mean = 250 * DIFFICULTY_TABLE.standard.ftpMultiplier;
    expect(ftps[0]).toBeCloseTo(mean * 1.1, 6);
    expect(ftps[6]).toBeCloseTo(mean * 0.9, 6);
  });

  it("gives the captain the deepest match ceiling", () => {
    const field = generateField(250, "standard", 3);
    const ceilings = field.map((b) => b.matchCeiling).sort((x, y) => y - x);
    expect(ceilings[0]).toBe(DIFFICULTY_TABLE.standard.matchCeiling + 2);
    expect(ceilings[6]).toBe(DIFFICULTY_TABLE.standard.matchCeiling - 1);
  });

  it("moves means, never bands, across difficulty", () => {
    expect(DIFFICULTY_TABLE.easy.ftpMultiplier).toBe(0.975);
    expect(DIFFICULTY_TABLE.standard.ftpMultiplier).toBe(1.0);
    expect(DIFFICULTY_TABLE.hard.ftpMultiplier).toBe(1.02);
    expect(DIFFICULTY_TABLE.easy.skillMean).toBe(18);
    expect(DIFFICULTY_TABLE.hard.skillMean).toBe(45);
  });

  it("clamps drawn skills into 0..100", () => {
    const field = generateField(250, "easy", 99);
    for (const bot of field) {
      for (const level of Object.values(bot.skills)) {
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(100);
      }
    }
  });
});
