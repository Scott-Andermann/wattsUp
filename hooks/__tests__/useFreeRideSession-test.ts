import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250 }),
}));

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
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
    }

    expect(result.current.elapsedSec).toBe(10);
    expect(result.current.avgWatts).toBe(200);
    expect(result.current.maxWatts).toBe(200);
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
