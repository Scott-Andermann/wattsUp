import {
  CATALOG_ID_PREFIX,
  loadAuthored,
  loadCatalog,
  normalizeAuthored,
} from "@/workouts/catalog";
import type { AuthoredSegment } from "@/workouts/catalog";
import { validateWorkout } from "@/workouts/validate";
import { deriveMetadata } from "@/workouts/derive";
import { FILTERABLE_ZONES } from "@/workouts/zones";

describe("normalizeAuthored", () => {
  const authored = {
    slug: "test-ride",
    name: "Test Ride",
    description: "A test.",
    segments: [
      { sec: 600, pct: 45, to: 65 },
      { reps: 2, children: [{ sec: 1200, pct: 90 }, { sec: 240, pct: 55 }] },
    ],
  };

  it("prefixes the workout id with the catalog namespace", () => {
    expect(normalizeAuthored(authored).id).toBe(`${CATALOG_ID_PREFIX}test-ride`);
  });

  it("marks the workout as catalog-sourced", () => {
    expect(normalizeAuthored(authored).source).toBe("catalog");
  });

  it("turns every target into a percent target", () => {
    const [first] = normalizeAuthored(authored).segments;
    if (first.kind !== "interval") throw new Error("expected an interval segment");
    expect(first.interval.powerType).toBe("percent");
    expect(first.interval.powerValue).toBe(45);
  });

  it("maps `to` onto powerEndValue", () => {
    const [first] = normalizeAuthored(authored).segments;
    if (first.kind !== "interval") throw new Error("expected an interval segment");
    expect(first.interval.powerEndValue).toBe(65);
  });

  it("leaves powerEndValue undefined for a constant interval", () => {
    const flat = normalizeAuthored({ ...authored, segments: [{ sec: 600, pct: 60 }] });
    const [only] = flat.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.powerEndValue).toBeUndefined();
  });

  it("builds a repeat block from reps and children", () => {
    const block = normalizeAuthored(authored).segments[1];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(2);
    expect(block.children).toHaveLength(2);
  });

  it("generates unique deterministic ids derived from the slug", () => {
    const first = normalizeAuthored(authored);
    const second = normalizeAuthored(authored);
    const ids = first.segments.flatMap((s) =>
      s.kind === "interval" ? [s.id, s.interval.id] : [s.id, ...s.children.map((c) => c.id)]
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("test-ride"))).toBe(true);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("loadCatalog", () => {
  it("returns every bundled workout", async () => {
    expect((await loadCatalog()).length).toBeGreaterThan(0);
  });

  it("passes validation for every workout", async () => {
    for (const workout of await loadCatalog()) {
      expect({ slug: workout.id, ...validateWorkout(workout) }).toEqual({
        slug: workout.id,
        ok: true,
        errors: [],
      });
    }
  });

  it("uses percent power everywhere", async () => {
    for (const workout of await loadCatalog()) {
      for (const segment of workout.segments) {
        const intervals =
          segment.kind === "interval" ? [segment.interval] : segment.children;
        for (const interval of intervals) {
          expect(interval.powerType).toBe("percent");
        }
      }
    }
  });

  it("gives every workout a unique id", async () => {
    const ids = (await loadCatalog()).map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every workout a name and a description", async () => {
    for (const workout of await loadCatalog()) {
      expect(workout.name.length).toBeGreaterThan(0);
      expect(workout.description.length).toBeGreaterThan(0);
    }
  });

  it("classifies every authored workout as the type its filename implies", async () => {
    const expected: Record<string, string> = {
      "catalog:long-meadow": "endurance",
      "catalog:backroads": "endurance",
      "catalog:rolling-country": "tempo",
      "catalog:steady-freight": "tempo",
      "catalog:antelope": "sweetSpot",
      "catalog:foothills": "sweetSpot",
      "catalog:iron-gate": "threshold",
      "catalog:long-bridge": "threshold",
      "catalog:sky-ladder": "vo2max",
      "catalog:thin-air": "vo2max",
      "catalog:match-book": "anaerobic",
      "catalog:firecracker": "anaerobic",
    };

    // The generated FTP ramp has no segments to classify by — this rule is
    // about the authored catalog's zone spread, not the ramp.
    for (const workout of (await loadCatalog()).filter((w) => w.mode === undefined)) {
      expect({ id: workout.id, type: deriveMetadata(workout, 250).primaryType }).toEqual({
        id: workout.id,
        type: expected[workout.id],
      });
    }
  });

  it("offers at least two workouts for every filter chip", async () => {
    // Scoped to authored workouts — the generated ramp has no segments, so
    // its empty zone spread falls back to the first filterable zone and
    // would silently satisfy that chip's "at least two" count on its own.
    const authored = (await loadCatalog()).filter((w) => w.mode === undefined);

    for (const zone of FILTERABLE_ZONES) {
      const matching = authored.filter((w) => deriveMetadata(w, 250).primaryType === zone);
      expect({ zone, count: matching.length >= 2 }).toEqual({ zone, count: true });
    }
  });

  it("spreads the catalog across short, medium and long rides", async () => {
    // Scoped to authored workouts — the generated ramp's totalDurationSec is
    // always 0 (no segments), which would make the "short ride" bound
    // trivially true regardless of the authored catalog's actual spread.
    const authored = (await loadCatalog()).filter((w) => w.mode === undefined);
    const durations = authored.map((w) => deriveMetadata(w, 250).totalDurationSec);
    expect(Math.min(...durations)).toBeLessThanOrEqual(1800);
    expect(Math.max(...durations)).toBeGreaterThanOrEqual(5400);
  });

  it("includes the FTP ramp test", async () => {
    const ramp = (await loadCatalog()).find((w) => w.mode === "ftpRamp");
    expect(ramp?.name).toBe("FTP Ramp Test");
    expect(ramp?.segments).toEqual([]);
  });

  it("leaves every authored workout ungenerated", async () => {
    const authored = (await loadCatalog()).filter((w) => w.mode === undefined);
    expect(authored).toHaveLength(12);
  });
});

describe("loadCatalog resilience", () => {
  const broken = {
    slug: "broken",
    name: "",
    description: "Invalid: no name, no segments.",
    segments: [],
  };

  it("skips an invalid workout instead of blanking the library", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const good = { ...broken, slug: "good", name: "Good", segments: [{ sec: 600, pct: 60 }] };

    const result = loadAuthored([broken, good]);

    expect(result.map((w) => w.name)).toEqual(["Good"]);
    warn.mockRestore();
  });

  it("warns naming the workout it dropped", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    loadAuthored([broken]);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("broken"));
    warn.mockRestore();
  });

  it("skips a segment with neither `sec` nor `children` instead of admitting it as NaN", async () => {
    // A typo'd key (or a `reps` block missing its `children` array) is neither an
    // AuthoredInterval nor an AuthoredRepeat. `isRepeat` sends it down the interval
    // branch, where `toInterval` copies in `undefined` duration/power. Validation's
    // finite-number check is what has to catch this and let the loader skip it.
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const noSecNoChildren = {
      slug: "malformed",
      name: "Malformed",
      description: "Neither sec nor children.",
      // Neither AuthoredInterval (`sec`) nor AuthoredRepeat (`children`) — the
      // shape `isRepeat` can't classify. Cast is the point: this is malformed
      // runtime input, not something the type system should accept.
      segments: [{ reps: 3 } as unknown as AuthoredSegment],
    };

    const result = loadAuthored([noSecNoChildren]);

    expect(result).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("malformed"));
    warn.mockRestore();
  });
});
