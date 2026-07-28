import { renderHook } from "@testing-library/react-native";

import { useFreshTick } from "@/hooks/useFreshTick";
import type { SensorTick } from "@/services/sensors/types";

const sample = (watts: number): SensorTick =>
  ({ watts, cadence: 88, speedKph: 31.5 }) as SensorTick;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useFreshTick", () => {
  it("reports nothing before the trainer has sent anything", async () => {
    const { result } = await renderHook(() => useFreshTick(null));

    expect(result.current.fresh).toBe(false);
    expect(result.current.watts).toBe(0);
    expect(result.current.cadence).toBeUndefined();
    expect(result.current.speedKph).toBeUndefined();
  });

  it("passes a recent reading straight through", async () => {
    const { result } = await renderHook(() => useFreshTick(sample(240)));

    expect(result.current.fresh).toBe(true);
    expect(result.current.watts).toBe(240);
    expect(result.current.cadence).toBe(88);
    expect(result.current.speedKph).toBe(31.5);
  });

  it("drops to zero once the reading ages out", async () => {
    const tick = sample(240);
    const { result, rerender } = await renderHook(
      ({ t }: { t: SensorTick | null }) => useFreshTick(t),
      { initialProps: { t: tick } }
    );

    jest.setSystemTime(10_000);
    await rerender({ t: tick });

    expect(result.current.fresh).toBe(false);
    expect(result.current.watts).toBe(0);
    expect(result.current.cadence).toBeUndefined();
  });
});
