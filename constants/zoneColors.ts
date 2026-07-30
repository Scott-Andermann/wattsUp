import type { Zone } from "@/utilities/types";

/**
 * Zone fill colours for the profile chart, cool to hot as intensity rises.
 * UI concern, kept out of `/workouts` so that module stays free of presentation.
 */
export const ZONE_COLORS: Record<Zone, string> = {
  recovery: "#3A3F4B",
  endurance: "#2E7DD1",
  tempo: "#28A67A",
  sweetSpot: "#B7C43A",
  threshold: "#E8A33D",
  vo2max: "#E2683C",
  anaerobic: "#D63B4A",
};
