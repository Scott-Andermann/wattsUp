import type { IndoorBikeSample } from './ftmsParse';
import type { SensorTick } from '../sensors/types';
import { SensorRegistry } from '../sensors/SensorRegistry';

export type TickHandler = (tick: SensorTick) => void;
export type StopFeed = () => void;

/**
 * Subscribe to live trainer samples as ticks.
 * Same `(onTick) => stop` seam the gamification simulated feed will use.
 */
export function bleFeed(onTick: TickHandler): StopFeed {
  const trainer = SensorRegistry.getTrainer();
  let lastMs = Date.now();

  const onSample = (sample: IndoorBikeSample) => {
    const now = Date.now();
    const dt = Math.max(0.001, (now - lastMs) / 1000);
    lastMs = now;

    if (sample.watts === undefined) {
      return;
    }

    onTick({
      watts: sample.watts,
      cadence: sample.cadenceRpm,
      speedKph: sample.speedKph,
      dt,
    });
  };

  return trainer.onSample(onSample);
}
