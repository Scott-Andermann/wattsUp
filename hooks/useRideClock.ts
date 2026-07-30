import { useEffect, useRef } from "react";

import {
  resolveTickDt,
  resolveTickSample,
  type TimestampedSample,
} from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";
import type { ResolvedTick } from "@/utilities/types";

const TICK_INTERVAL_MS = 1000;

/**
 * Drives a ride from a fixed wall-clock interval rather than the trainer's own
 * cadence. FTMS notifications arrive when the trainer feels like it and stop
 * entirely when the rider does, so the last sample is held here and re-read on
 * a steady tick: a silent or dropped link still advances the ride at zero
 * watts instead of freezing it.
 */
export function useRideClock(
  lastTick: SensorTick | null,
  active: boolean,
  onTick: (tick: ResolvedTick, dt: number) => void,
): void {
  const sampleRef = useRef<TimestampedSample | null>(null);
  useEffect(() => {
    if (!lastTick) return;
    // Copied field by field rather than spread: SensorTick also carries `dt`,
    // which is the sensor's own reporting gap and has no meaning here.
    sampleRef.current = {
      watts: lastTick.watts,
      cadence: lastTick.cadence,
      speedKph: lastTick.speedKph,
      hr: lastTick.hr,
      atMs: Date.now(),
    };
  }, [lastTick]);

  // Held in a ref because callers pass an inline closure: depending on it
  // directly would tear down and rebuild the interval on every render, and the
  // rebuilt one resets its own dt baseline.
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  useEffect(() => {
    if (!active) return;

    let lastTickMs = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = resolveTickDt(lastTickMs, now);
      lastTickMs = now;
      if (dt <= 0) return;

      onTickRef.current(resolveTickSample(sampleRef.current, now), dt);
    }, TICK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [active]);
}
