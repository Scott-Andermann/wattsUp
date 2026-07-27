import {
  classifyZone,
  emptyZoneSeconds,
  FILTERABLE_ZONES,
  PRIMARY_TYPE_MIN_SEC,
} from "@/workouts/zones";

describe("classifyZone", () => {
  it.each([
    [0, "recovery"],
    [55, "recovery"],
    [55.5, "endurance"],
    [75, "endurance"],
    [76, "tempo"],
    [87, "tempo"],
    [88, "sweetSpot"],
    [94, "sweetSpot"],
    [95, "threshold"],
    [105, "threshold"],
    [106, "vo2max"],
    [120, "vo2max"],
    [121, "anaerobic"],
    [300, "anaerobic"],
  ])("classifies %i%% FTP as %s", (pct, zone) => {
    expect(classifyZone(pct)).toBe(zone);
  });
});

describe("zone tables", () => {
  it("excludes recovery from the filterable types", () => {
    expect(FILTERABLE_ZONES).toEqual([
      "endurance",
      "tempo",
      "sweetSpot",
      "threshold",
      "vo2max",
      "anaerobic",
    ]);
  });

  it("lowers the primary-type bar as intensity rises", () => {
    const mins = FILTERABLE_ZONES.map((z) => PRIMARY_TYPE_MIN_SEC[z]);
    const descending = [...mins].sort((a, b) => b - a);
    expect(mins).toEqual(descending);
  });

  it("never lets recovery qualify as a primary type", () => {
    expect(PRIMARY_TYPE_MIN_SEC.recovery).toBe(Infinity);
  });

  it("starts every zone accumulator at zero", () => {
    expect(emptyZoneSeconds().threshold).toBe(0);
    expect(Object.keys(emptyZoneSeconds())).toHaveLength(7);
  });
});
