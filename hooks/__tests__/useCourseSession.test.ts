import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);
const mockSaveCourseRecordDelta = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
  saveCourseRecordDelta: (...args: unknown[]) =>
    mockSaveCourseRecordDelta(...args),
}));

const mockCommitCourseRecords = jest.fn().mockResolvedValue({
  finishTimeIsPR: true,
  previousFinishTimeSec: null,
  segmentPRs: [],
});

jest.mock("@/services/courseRecords", () => ({
  commitCourseRecords: (...args: unknown[]) => mockCommitCourseRecords(...args),
}));

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));

// Weight is what the physics model needs; a distinct FTP guards the frozen
// seed the same way the free-ride test does.
jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 400, weight: 70 }),
}));

import { BIKE_MASS_KG } from "@/game/coursePhysics";
import { useCourseSession } from "@/hooks/useCourseSession";
import type { Course, SensorTick } from "@/utilities/types";

const course: Course = {
  id: "course:test",
  name: "Test Course",
  description: "",
  archetype: "flat",
  source: "catalog",
  segments: [
    { id: "s0", name: "First", distanceM: 300, gradePct: 0 },
    { id: "s1", name: "Second", distanceM: 300, gradePct: 6 },
  ],
};

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return React.createElement(QueryClientProvider, { client }, children);
}

/**
 * The seeds freeze at first render, so a cold query seeds the defaults — the
 * behaviour `useFreeRideSession-test` pins for ftp. By the time a rider starts
 * a course the profile is already in the react-query cache, so this wrapper is
 * the realistic precondition for asserting the seed came from the profile.
 */
function warmWrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["userProfile"], { ftp: 400, weight: 70 });
  return React.createElement(QueryClientProvider, { client }, children);
}

