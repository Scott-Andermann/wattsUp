import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
}));

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));

// Deliberately distinct from DEFAULT_FTP (250, game/defaultWorkout.ts): if the
// frozen-config guard ever regressed to seeding from this live query instead
// of the lazy initializer, a mock equal to DEFAULT_FTP would hide it because
// the frozen and late values would be numerically identical.
jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 400 }),
}));

import { DEFAULT_FTP } from "@/game/defaultWorkout";
import { useFreeRideSession } from "@/hooks/useFreeRideSession";
import type { SensorTick } from "@/services/sensors/types";

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return React.createElement(
    QueryClientProvider,
    { client },
    children,
  );
}

// Lets the mocked `getUserProfile` promise (and react-query's own internal
// scheduling on top of it) settle without advancing fake timers — the query
// resolves on the real microtask queue, which fake timers do not fake.
async function flushProfileQuery() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
  mockSaveRideSamples.mockClear();
  mockSaveRideSamples.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useFreeRideSession", () => {
  it("accumulates from the trainer feed", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    // Advanced in 1s steps (rather than one 10_000ms jump) so each act()
    // flush lets React re-render between ticks. The test recreates `tick(200)`
    // as a new object on every render of the wrapper callback, and
    // useRideClock's sample is keyed off that identity: a single unbroken
    // advance batches all ten dispatches into one commit, so the sample
    // never gets refreshed mid-ride and goes stale past SAMPLE_STALE_MS. A
    // real trainer feed updates lastTick every tick, so stepping here matches
    // that rather than exercising a batching artifact of the test harness.
    // Note: the identity dependence is load-bearing on its own, independent of
    // the stepping — `tick(200)` must be constructed inside this callback so
    // each render gets a new object; hoisting it to a stable `const` above
    // `renderHook` would silently drop the effect that refreshes the sample,
    // even with the stepping left intact.
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
    }

    expect(result.current.elapsedSec).toBe(10);
    expect(result.current.avgWatts).toBe(200);
    expect(result.current.maxWatts).toBe(200);
  });

  it("keeps the config frozen at DEFAULT_FTP after a late-resolving profile query settles", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const localWrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper: localWrapper,
    });

    // Nothing has resolved yet on the very first render, so the lazy
    // initializer can only have seeded from DEFAULT_FTP.
    expect(result.current.state.config.thresholdWatts).toBe(DEFAULT_FTP);

    // Drive the ride so the budget is already accumulating against that seed
    // before the profile query below settles.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
    }

    await flushProfileQuery();

    // Prove the query actually settled to a value distinct from DEFAULT_FTP —
    // otherwise the assertions below would pass even against an
    // implementation that rebuilds the config live on every render.
    expect(client.getQueryData(["userProfile"])).toEqual({ ftp: 400 });

    expect(result.current.state.config.thresholdWatts).toBe(DEFAULT_FTP);
    expect(result.current.ftp).toBe(DEFAULT_FTP);
  });

  it("holds the clock while paused", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.paused).toBe(true);
    expect(result.current.elapsedSec).toBe(5);
    expect(result.current.pausedSec).toBe(5);
  });

  it("commits once when the ride ends", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });

    expect(result.current.ended).toBe(true);
    expect(mockCommitRecords).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome.mock.calls[0][0].freeRide).toBe(true);
  });

  it("reports and commits the frozen seed ftp, not the live query value, once the profile settles mid-ride", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const localWrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper: localWrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(1_000);
    });

    // Let the late profile query (ftp: 400) settle mid-ride.
    await flushProfileQuery();
    expect(client.getQueryData(["userProfile"])).toEqual({ ftp: 400 });

    await act(async () => {
      result.current.end();
    });

    // Both the value handed to callers and the value persisted in the commit
    // must agree with the frozen seed (DEFAULT_FTP), not the 400 the query
    // resolved to — otherwise the rider sees one FTP while the record claims
    // another.
    expect(result.current.ftp).toBe(DEFAULT_FTP);
    expect(mockCommitOutcome.mock.calls[0][0].ftpAtRide).toBe(DEFAULT_FTP);
  });

  it("reports a commit failure and can retry it", async () => {
    mockCommitRecords.mockRejectedValueOnce(new Error("offline"));

    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      result.current.end();
    });

    expect(result.current.commitStatus).toBe("error");
    expect(result.current.commitError).toBe("offline");

    await act(async () => {
      result.current.retryCommit();
    });

    expect(result.current.commitStatus).toBe("saved");
  });
});

