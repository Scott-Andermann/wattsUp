import { useEffect, useRef } from "react";

import { SAMPLE_STALE_MS } from "@/game/rideClock";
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
 */
export function useFreshTick(lastTick: SensorTick | null): FreshTick {
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);

  const fresh =
    lastTick != null && Date.now() - lastSampleAt.current <= SAMPLE_STALE_MS;

  return {
    watts: fresh ? lastTick!.watts : 0,
    cadence: fresh ? lastTick!.cadence : undefined,
    speedKph: fresh ? lastTick!.speedKph : undefined,
    fresh,
  };
}
