import {
  ATTACK_PCT_FTP,
  CHASE_PCT_FTP,
  COVER_GAP_M,
  COVER_PCT_FTP,
  CRACKED_PCT_FTP,
  SETTLE_GAP_M,
  SIT_IN_PCT_FTP,
  TOKEN_PULL_PCT,
  botTargetWatts,
  tacticalPhase,
} from "@/game/botTactics";
import { makeBotMemory, makeRaceRider, makeRaceState } from "@/game/testing/helpers";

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

describe("tactical states", () => {
  it("covers a gap over 6 m and settles back at 3 m", () => {
    const bot = makeRaceRider({ riderId: "b", isPlayer: false, distanceM: 0 });
    const ahead = makeRaceRider({ riderId: "a", isPlayer: false, distanceM: COVER_GAP_M + 1 });
    const opened = tacticalPhase(makeRaceState({ riders: [ahead, bot] }), {
      b: makeBotMemory(),
    });
    expect(opened.memories.b.state).toBe("covering");

    const closed = tacticalPhase(
      makeRaceState({
        riders: [{ ...ahead, distanceM: SETTLE_GAP_M - 0.5 }, bot],
      }),
      opened.memories,
    );
    expect(closed.memories.b.state).toBe("sitting in");
  });

  it("emits the band for its state, off its own FTP", () => {
    const bot = makeRaceRider({ ftp: 300, isPlayer: false });
    const state = makeRaceState({ riders: [bot] });
    expect(
      botTargetWatts(bot, state, makeBotMemory({ state: "sitting in" })),
    ).toBeCloseTo(300 * (SIT_IN_PCT_FTP / 100), 10);
    expect(
      botTargetWatts(bot, state, makeBotMemory({ state: "covering" })),
    ).toBeCloseTo(300 * (COVER_PCT_FTP / 100), 10);
    expect(
      botTargetWatts(bot, state, makeBotMemory({ state: "attacking" })),
    ).toBeCloseTo(300 * (ATTACK_PCT_FTP / 100), 10);
    expect(
      botTargetWatts(bot, state, makeBotMemory({ state: "chasing" })),
    ).toBeCloseTo(300 * (CHASE_PCT_FTP / 100), 10);
    expect(
      botTargetWatts(bot, state, makeBotMemory({ state: "cracked" })),
    ).toBeCloseTo(300 * (CRACKED_PCT_FTP / 100), 10);
  });

  it("does not scale a band by any trait", () => {
    const weak = makeRaceRider({ riderId: "w", ftp: 300, isPlayer: false });
    const strong = makeRaceRider({
      riderId: "s",
      ftp: 300,
      isPlayer: false,
      skills: { braking: 100, cornering: 100, drafting: 100, attacking: 100 },
    });
    const state = makeRaceState({ riders: [weak, strong] });
    const memory = makeBotMemory({ state: "sitting in" });
    expect(botTargetWatts(weak, state, memory)).toBe(
      botTargetWatts(strong, state, memory),
    );
  });

  it("latches cracked for the whole race once the match ceiling is crossed", () => {
    const spent = makeRaceRider({
      riderId: "b",
      isPlayer: false,
      matchCeiling: 2,
      effort: { burnedJ: 1e9, peakBurnedJ: 1e9 },
    });
    const first = tacticalPhase(makeRaceState({ riders: [spent] }), {
      b: makeBotMemory(),
    });
    expect(first.memories.b.state).toBe("cracked");

    const recovered = { ...spent, effort: { burnedJ: 0, peakBurnedJ: 1e9 } };
    const later = tacticalPhase(
      makeRaceState({ riders: [recovered] }),
      first.memories,
    );
    expect(later.memories.b.state).toBe("cracked");
  });

  it("pulls on the front, then hands off", () => {
    const front = makeRaceRider({
      riderId: "f",
      isPlayer: false,
      distanceM: 100,
    });
    const behind = makeRaceRider({
      riderId: "x",
      isPlayer: false,
      distanceM: 90,
    });
    const state = makeRaceState({ riders: [front, behind] });
    const pulling = makeBotMemory({
      state: "sitting in",
      pullUntilSec: 5,
    });
    expect(
      botTargetWatts(front, { ...state, elapsedSec: 1 }, pulling),
    ).toBeCloseTo(front.ftp * (TOKEN_PULL_PCT / 100), 10);
  });
});

describe("determinism", () => {
  it("consumes the PRNG only on the tactical phase", () => {
    const state = makeRaceState({
      riders: [makeRaceRider({ riderId: "b", isPlayer: false })],
      rngCursor: 5,
    });
    const a = tacticalPhase(state, { b: makeBotMemory() });
    const b = tacticalPhase(state, { b: makeBotMemory() });
    expect(a).toEqual(b);
    expect(a.rngCursor).toBeGreaterThanOrEqual(state.rngCursor);
  });
});