describe("useFreeRideSession recording", () => {
  it("records one sample per ridden second and none while paused", async () => {
    // The invariant the whole design rests on: if the recorder and the reducer
    // ever disagree about how long the ride was, every derived chart and every
    // exported file is wrong.
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await act(async () => {
      result.current.resume();
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [, recording] = mockSaveRideSamples.mock.calls[0];
    expect(recording.samples).toHaveLength(result.current.elapsedSec);
    expect(recording.samples).toHaveLength(15);
  });

  it("leaves a wall-clock gap across the pause", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await act(async () => {
      result.current.resume();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [, recording] = mockSaveRideSamples.mock.calls[0];
    const offsets = recording.samples.map((s: { tMs: number }) => s.tMs);
    expect(offsets[offsets.length - 1] - offsets[2]).toBeGreaterThanOrEqual(30_000);
  });

  it("saves samples under the same ride id as the outcome", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [rideId] = mockSaveRideSamples.mock.calls[0];
    expect(rideId).toBe(mockCommitOutcome.mock.calls[0][0].rideId);
  });

  it("passes the recorded distance to the outcome", async () => {
    const { result } = await renderHook(
      () => useFreeRideSession({ watts: 200, speedKph: 36 } as SensorTick),
      { wrapper },
    );
    await flushProfileQuery();

    // Stay inside SAMPLE_STALE_MS (4s). The hook is handed one tick object
    // whose identity never changes, so useRideClock stamps it once at mount and
    // the reading ages out after that — past four seconds the resolver nulls
    // speed and distance correctly stops accruing.
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    // 36 kph is 10 m/s, so three ridden seconds is 30 metres.
    expect(mockCommitOutcome.mock.calls[0][0].distanceM).toBeCloseTo(30, 6);
  });

  it("still reports the ride as saved when only the samples fail", async () => {
    // The outcome is the source of truth. Telling the rider their ride was lost
    // because a supplementary write failed would be a lie.
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSaveRideSamples.mockRejectedValue(new Error("offline"));
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    expect(result.current.commitStatus).toBe("saved");
    expect(result.current.sampleError).toBe("offline");
    // Silenced above so a genuine unexpected error still stands out in CI, but
    // the failure must not be swallowed without trace.
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("reports the ride saved while the samples write is still in flight", async () => {
    // Pins the ordering that setCommitStatus('saved') runs BEFORE the samples
    // write. Awaiting a settled write cannot pin it: the failure is swallowed
    // either way, so 'saved' shows up whether it was set before or after. Only
    // holding the write open distinguishes them — with the call moved after,
    // commitStatus is still 'saving' at this point.
    let releaseSamples: () => void = () => {};
    mockSaveRideSamples.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseSamples = () => resolve();
        }),
    );

    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    expect(mockSaveRideSamples).toHaveBeenCalled();
    expect(result.current.commitStatus).toBe("saved");

    await act(async () => {
      releaseSamples();
    });
  });

  it("delegates a zero-tick ride to the sample service rather than guarding", async () => {
    // The "nothing to write" rule belongs to saveRideSamples, which returns
    // before touching Firestore and is tested there. A caller-side guard would
    // duplicate it in two hooks and is what this asserts the absence of.
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    expect(mockSaveRideSamples).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ samples: [] }),
    );
  });
});
