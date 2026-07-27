import type { RideInterval } from "@/game/types";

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
