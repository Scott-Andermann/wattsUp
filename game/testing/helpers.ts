import {
  defaultRideConfig,
  initRideState,
  rideReducer,
  type RideState,
} from "@/game/rideReducer";
import { generateStage } from "@/game/storyGenerator";
import type { RideInterval, Stage } from "@/game/types";

/** The FTP every fixture is built against. */
export const FTP = 250;

export const interval = (
  duration: number,
  powerValue: number,
  powerType: "watts" | "percent" = "watts"
): RideInterval => ({
  id: `${duration}-${powerValue}-${powerType}`,
  duration,
  powerValue,
  powerType,
});

/** warmup 60s@150, 2 x (60s@350 / 60s@150), cooldown 60s@150 — one 2x60 effort set. */
export const INTERVALS_2X60: RideInterval[] = [
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
];
export const STAGE_2X60 = generateStage(INTERVALS_2X60, FTP);

/** warmup 60s@150, one 300s@350 climb, cooldown 60s@150 — one 1x300 effort set. */
export const INTERVALS_1X300: RideInterval[] = [
  interval(60, 150),
  interval(300, 350),
  interval(60, 150),
];
export const STAGE_1X300 = generateStage(INTERVALS_1X300, FTP);

export const startRide = (
  stage: Stage,
  loadedPRs: Record<string, number> = {}
): RideState => initRideState(stage, defaultRideConfig(FTP), loadedPRs);

/** Drive `seconds` of ride at a constant power, 1 Hz. */
export const ride = (state: RideState, watts: number, seconds: number): RideState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = rideReducer(next, { type: "tick", watts, hr: 150, dt: 1 });
  }
  return next;
};
