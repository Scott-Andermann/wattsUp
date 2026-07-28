import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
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
