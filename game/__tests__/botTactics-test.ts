import { SIT_IN_PCT_FTP, botTargetWatts } from "@/game/botTactics";
import { makeRaceRider, makeRaceState } from "@/game/testing/helpers";

describe("botTargetWatts (constant pace)", () => {
  it("rides the sitting-in band off its own FTP", () => {
    const rider = makeRaceRider({ ftp: 300, isPlayer: false });
    const state = makeRaceState({ riders: [rider] });
    expect(botTargetWatts(rider, state)).toBeCloseTo(300 * (SIT_IN_PCT_FTP / 100), 10);
  });

  it("reads the bot's own FTP, never the player's", () => {
    const strong = makeRaceRider({ riderId: "b1", ftp: 400, isPlayer: false });
    const weak = makeRaceRider({ riderId: "b2", ftp: 200, isPlayer: false });
    const state = makeRaceState({ riders: [strong, weak] });
    expect(botTargetWatts(strong, state)).toBeGreaterThan(botTargetWatts(weak, state));
  });

  it("returns zero for the player — their watts come from the trainer", () => {
    const player = makeRaceRider({ isPlayer: true });
    expect(botTargetWatts(player, makeRaceState({ riders: [player] }))).toBe(0);
  });
});