async function flushProfileQuery() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Advance the ride clock by `seconds` one tick at a time. */
async function advance(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
  mockCommitCourseRecords.mockClear();
  mockSaveRideSamples.mockClear();
  mockSaveCourseRecordDelta.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useCourseSession", () => {
  it("starts at the line with the whole course ahead", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(0), course, {}),
      { wrapper },
    );
    await flushProfileQuery();

    expect(result.current.distanceM).toBe(0);
    expect(result.current.remainingM).toBe(600);
    expect(result.current.totalDistanceM).toBe(600);
    expect(result.current.gradePct).toBe(0);
  });

  it("freezes rider mass from the profile", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(0), course, {}),
      { wrapper: warmWrapper },
    );
    await flushProfileQuery();

    expect(result.current.massKg).toBe(70 + BIKE_MASS_KG);
  });

  it("moves the rider down the course off the trainer feed", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(250), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(10);

    expect(result.current.distanceM).toBeGreaterThan(0);
    expect(result.current.elapsedSec).toBeGreaterThan(0);
  });

  it("writes the new grade to the trainer when a segment changes", async () => {
    const onSimGrade = jest.fn();
    const { result } = await renderHook(
      () => useCourseSession(tick(400), course, { onSimGrade }),
      { wrapper },
    );
    await flushProfileQuery();

    // Opening write puts the trainer on the first segment's grade.
    expect(onSimGrade).toHaveBeenCalledWith(0);

    await advance(120);

    expect(result.current.segmentIndex).toBe(1);
    expect(onSimGrade).toHaveBeenCalledWith(6);
  });

  it("does not rewrite an unchanged grade", async () => {
    const onSimGrade = jest.fn();
    await renderHook(() => useCourseSession(tick(200), course, { onSimGrade }), {
      wrapper,
    });
    await flushProfileQuery();
    await advance(5);

    expect(onSimGrade).toHaveBeenCalledTimes(1);
  });

  it("writes consecutive grade changes without a 1s floor", async () => {
    const tight: Course = {
      ...course,
      id: "course:tight",
      segments: [
        { id: "s0", name: "A", distanceM: 4, gradePct: 0 },
        { id: "s1", name: "B", distanceM: 0.5, gradePct: 6 },
        { id: "s2", name: "C", distanceM: 100, gradePct: 2 },
      ],
    };
    const writes: Array<{ gradePct: number; atMs: number }> = [];
    const onSimGrade = jest.fn((gradePct: number) => {
      writes.push({ gradePct, atMs: Date.now() });
    });
    const { result } = await renderHook(
      () => useCourseSession(tick(400), tight, { onSimGrade }),
      { wrapper },
    );
    await flushProfileQuery();

    await advance(1);
    expect(result.current.segmentIndex).toBe(1);

    // Keep the next ride-clock tick only 100 ms later in wall time.
    jest.setSystemTime(100);
    await advance(1);
    expect(result.current.segmentIndex).toBe(2);

    expect(writes.map(({ gradePct }) => gradePct)).toEqual([0, 6, 2]);
    expect(writes[2].atMs - writes[1].atMs).toBeLessThan(1000);
  });

  it("commits when the rider ends early", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(200), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(5);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome.mock.calls[0][0]).toMatchObject({
      endReason: "abandoned",
      freeRide: true,
    });
    expect(result.current.commitStatus).toBe("saved");
  });

  it("records samples at virtual speed, not trainer speed", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(250), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(5);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const recording = mockSaveRideSamples.mock.calls[0][1];
    expect(recording.samples.length).toBeGreaterThan(0);
    expect(recording.samples[0].speedKph).toBeGreaterThan(0);
    // The ride's distance is the virtual one, so it tracks the reducer.
    expect(recording.distanceM).toBeGreaterThan(0);
  });

  it("does not fail the ride when the record write fails", async () => {
    mockCommitCourseRecords.mockRejectedValueOnce(new Error("offline"));

    const { result } = await renderHook(
      () => useCourseSession(tick(200), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(3);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.commitStatus).toBe("saved");
    expect(result.current.recordDelta).toBeNull();
    expect(mockSaveCourseRecordDelta).not.toHaveBeenCalled();
  });

  it("writes the course record delta to the outcome after the record fold", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(200), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(3);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockCommitCourseRecords).toHaveBeenCalledTimes(1);
    expect(mockSaveCourseRecordDelta).toHaveBeenCalledTimes(1);
    // The delta lands on the same ride document the fold attributed the record
    // to, and only after the fold resolved.
    expect(mockSaveCourseRecordDelta.mock.calls[0][0]).toBe(
      mockCommitCourseRecords.mock.calls[0][0],
    );
    expect(mockSaveCourseRecordDelta.mock.calls[0][1]).toEqual({
      finishTimeIsPR: true,
      previousFinishTimeSec: null,
      segmentPRs: [],
    });
    expect(result.current.recordDelta).toEqual({
      finishTimeIsPR: true,
      previousFinishTimeSec: null,
      segmentPRs: [],
    });
  });
});

describe("key stretches", () => {
  /** 10 km: a flat approach, a 2 km climb, then a flat run-out. */
  const climbCourse: Course = {
    id: "course:climb",
    name: "Climb",
    description: "",
    archetype: "climb",
    source: "catalog",
    segments: [
      { id: "s0", name: "Approach", distanceM: 4000, gradePct: 0 },
      { id: "s1", name: "Climb", distanceM: 2000, gradePct: 8 },
      { id: "s2", name: "Run-out", distanceM: 4000, gradePct: 0 },
    ],
  };

  it("derives the course's stretches and looks ahead to the first", async () => {
    const { result } = await renderHook(
      () => useCourseSession(null, climbCourse),
      { wrapper },
    );

    // The climb ends at 6 km and the finale starts at 7.5 km, so the climb
    // survives whole.
    expect(result.current.stretches.map((s) => s.kind)).toEqual([
      "climb",
      "finale",
    ]);
    expect(result.current.lookahead).toEqual({
      stretch: result.current.stretches[0],
      distanceToM: 4000,
    });
  });
});
