import type { RideInterval } from "@/utilities/types";

/**
 * The plan a ride falls back to until the Build screen hands one over.
 * Percent-of-FTP so the same shape scales to whoever is riding it.
 */
export const DEFAULT_WORKOUT: RideInterval[] = [
  {
    id: "warmup",
    duration: 180,
    powerValue: 55,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
  {
    id: "build",
    duration: 120,
    powerValue: 88,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
  {
    id: "work-1",
    duration: 240,
    powerValue: 112,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
  {
    id: "recover",
    duration: 90,
    powerValue: 60,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
  {
    id: "work-2",
    duration: 240,
    powerValue: 120,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
  {
    id: "cooldown",
    duration: 300,
    powerValue: 48,
    powerEndValue: null,
    powerType: "percent",
    targetRpm: null,
  },
];

/** Used when the rider has no FTP on their profile yet. */
export const DEFAULT_FTP = 250;
