import { useEffect, useRef } from "react";

import { resolveTickSample } from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";

export interface FreshTick {
  watts: number;
  cadence: number | undefined;
  speedKph: number | undefined;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

/**
 * The last trainer reading, but only while it is recent. Trainers go quiet when
 * the rider stops pedalling, so a held-over number would read as still riding.
 *
 * Shares `resolveTickSample` with the ride clock so the HUD and the recording
 * can never disagree about whether the rider is still going.
 */
export function useFreshTick(lastTick: SensorTick | null): FreshTick {
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);

  const resolved = resolveTickSample(
    lastTick
      ? {
          watts: lastTick.watts,
          cadence: lastTick.cadence,
          speedKph: lastTick.speedKph,
          hr: lastTick.hr,
          atMs: lastSampleAt.current,
        }
      : null,
    Date.now(),
  );

  return {
    watts: resolved.watts,
    cadence: resolved.cadence ?? undefined,
    speedKph: resolved.speedKph ?? undefined,
    fresh: resolved.fresh,
  };
}
