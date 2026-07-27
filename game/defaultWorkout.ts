import type { RideInterval } from "@/game/types";

/**
 * The plan a ride falls back to until the Build screen hands one over.
 * Percent-of-FTP so the same shape scales to whoever is riding it.
 */
export const DEFAULT_WORKOUT: RideInterval[] = [
  { id: "warmup", duration: 180, powerValue: 55, powerType: "percent" },
  { id: "build", duration: 120, powerValue: 88, powerType: "percent" },
  { id: "work-1", duration: 240, powerValue: 112, powerType: "percent" },
  { id: "recover", duration: 90, powerValue: 60, powerType: "percent" },
  { id: "work-2", duration: 240, powerValue: 120, powerType: "percent" },
  { id: "cooldown", duration: 300, powerValue: 48, powerType: "percent" },
];

/** Used when the rider has no FTP on their profile yet. */
export const DEFAULT_FTP = 250;
