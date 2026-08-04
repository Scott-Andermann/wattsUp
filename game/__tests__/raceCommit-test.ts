import { RACE_FIELD_SIZE, RACE_SIGNATURE_PREFIX } from "@/game/raceFormat";
import { buildRaceCommit, raceSignature } from "@/game/raceCommit";
import { makeRaceRider, makeRaceState } from "@/game/testing/helpers";

const options = { rideId: "r1", endedAtMs: 600_000, ftpAtRide: 250, distanceM: 7203 };

const finished = () =>
  makeRaceState({
    status: "ended",
    endReason: "completed",
    elapsedSec: 600,
    draftGainKappa: 1.5,
    riders: [
      makeRaceRider({ riderId: "player", isPlayer: true, finishTimeSec: 600, distanceM: 7203 }),
      ...Array.from({ length: RACE_FIELD_SIZE - 1 }, (_, i) =>
        makeRaceRider({
          riderId: `bot-${i + 1}`,
          finishTimeSec: i < 3 ? 590 + i : null,
          distanceM: i < 3 ? 7203 : 7000 - i,
        })
      ),
    ],
  });

describe("buildRaceCommit", () => {
  it("signs the ride so it is identifiable as a race", () => {
    expect(raceSignature("block-crit")).toBe(`${RACE_SIGNATURE_PREFIX}block-crit`);
    expect(buildRaceCommit(finished(), options).workoutSignature).toBe(
      raceSignature("block-crit")
    );
  });

  it("stores every rider", () => {
    const commit = buildRaceCommit(finished(), options);
    expect(commit.raceResult?.riders).toHaveLength(RACE_FIELD_SIZE);
  });

  it("never stores RacingSkills", () => {
    const [rider] = buildRaceCommit(finished(), options).raceResult!.riders;
    expect(rider).not.toHaveProperty("skills");
    expect(rider.ftp).toBeGreaterThan(0);
  });

  it("records the draft gain", () => {
    expect(buildRaceCommit(finished(), options).raceResult?.draftGainKappa).toBe(1.5);
  });

  it("places riders still on the road with a null time", () => {
    const riders = buildRaceCommit(finished(), options).raceResult!.riders;
    expect(riders.some((r) => r.finishTimeSec === null)).toBe(true);
    expect(riders.map((r) => r.position)).toEqual(
      Array.from({ length: RACE_FIELD_SIZE }, (_, i) => i + 1)
    );
  });

  it("takes the conservative defaults courses take", () => {
    const commit = buildRaceCommit(finished(), options);
    expect(commit.freeRide).toBe(true);
    expect(commit.cracked).toBe(false);
    expect(commit.records).toEqual([]);
  });

  it("counts as a completed ride past the 300 s floor", () => {
    expect(buildRaceCommit(finished(), options).countsAsCompletedRide).toBe(true);
    const short = { ...finished(), elapsedSec: 120 };
    expect(buildRaceCommit(short, options).countsAsCompletedRide).toBe(false);
  });
});
