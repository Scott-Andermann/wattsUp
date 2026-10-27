import {
  accruePoints,
  HOLD_BAND_PCT,
  HOLD_GRADE_PCT,
  HOLD_SEC,
  holdBandWatts,
  roomCommand,
  roomDurationSec,
} from "@/game/runRooms";
import { FTP } from "@/game/testing/helpers";

const ctx = { ftp: FTP };

describe("Hold room", () => {
  it("pins the tuning constants", () => {
    expect(HOLD_SEC).toBe(240);
    expect(HOLD_GRADE_PCT).toBe(2);
    expect(HOLD_BAND_PCT).toEqual([0.88, 0.94]);
  });

  it("lasts HOLD_SEC", () => {
    expect(roomDurationSec("hold")).toBe(HOLD_SEC);
  });

  it("holds the sim grade for the whole room", () => {
    expect(roomCommand("hold", 0, ctx)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
    expect(roomCommand("hold", 239, ctx)).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
  });

  it("puts the band edges at HOLD_BAND_PCT of FTP", () => {
    expect(holdBandWatts(ctx)).toEqual([220, 235]);
    expect(holdBandWatts(ctx)).toEqual([FTP * HOLD_BAND_PCT[0], FTP * HOLD_BAND_PCT[1]]);
  });

  it("earns one point per second inside the band and none outside it", () => {
    expect(accruePoints("hold", 230, 1, ctx)).toBe(1);
    expect(accruePoints("hold", 215, 1, ctx)).toBe(0);
    expect(accruePoints("hold", 236, 1, ctx)).toBe(0);
  });

  it("counts both band edges as inside", () => {
    expect(accruePoints("hold", 220, 1, ctx)).toBe(1);
    expect(accruePoints("hold", 235, 1, ctx)).toBe(1);
  });

  it("scales the earning with the sample length", () => {
    expect(accruePoints("hold", 230, 0.5, ctx)).toBe(0.5);
  });
});
