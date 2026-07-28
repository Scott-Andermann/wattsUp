import { renderHook } from "@testing-library/react-native";

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));

import type { RideRecording } from "@/game/rideRecorder";
import { saveSamplesQuietly, useRideRecorder } from "@/hooks/useRideRecorder";

const recording: RideRecording = {
  startedAtMs: 1_700_000_000_000,
  samples: [],
  distanceM: 0,
};

beforeEach(() => {
  mockSaveRideSamples.mockClear();
  mockSaveRideSamples.mockResolvedValue(undefined);
});

describe("useRideRecorder", () => {
  it("hands back the same recorder across renders", async () => {
    // A recorder rebuilt on render would silently drop every sample taken
    // before it, and the ride would commit only its final second.
    const { result, rerender } = await renderHook(() => useRideRecorder());
    const first = result.current;

    // Awaited, as useFreshTick-test does: an un-awaited rerender leaves an act()
    // scope open and every later renderHook in the file resolves to null.
    await rerender({});
    await rerender({});

    expect(result.current).toBe(first);
  });

  it("gives each mounted ride its own recorder", async () => {
    // Unmounted before the second render: two live renderHook trees overlap
    // act() scopes, which React reports as an error rather than a failure.
    const a = await renderHook(() => useRideRecorder());
    const first = a.result.current;
    await a.unmount();

    const b = await renderHook(() => useRideRecorder());
    expect(b.result.current).not.toBe(first);
  });

  it("starts empty", async () => {
    const { result } = await renderHook(() => useRideRecorder());
    expect(result.current.snapshot().samples).toEqual([]);
  });
});

describe("saveSamplesQuietly", () => {
  it("returns null when the write lands", async () => {
    expect(await saveSamplesQuietly("ride-1", recording)).toBeNull();
    expect(mockSaveRideSamples).toHaveBeenCalledWith("ride-1", recording);
  });

  it("swallows a failure and returns its message", async () => {
    // Swallowing is the point: the ride outcome is already saved by the time
    // this runs, so a throw here would flip a saved ride to an error.
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSaveRideSamples.mockRejectedValue(new Error("offline"));

    expect(await saveSamplesQuietly("ride-1", recording)).toBe("offline");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("falls back to a readable message when something non-Error is thrown", async () => {
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    mockSaveRideSamples.mockRejectedValue("permission-denied");

    expect(await saveSamplesQuietly("ride-1", recording)).toBe(
      "Could not save this ride data",
    );
    logged.mockRestore();
  });
});
