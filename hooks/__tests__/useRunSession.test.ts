jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: jest.fn().mockResolvedValue(undefined),
}));

import { act, renderHook } from "@testing-library/react-native";

import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { isOneShot } from "@/game/runCards";
import { DRAFT_SKIP_LEAD_SEC, roomKindAt, WARMUP_GRADE_PCT, WARMUP_SEC } from "@/game/runFormat";
import { useRunSession } from "@/hooks/useRunSession";
import type { SensorTick } from "@/utilities/types";

const tick = (watts: number) => ({ watts }) as SensorTick;
const OPTS = { ftp: 250, massKg: 78 };

/** One clock second per act, so every tick lands in its own render. */
async function advance(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(1_000_000);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useRunSession", () => {
  it("starts in the warmup holding the warmup grade", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    expect(result.current.state.phase).toEqual({ kind: "warmup", elapsedSec: 0 });
    expect(result.current.command).toEqual({ mode: "sim", gradePct: WARMUP_GRADE_PCT });
  });

  it("advances the run off the ride clock", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await advance(3);

    expect(result.current.state.elapsedSec).toBe(3);
  });

  it("freezes FTP, mass and seed at the first render", async () => {
    const { result, rerender } = await renderHook(
      (opts: { ftp: number; massKg: number }) => useRunSession(tick(150), opts),
      { initialProps: { ftp: 200, massKg: 70 } },
    );
    const seed = result.current.state.seed;

    jest.setSystemTime(9_000_000);
    await rerender({ ftp: 300, massKg: 90 });

    expect(result.current.state.ftp).toBe(200);
    expect(result.current.state.massKg).toBe(70);
    expect(result.current.state.seed).toBe(seed);
  });

  it("stops the clock while paused and counts the pause", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await advance(1);
    await act(async () => {
      result.current.pause();
    });
    await advance(2);

    expect(result.current.state.elapsedSec).toBe(1);
    expect(result.current.state.pausedSec).toBe(2);

    await act(async () => {
      result.current.resume();
    });
    await advance(1);

    expect(result.current.state.elapsedSec).toBe(2);
  });

  it("picks a card from the draft window's offer, then Ready cuts the window to its lead", async () => {
    // A clock whose seed opens on a Hold, which cracks out on the default latch.
    let now = 1_000_000;
    while (roomKindAt(now % 2 ** 31, 1) !== "hold") now++;
    jest.setSystemTime(now);
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));
    // The sample goes stale to 0 W, so room 1 cracks out into the first window.
    for (let s = 0; s < WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec; s += 30) {
      await act(async () => {
        jest.advanceTimersByTime(30_000);
      });
    }
    const { phase } = result.current.state;
    if (phase.kind !== "draft") throw new Error(`expected a draft window, got ${phase.kind}`);
    // A held card: a one-shot would go pending rather than into `cards`.
    const card = phase.offer.find((id) => !isOneShot(id))!;

    await act(async () => {
      result.current.pick(card);
    });

    expect(result.current.state.phase).toMatchObject({ kind: "draft", picked: card });
    expect(result.current.state.cards).toEqual([]);

    await act(async () => {
      result.current.ready();
    });

    expect(result.current.state.phase).toMatchObject({
      kind: "draft",
      remainingSec: DRAFT_SKIP_LEAD_SEC,
      locked: true,
    });
    expect(result.current.state.cards).toEqual([{ id: card, consumed: false }]);
  });

  it("ignores Done outside the cooldown", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await act(async () => {
      result.current.done();
    });

    expect(result.current.state.status).toBe("running");
  });

  it("ends the run into the cooldown on End", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await act(async () => {
      result.current.end();
    });

    expect(result.current.state.phase).toEqual({ kind: "cooldown" });
    expect(result.current.state.endCause).toBe("rider-ended");
  });

  it("records one sample per unpaused clock second", async () => {
    const { result } = await renderHook(() => useRunSession(tick(180), OPTS));

    await advance(2);
    await act(async () => {
      result.current.pause();
    });
    await advance(1);

    const { samples } = result.current.snapshotRecording();
    expect(samples.map((s) => s.watts)).toEqual([180, 180]);
  });

  it("devSkip moves warmup to room 1 and marks the run as a dev run", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));
    expect(result.current.isDevRun).toBe(false);

    await act(async () => {
      result.current.devSkip();
    });

    expect(result.current.state.phase).toMatchObject({ kind: "room", index: 1, elapsedSec: 0 });
    expect(result.current.isDevRun).toBe(true);
  });

  it("devCrack closes the room uncleared and marks the run as a dev run", async () => {
    // A clock whose seed opens on a Hold, a room with a crack floor.
    let now = 1_000_000;
    while (roomKindAt(now % 2 ** 31, 1) !== "hold") now++;
    jest.setSystemTime(now);
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));
    await act(async () => {
      result.current.devSkip();
    });

    await act(async () => {
      result.current.devCrack();
    });

    expect(result.current.state.rooms).toEqual([
      expect.objectContaining({ index: 1, cleared: false }),
    ]);
    expect(result.current.state.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
    expect(result.current.isDevRun).toBe(true);
  });

  it("at ×10 one clock tick advances the run by 10 s, recording one real-time sample", async () => {
    const { result } = await renderHook(() =>
      useRunSession(tick(150), { ...OPTS, dev: { timeWarp: 10 } }),
    );

    await advance(1);

    expect(result.current.state.elapsedSec).toBe(10);
    expect(result.current.snapshotRecording().samples).toHaveLength(1);
  });

  it("a start room is already reached at the first render, holding the starting cards", async () => {
    const { result } = await renderHook(() =>
      useRunSession(tick(150), {
        ...OPTS,
        dev: { seed: 42, timeWarp: 1, startRoom: 7, startingCards: ["metronome", "metronome"] },
      }),
    );

    expect(result.current.state.phase).toMatchObject({ kind: "room", index: 7, elapsedSec: 0 });
    expect(result.current.state.scoreAtFinish).not.toBeNull();
    expect(result.current.state.cards.slice(0, 2)).toEqual([
      { id: "metronome", consumed: false },
      { id: "metronome", consumed: false },
    ]);
  });

  it("a harness run is a dev run from the start", async () => {
    const { result } = await renderHook(() =>
      useRunSession(tick(150), { ...OPTS, dev: { timeWarp: 1 } }),
    );

    expect(result.current.isDevRun).toBe(true);
  });

  it("a fixed seed overrides the clock and replays the same offers", async () => {
    /** Rides a seed-42 harness run at ×30 into its first draft window. */
    async function firstOffer() {
      const { result, unmount } = await renderHook(() =>
        useRunSession(tick(150), { ...OPTS, dev: { seed: 42, timeWarp: 30 } }),
      );
      // The sample goes stale to 0 W, so room 1 cracks out into the window.
      await advance(Math.ceil((WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec) / 30));
      const { seed, phase } = result.current.state;
      await unmount();
      if (phase.kind !== "draft") throw new Error(`expected a draft window, got ${phase.kind}`);
      return { seed, offer: phase.offer };
    }

    const first = await firstOffer();
    jest.setSystemTime(9_000_000);
    const second = await firstOffer();

    expect(first.seed).toBe(42);
    expect(second).toEqual(first);
  });

  it("a dev press folds the state after actions dispatched since the last render", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await act(async () => {
      result.current.pause();
      // Same render: a paused run has no phase to fold out of.
      result.current.devSkip();
    });

    expect(result.current.state.paused).toBe(true);
    expect(result.current.state.phase).toEqual({ kind: "warmup", elapsedSec: 0 });
    expect(result.current.isDevRun).toBe(false);
  });

  it("a dev button that changes nothing does not mark a dev run", async () => {
    const { result } = await renderHook(() => useRunSession(tick(150), OPTS));

    await act(async () => {
      result.current.devCrack();
    });

    expect(result.current.state.phase).toEqual({ kind: "warmup", elapsedSec: 0 });
    expect(result.current.isDevRun).toBe(false);
  });
});
