import type { RideAction } from "@/game/rideReducer";
import { mulberry32 } from "@/game/storySignature";
import type { Landmark, Stage } from "@/utilities/types";

export interface SimulationOptions {
  /** Peak random deviation from target, in watts. */
  noiseWatts: number;
  /** 1 means the rider holds target exactly; below 1 they fall short. */
  compliance: number;
}

export interface SimulatedSample {
  watts: number;
  hr: number;
}

export const DEFAULT_SIMULATION_OPTIONS: SimulationOptions = {
  noiseWatts: 12,
  compliance: 1,
};

/** Which landmark is in progress at a given elapsed second. */
export function landmarkAtElapsed(stage: Stage, elapsedSec: number): Landmark | null {
  let boundary = 0;
  for (const landmark of stage.landmarks) {
    boundary += landmark.durationSec;
    if (elapsedSec < boundary) return landmark;
  }
  return null;
}

/** Pure sample generator: target power plus noise, scaled by compliance. */
export function nextSample(
  stage: Stage,
  elapsedSec: number,
  rng: () => number,
  options: SimulationOptions
): SimulatedSample | null {
  const landmark = landmarkAtElapsed(stage, elapsedSec);
  if (!landmark) return null;

  const target = landmark.targetWatts * options.compliance;
  const noise = (rng() * 2 - 1) * options.noiseWatts;
  const watts = Math.max(0, Math.round(target + noise));

  // Crude but adequate for driving the UI: HR trails power into a plausible band.
  const hr = Math.round(90 + Math.min(90, watts * 0.22));

  return { watts, hr };
}

/**
 * Drive `onTick` at 1 Hz from a simulated rider. Returns a stop function.
 * Real BLE will later implement this same `(onTick) => stop` seam.
 */
export function simulateRide(
  stage: Stage,
  onTick: (action: Extract<RideAction, { type: "tick" }>) => void,
  options: Partial<SimulationOptions> & { seed?: number; isPaused?: () => boolean } = {}
): () => void {
  const resolved: SimulationOptions = { ...DEFAULT_SIMULATION_OPTIONS, ...options };
  const rng = mulberry32(options.seed ?? 1);
  const { isPaused } = options;

  let elapsedSec = 0;
  const timer = setInterval(() => {
    const sample = nextSample(stage, elapsedSec, rng, resolved);
    if (!sample) {
      clearInterval(timer);
      return;
    }
    onTick({ type: "tick", watts: sample.watts, hr: sample.hr, dt: 1 });
    // The reducer still needs this tick to accumulate pausedSec, but while
    // paused the feed must not run ahead: freeze elapsedSec so the stage
    // position stays in lockstep with the (also paused) reducer.
    if (!isPaused?.()) {
      elapsedSec += 1;
    }
  }, 1000);

  return () => clearInterval(timer);
}
