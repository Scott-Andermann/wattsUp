import { buildRaceCommit } from "@/game/raceCommit";
import { initRaceState } from "@/game/raceReducer";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";
import type { RaceRideState } from "@/utilities/types";

const NOW = 1_700_000_000_000;

/** A finished race: the player (index 4) is first, everyone on six laps. */
function finishedRace(): RaceRideState {
  const state = initRaceState(42, "Standard", 250, 83);
  state.status = "ended";
  state.endReason = "completed";
  state.elapsedSec = 1200;
  state.riderDistancesM = [200, 300, 400, 500, 1200, 600, 700, 800];
  state.riderLaps = [6, 6, 6, 6, 6, 6, 6, 6];
  return state;
}

describe("buildRaceCommit", () => {
  it("records the player's finish position", () => {
    const state = finishedRace();

    const { commit, result } = buildRaceCommit(state, NOW);

    expect(result.finishPosition).toBe(1);
    expect(result.fieldSize).toBe(RACE_FIELD_SIZE);
    expect(commit).toBeDefined();
  });

  it("orders finishers by finish time, then the field by distance", () => {
    const state = finishedRace();
    state.finishTimeSec = [1210, 1200, 1190, 1180, 1170, 1160, 1150, 1140];

    const { result } = buildRaceCommit(state, NOW);

    expect(result.riders.map((r) => r.finishPosition)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(result.riders.map((r) => r.finishTimeSec)).toEqual([
      1210, 1200, 1190, 1180, 1170, 1160, 1150, 1140,
    ]);
    expect(result.finishPosition).toBe(4);
  });

  it("ranks an unfinished field by cumulative distance", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    state.status = "ended";
    state.endReason = "abandoned";

    const { result } = buildRaceCommit(state, NOW);

    // Nobody crossed the line: order is by cumulative distance, so the rider
    // on the grid lead (index 0) is first and the player (index 4) is fifth.
    expect(result.finishPosition).toBe(5);
    expect(result.riders.map((r) => r.finishTimeSec)).toEqual(
      new Array(RACE_FIELD_SIZE).fill(null),
    );
  });

  it("stores ftp, not RacingSkills, per rider", () => {
    const state = finishedRace();

    const { result } = buildRaceCommit(state, NOW);

    expect(result.riders.map((r) => r.ftp)).toEqual(state.riderFtp);
    expect(result.riders[state.playerIndex].isPlayer).toBe(true);
    expect(result.riders[state.playerIndex].ftp).toBe(250);
    expect(result.riders[0]).not.toHaveProperty("skills");
  });

  it("serializes each bot's state for replay", () => {
    const state = finishedRace();

    const { result } = buildRaceCommit(state, NOW);

    expect(result.riders[state.playerIndex].botState).toBeNull();
    const bot = result.riders[0];
    expect(bot.botState).not.toBeNull();
    expect(JSON.parse(bot.botState!)).toMatchObject({
      config: { ftp: state.riderFtp[0] },
    });
  });

  it("produces a free-ride-style commit with the race signature", () => {
    const state = finishedRace();

    const { commit } = buildRaceCommit(state, NOW);

    expect(commit.rideId).toBe(`race-${state.seed}`);
    expect(commit.workoutSignature).toBe(`race:${state.seed}`);
    expect(commit.workoutName).toBe("Race");
    expect(commit.endedAtMs).toBe(NOW);
    expect(commit.ftpAtRide).toBe(250);
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.crackAtElapsedSec).toBeNull();
    expect(commit.records).toEqual([]);
    expect(commit.freeRide).toBe(true);
    expect(commit.countsAsCompletedRide).toBe(true);
    expect(commit.endReason).toBe("completed");
    expect(commit.elapsedSec).toBe(1200);
  });

  it("marks an abandoned race as not completed", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    state.status = "ended";
    state.endReason = "abandoned";

    const { commit } = buildRaceCommit(state, NOW);

    expect(commit.endReason).toBe("abandoned");
    expect(commit.countsAsCompletedRide).toBe(false);
  });
});
