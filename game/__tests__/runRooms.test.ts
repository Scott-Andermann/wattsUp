import {
  accruePoints,
  crackFloorWatts,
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

  it("puts the crack floor at the band's low edge, all room long", () => {
    expect(crackFloorWatts("hold", 0, ctx)).toBe(220);
    expect(crackFloorWatts("hold", 239, ctx)).toBe(FTP * HOLD_BAND_PCT[0]);
  });
});
