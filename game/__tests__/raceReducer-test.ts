import { RACE_FIELD_SIZE, RACE_LAPS, ROLLING_START_SPEED_MPS, PLAYER_GRID_SLOT, gridStartDistanceM } from "@/game/raceFormat";
import { gapAheadM, initRaceState, playerRider, raceReducer, standings } from "@/game/raceReducer";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceState } from "@/utilities/types";

const track = deriveTrack(THE_BLOCK);

const init = (): RaceState =>
  initRaceState({
    track,
    playerFtp: 250,
    massKg: 93,
    difficulty: "standard",
    seed: 42,
    draftGainKappa: 1.5,
  });

const run = (state: RaceState, seconds: number, watts: number): RaceState =>
  Array.from({ length: seconds }).reduce<RaceState>(
    (s) => raceReducer(s, { type: "tick", watts, dtSec: 1 }),
    state
  );

describe("initRaceState", () => {
  it("puts a full field on a staggered rolling grid", () => {
    const state = init();
    expect(state.riders).toHaveLength(RACE_FIELD_SIZE);
    expect(state.riders.every((r) => r.speedMps === ROLLING_START_SPEED_MPS)).toBe(true);
    expect(playerRider(state).distanceM).toBe(gridStartDistanceM(PLAYER_GRID_SLOT));
  });

  it("gives the player baseline skills for the whole slice", () => {
    expect(playerRider(init()).skills).toEqual(BASELINE_SKILLS);
  });

  it("is deterministic for a seed", () => {
    expect(init()).toEqual(init());
  });
});

describe("tick", () => {
  it("advances every rider through the one physics kernel", () => {
    const after = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    for (const rider of after.riders) {
      expect(rider.distanceM).toBeGreaterThan(gridStartDistanceM(RACE_FIELD_SIZE));
    }
    expect(after.elapsedSec).toBe(1);
  });

  it("bills the player's measured watts against their budget", () => {
    const after = run(init(), 10, 400);
    expect(playerRider(after).effort.burnedJ).toBeGreaterThan(0);
  });

  it("arms and holds T1's gate on the opening descent", () => {
    // The arm point is 55 m; from the grid at 10 m/s on the −5% the player
    // reaches it around t=6 and is still shedding at t=9.
    const player = playerRider(run(init(), 9, 250));
    expect(player.gate).toEqual({
      cornerIndex: 1,
      held: true,
      exitDistanceM: track.corners[0].exitDistanceM,
    });
  });

  it("sheds speed under the wall until the gate is met", () => {
    let state = init();
    let slowest = Number.POSITIVE_INFINITY;
    let gateCleared = false;
    for (let i = 0; i < 250; i += 1) {
      state = raceReducer(state, { type: "tick", watts: 250, dtSec: 0.1 });
      slowest = Math.min(slowest, playerRider(state).speedMps);
      if (!(playerRider(state).gate?.held ?? true)) gateCleared = true;
    }
    expect(slowest).toBeLessThanOrEqual(track.corners[0].gateSpeedMps);
    expect(gateCleared).toBe(true);
  });

  it("subjects bots to the same wall through the same kernel", () => {
    const after = run(init(), 9, 250);
    expect(after.riders.every((r) => r.gate !== null)).toBe(true);
    expect(after.riders.some((r) => !r.isPlayer && r.gate?.held === true)).toBe(true);
  });

  it("carries the wall past the corner when the rider refuses to shed speed", () => {
    // 1200 W cannot be shed inside T1's 95 m lead, so the gate is still held
    // after the exit. Under the old ceiling this was impossible by
    // construction — the model braked whether the rider did or not.
    let state = init();
    let heldPastExit = false;
    for (let i = 0; i < 30; i += 1) {
      state = raceReducer(state, { type: "tick", watts: 1200, dtSec: 1 });
      const player = playerRider(state);
      if (player.gate?.held && player.distanceM > player.gate.exitDistanceM) {
        heldPastExit = true;
      }
    }
    expect(heldPastExit).toBe(true);
  });

  it("sub-steps cannot affect the roll stream — identical ticks produce identical streams", () => {
    const a = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    const b = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    expect(a.rngCursor).toBe(b.rngCursor);
    expect(a).toEqual(b);
  });

  it("shelters a rider on a wheel — the draft is live from tick 0", () => {
    const state = init();
    const player = playerRider(state);
    const ahead = state.riders.find((r) => r.distanceM > player.distanceM);
    expect(ahead).toBeDefined();
    expect(gapAheadM(state, player.riderId)).toBeLessThan(10);
  });

  it("does nothing while paused", () => {
    const paused = raceReducer(init(), { type: "pause" });
    const after = raceReducer(paused, { type: "tick", watts: 250, dtSec: 1 });
    expect(after.riders).toEqual(paused.riders);
    expect(after.pausedSec).toBe(1);
  });
});

describe("finishing", () => {
  it("ends when the player crosses, and places riders still on the road", () => {
    let state = init();
    const playerIdx = state.riders.findIndex((r) => r.isPlayer);
    state = {
      ...state,
      riders: state.riders.map((r, i) =>
        i === playerIdx ? { ...r, distanceM: track.lapDistanceM * RACE_LAPS - 1 } : r
      ),
    };
    const after = run(state, 3, 300);
    expect(after.status).toBe("ended");
    expect(after.endReason).toBe("completed");
    expect(playerRider(after).finishTimeSec).not.toBeNull();
    const placed = standings(after);
    expect(placed).toHaveLength(RACE_FIELD_SIZE);
    expect(placed.some((r) => r.finishTimeSec === null)).toBe(true);
  });

  it("records a lap time each time a rider crosses the line", () => {
    let state = init();
    state = {
      ...state,
      riders: state.riders.map((r) =>
        r.isPlayer ? { ...r, distanceM: track.lapDistanceM - 2 } : r
      ),
    };
    const after = run(state, 2, 300);
    expect(playerRider(after).lapTimesSec).toHaveLength(1);
  });
});
