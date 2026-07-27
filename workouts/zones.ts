export type Zone =
  | "recovery"
  | "endurance"
  | "tempo"
  | "sweetSpot"
  | "threshold"
  | "vo2max"
  | "anaerobic";

/** Inclusive upper bound of each zone, in % of FTP. Ordered ascending. */
export const ZONE_UPPER_PCT: readonly { zone: Zone; maxPct: number }[] = [
  { zone: "recovery", maxPct: 55 },
  { zone: "endurance", maxPct: 75 },
  { zone: "tempo", maxPct: 87 },
  { zone: "sweetSpot", maxPct: 94 },
  { zone: "threshold", maxPct: 105 },
  { zone: "vo2max", maxPct: 120 },
  { zone: "anaerobic", maxPct: Infinity },
];

/** The zones a workout can be classified as, and the Library's filter chips. */
export const FILTERABLE_ZONES: readonly Zone[] = [
  "endurance",
  "tempo",
  "sweetSpot",
  "threshold",
  "vo2max",
  "anaerobic",
];

/**
 * Seconds a zone must hold before it can be the workout's primary type.
 *
 * The bar descends as intensity rises, because hard efforts are inherently
 * short: a 30-minute anaerobic session may hold only three minutes above 120%
 * FTP, and a single flat threshold would misclassify it as endurance.
 * Recovery can never be a primary type.
 */
export const PRIMARY_TYPE_MIN_SEC: Record<Zone, number> = {
  recovery: Infinity,
  endurance: 900,
  tempo: 600,
  sweetSpot: 480,
  threshold: 360,
  vo2max: 240,
  anaerobic: 120,
};

export function classifyZone(pctFtp: number): Zone {
  for (const { zone, maxPct } of ZONE_UPPER_PCT) {
    if (pctFtp <= maxPct) return zone;
  }
  return "anaerobic";
}

export function emptyZoneSeconds(): Record<Zone, number> {
  return {
    recovery: 0,
    endurance: 0,
    tempo: 0,
    sweetSpot: 0,
    threshold: 0,
    vo2max: 0,
    anaerobic: 0,
  };
}
