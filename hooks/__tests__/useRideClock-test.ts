import { act, renderHook } from "@testing-library/react-native";

import { useRideClock } from "@/hooks/useRideClock";
import type { SensorTick } from "@/services/sensors/types";

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useRideClock", () => {
  it("fires once per second with the last sample's watts", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), true, onTick));

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });

    expect(onTick).toHaveBeenCalledTimes(3);
    expect(onTick).toHaveBeenLastCalledWith(220, 1);
  });

  it("credits zero watts once the sample has gone stale", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), true, onTick));

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });

    expect(onTick).toHaveBeenLastCalledWith(0, 1);
  });

  it("does not tick when inactive", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), false, onTick));

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(onTick).not.toHaveBeenCalled();
  });

  it("keeps ticking when the callback identity changes every render", async () => {
    const calls: number[] = [];
    const { rerender } = await renderHook(
      ({ n }: { n: number }) =>
        useRideClock(tick(200), true, () => calls.push(n)),
      { initialProps: { n: 1 } }
    );

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    await rerender({ n: 2 });
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    // Verifies the interval holds a fresh callback without being rebuilt:
    // rerender lands mid-period and the interval continues from where it was,
    // using the new callback on the next tick.
    expect(calls).toEqual([1, 2]);
  });
});
