import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  raceSampleAt,
  RACE_DURATION_SEC,
  type RiderSample,
} from "@/components/race/prototype/cannedRace";
import type { TrackGeometry } from "@/tracks/geometry";

const TICK_MS = 1000;
const LATE_TICK_EXTRA_MS = 600;
const JUMP_SEC = 30;

export interface CannedRace {
  tSec: number;
  samples: RiderSample[];
  /** When this tick was delivered. Feeds the late-tick catch-up. */
  tickAtMs: number;
  /** Changes when the dots must land rather than glide. */
  snapToken: number;
  running: boolean;
  toggleRunning: () => void;
  injectLateTick: () => void;
  injectDroppedTick: () => void;
  injectJump: () => void;
}

/**
 * Replays the canned race at 1 Hz and owns the fault injection.
 *
 * Faults live here rather than in the feed because they are about delivery,
 * not about the race: the same scripted race, arriving late or not at all, is
 * exactly the failure the dots have to survive.
 */
export function useCannedRace(geometry: TrackGeometry): CannedRace {
  const [tSec, setTSec] = useState(0);
  const [tickAtMs, setTickAtMs] = useState(() => Date.now());
  const [snapToken, setSnapToken] = useState(0);
  const [running, setRunning] = useState(true);

  const delayRef = useRef(0);
  const dropRef = useRef(false);

  useEffect(() => {
    if (!running) return;
    const extra = delayRef.current;
    delayRef.current = 0;

    const id = setTimeout(() => {
      if (dropRef.current) {
        dropRef.current = false;
        // The tick is skipped entirely: time moves, no sample is delivered,
        // and the next tick has two seconds of ground to make up.
        setTSec((t) => Math.min(t + 2, RACE_DURATION_SEC));
      } else {
        setTSec((t) => Math.min(t + 1, RACE_DURATION_SEC));
      }
      setTickAtMs(Date.now());
    }, TICK_MS + extra);

    return () => clearTimeout(id);
  }, [running, tSec]);

  // Reanimated does not run backgrounded. On return, land the dots.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setSnapToken((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const injectLateTick = useCallback(() => {
    delayRef.current = LATE_TICK_EXTRA_MS;
  }, []);

  const injectDroppedTick = useCallback(() => {
    dropRef.current = true;
  }, []);

  const injectJump = useCallback(() => {
    setTSec((t) => Math.min(t + JUMP_SEC, RACE_DURATION_SEC));
    setTickAtMs(Date.now());
    setSnapToken((n) => n + 1);
  }, []);

  return {
    tSec,
    samples: raceSampleAt(geometry, tSec),
    tickAtMs,
    snapToken,
    running,
    toggleRunning: () => setRunning((r) => !r),
    injectLateTick,
    injectDroppedTick,
    injectJump,
  };
}
