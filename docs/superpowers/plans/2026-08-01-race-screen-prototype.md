# Race Screen Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the track geometry in `tracks/` for real, and build a `__DEV__`-only race screen on a canned eight-rider feed good enough to judge the layout by riding it.

**Architecture:** `tracks/` is a pure domain-model directory — element types, the authored lap, and geometry functions with no React and no I/O, tested exactly as `profileBlocks` is. Everything above it (`components/race/prototype/`, `app/raceProto.tsx`) is throwaway presentation driven by a deterministic canned feed. Reanimated animates each rider's **cumulative** distance; the wrap into lap-local space happens inside projection, so no animated value ever runs backwards.

**Tech Stack:** TypeScript, React Native 0.83, expo-router, `react-native-svg` 15.15, `react-native-reanimated` 4.2, Jest + `@testing-library/react-native`.

Spec: `docs/superpowers/specs/2026-08-01-race-screen-prototype-design.md`.
Source for the port: `tracks/prototype/crit-lap.prototype.mjs` (issue #9's sheet).

## Global Constraints

- Branch is `prototype/crit-lap`. The spec is committed there at `6228f2e`.
- Test files are colocated as `__tests__/<name>.test.ts(x)`. Note the **dot**, not a hyphen — `game/__tests__/capacity.test.ts` is the pattern.
- Run tests with `npm test -- <path>` and types with `npm run typecheck`. **Never claim a change works without running both.**
- `@/` maps to the repo root.
- `tracks/` is pure: no React, no I/O, no nondeterminism. No `Date.now()`, no `Math.random()`.
- Types read only by `tracks/` and `hooks/` live in `tracks/types.ts`. That file holds types and no logic.
- All HUD colour comes from `constants/hud.ts` (`HUD`, `HUD_MONO`) and `constants/gradeColors.ts` (`gradeColor`). **Do not use `useThemeColor`** — the spec documents this departure from issue #15.
- Conventional commits, one logical change each.
- New glossary terms must be added to the root `CLAUDE.md` glossary **in the same commit** that introduces them, or `scripts/__tests__/glossary.test.ts` fails.
- No on-screen braking prompt anywhere in this work. Map decision 11 excludes one deliberately.
- The screen, the components and `app/raceProto.tsx` carry **no tests**. Exception, stated deliberately: the canned feed gets one test that its scripted set-pieces really occur, because a set-piece that silently isn't there wastes a whole device session.

## File Structure

| File | Responsibility |
| --- | --- |
| `tracks/types.ts` | `TrackElement`, `AuthoredTrack`. Types only. |
| `tracks/theBlock.ts` | The Block, 12 elements, ported verbatim from the sheet. |
| `tracks/geometry.ts` | `trackPolyline`, `validateTrack`, distance lookups, viewport fitting, the screen-point table. Pure. |
| `tracks/__tests__/geometry.test.ts` | Every geometry assertion. |
| `components/race/prototype/gap.ts` | Nearest-rider-ahead hysteresis and gap smoothing. Pure. |
| `components/race/prototype/__tests__/gap.test.ts` | Gap assertions. |
| `components/race/prototype/cannedRace.ts` | The scripted eight-rider feed. Pure. |
| `components/race/prototype/__tests__/cannedRace.test.ts` | Set-pieces really occur. |
| `components/race/prototype/useCannedRace.ts` | Replays the feed at 1 Hz; owns fault injection. |
| `components/race/prototype/RaceMap.tsx` | The static drawn track: runs, corner ticks, start/finish. |
| `components/race/prototype/RaceDots.tsx` | The eight dots and their Reanimated gliding. |
| `components/race/prototype/RaceHud.tsx` | Overlay: lap, position, gap, bottom bar. |
| `components/race/prototype/RaceDevControls.tsx` | Fault buttons and the exaggeration toggle. |
| `app/raceProto.tsx` | Wiring only. `__DEV__` gate, layout, composition. |
| `app/(tabs)/rideHub.tsx` | Modified: a `__DEV__`-only card. |
| `CLAUDE.md` | Modified: glossary entries for `track`, `element`, `corner`. |

---

### Task 1: Element types, The Block, and `trackPolyline`

**Files:**
- Create: `tracks/types.ts`
- Create: `tracks/theBlock.ts`
- Create: `tracks/geometry.ts`
- Create: `tracks/__tests__/geometry.test.ts`
- Modify: `CLAUDE.md` (glossary)

**Interfaces:**
- Consumes: nothing.
- Produces: `TrackElement`, `AuthoredTrack`, `TrackPoint`, `TrackRun`, `TrackBounds`, `TrackGeometry`, `ARC_STEP_DEG`, `elementLengthM(el)`, `trackPolyline(track)`, `THE_BLOCK`.

Note on names: the authored shape uses `slug` / `name` / `description`, matching the prototype sheet verbatim. The spec's sketch said `id`; `slug` wins because it is what the validated sheet used.

- [ ] **Step 1: Write the failing test**

`tracks/__tests__/geometry.test.ts`:

```ts
import { THE_BLOCK } from "@/tracks/theBlock";
import { elementLengthM, trackPolyline } from "@/tracks/geometry";

describe("elementLengthM", () => {
  it("is the authored length for a straight", () => {
    expect(elementLengthM({ kind: "straight", m: 150, pct: -5 })).toBe(150);
  });

  it("is the arc length for a corner", () => {
    // A 90° arc of radius 8 m is an eighth of a circle of radius 8.
    expect(elementLengthM({ kind: "corner", r: 8, turnDeg: 90, pct: 0 })).toBeCloseTo(
      (Math.PI * 8) / 2,
      6,
    );
  });

  it("ignores the sign of the turn", () => {
    const right = elementLengthM({ kind: "corner", r: 18, turnDeg: 90, pct: 0 });
    const left = elementLengthM({ kind: "corner", r: 18, turnDeg: -90, pct: 0 });
    expect(left).toBeCloseTo(right, 9);
  });
});

describe("trackPolyline", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("returns one run per authored element, in order", () => {
    expect(geometry.runs).toHaveLength(THE_BLOCK.elements.length);
    geometry.runs.forEach((run, i) => {
      expect(run.elementIndex).toBe(i);
      expect(run.kind).toBe(THE_BLOCK.elements[i].kind);
      expect(run.gradePct).toBe(THE_BLOCK.elements[i].pct);
    });
  });

  it("lays runs end to end with no gap", () => {
    let cursor = 0;
    for (const run of geometry.runs) {
      expect(run.startDistanceM).toBeCloseTo(cursor, 9);
      cursor += run.lengthM;
    }
    expect(geometry.lapDistanceM).toBeCloseTo(cursor, 9);
  });

  it("measures The Block at 1200.5 m", () => {
    expect(geometry.lapDistanceM).toBeCloseTo(1200.5, 1);
  });

  it("closes the lap at the start/finish line", () => {
    expect(geometry.closureErrorM).toBeLessThan(0.001);
  });

  it("turns through a full circle", () => {
    expect(geometry.turnSumDeg).toBeCloseTo(360, 6);
  });

  it("samples arcs every ARC_STEP_DEG", () => {
    // A 90° corner at 3° per step is 30 segments, so 31 points.
    const t1 = geometry.runs[1];
    expect(t1.kind).toBe("corner");
    expect(t1.points).toHaveLength(31);
  });

  it("draws a straight as two points", () => {
    expect(geometry.runs[0].points).toHaveLength(2);
  });

  it("starts each run where the previous one ended", () => {
    for (let i = 1; i < geometry.runs.length; i++) {
      const prevEnd = geometry.runs[i - 1].points.at(-1)!;
      const start = geometry.runs[i].points[0];
      expect(start.x).toBeCloseTo(prevEnd.x, 9);
      expect(start.y).toBeCloseTo(prevEnd.y, 9);
    }
  });

  it("bounds every point it drew", () => {
    const all = geometry.runs.flatMap((r) => r.points);
    expect(geometry.bounds.minX).toBeCloseTo(Math.min(...all.map((p) => p.x)), 9);
    expect(geometry.bounds.maxX).toBeCloseTo(Math.max(...all.map((p) => p.x)), 9);
    expect(geometry.bounds.minY).toBeCloseTo(Math.min(...all.map((p) => p.y)), 9);
    expect(geometry.bounds.maxY).toBeCloseTo(Math.max(...all.map((p) => p.y)), 9);
  });

  it("fits The Block in a near-square box of about 305 by 314 m", () => {
    const spanX = geometry.bounds.maxX - geometry.bounds.minX;
    const spanY = geometry.bounds.maxY - geometry.bounds.minY;
    expect(spanX).toBeGreaterThan(280);
    expect(spanX).toBeLessThan(330);
    expect(spanY).toBeGreaterThan(280);
    expect(spanY).toBeLessThan(340);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tracks/__tests__/geometry.test.ts`
Expected: FAIL — `Cannot find module '@/tracks/theBlock'`.

- [ ] **Step 3: Write `tracks/types.ts`**

```ts
/**
 * The authored unit of a track. A track is written as ordered elements; the
 * grade profile, the corner table and the 2-D map polyline are all derived
 * from them, never authored alongside them.
 *
 * Types only — the derivations live in `geometry.ts`.
 */

/**
 * `turnDeg` is signed: positive turns right, negative turns left. Grade is
 * constant across an element; a grade change is a new element.
 */
export type TrackElement =
  | { kind: "straight"; m: number; pct: number }
  | { kind: "corner"; r: number; turnDeg: number; pct: number };

/**
 * Distance runs from the start/finish line. The final element ends on the
 * line, so a lap wraps last → first without a seam.
 */
export interface AuthoredTrack {
  slug: string;
  name: string;
  description: string;
  elements: TrackElement[];
}
```

- [ ] **Step 4: Write `tracks/theBlock.ts`**

```ts
import type { AuthoredTrack } from "@/tracks/types";

/**
 * Four corners around a city block, none of them alike, and a wall on the far
 * side. 1200.5 m, closing at 0.000 m with a zero net rise — authored to close,
 * never auto-corrected.
 *
 * Validated on issue #9. The comments are load-bearing: the 30 m at element 10
 * is the only braking room T4 gets, and it is coupled to the lap closing.
 */
export const THE_BLOCK: AuthoredTrack = {
  slug: "block-crit",
  name: "The Block",
  description:
    "Four corners around a city block, none of them alike, and a wall on the far side.",
  elements: [
    { kind: "straight", m: 150, pct: -5 }, //  1  drop away from the line
    { kind: "corner", r: 8, turnDeg: 90, pct: 0 }, //  2  T1 — tightest, at the foot of the descent
    { kind: "straight", m: 286, pct: 0 }, //  3  back straight
    { kind: "corner", r: 18, turnDeg: 90, pct: 0 }, //  4  T2
    { kind: "straight", m: 180, pct: -2.5 }, //  5  false flat down
    { kind: "straight", m: 67, pct: 0 }, //  6  levels out before T3
    { kind: "corner", r: 40, turnDeg: 90, pct: 0 }, //  7  T3 — the sweeper
    { kind: "straight", m: 80, pct: 0 }, //  8  run to the wall
    { kind: "straight", m: 150, pct: 8 }, //  9  the wall
    { kind: "straight", m: 30, pct: 0 }, // 10  crest — the only braking room for T4
    { kind: "corner", r: 12, turnDeg: 90, pct: 0 }, // 11  T4 — the decisive one
    { kind: "straight", m: 135, pct: 0 }, // 12  sprint to the line
  ],
};
```

- [ ] **Step 5: Write `tracks/geometry.ts`**

```ts
import type { AuthoredTrack, TrackElement } from "@/tracks/types";

/** Arcs are sampled this finely, so the drawn line is smooth without the
 *  point list carrying any arc metadata. */
export const ARC_STEP_DEG = 3;

/** A point on the centreline, in metres. `y` grows north. */
export interface TrackPoint {
  x: number;
  y: number;
}

/** One authored element, drawn. One run per element, so the line can be
 *  stroked per grade. */
export interface TrackRun {
  elementIndex: number;
  kind: TrackElement["kind"];
  gradePct: number;
  startDistanceM: number;
  lengthM: number;
  points: TrackPoint[];
}

export interface TrackBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TrackGeometry {
  runs: TrackRun[];
  lapDistanceM: number;
  bounds: TrackBounds;
  /** Distance from the last point back to the start. Zero on a closed lap. */
  closureErrorM: number;
  turnSumDeg: number;
}

/** A straight is its authored length; a corner is its arc length. */
export function elementLengthM(el: TrackElement): number {
  return el.kind === "straight"
    ? el.m
    : (Math.abs(el.turnDeg) * Math.PI * el.r) / 180;
}

/**
 * Derive the 2-D centreline from the authored elements.
 *
 * Heading starts east and is measured counter-clockwise. A right turn of angle
 * φ swings the arc centre to the right of the heading and decreases the
 * heading by φ; a left turn mirrors it.
 */
export function trackPolyline(track: AuthoredTrack): TrackGeometry {
  let x = 0;
  let y = 0;
  let heading = 0;
  let turnSumDeg = 0;
  let startDistanceM = 0;

  const runs: TrackRun[] = [];

  track.elements.forEach((el, elementIndex) => {
    const points: TrackPoint[] = [{ x, y }];
    const lengthM = elementLengthM(el);

    if (el.kind === "straight") {
      x += el.m * Math.cos(heading);
      y += el.m * Math.sin(heading);
      points.push({ x, y });
    } else {
      const right = el.turnDeg >= 0 ? 1 : -1;
      const sweep = (Math.abs(el.turnDeg) * Math.PI) / 180;
      const cx = x + right * el.r * Math.sin(heading);
      const cy = y - right * el.r * Math.cos(heading);
      const steps = Math.max(2, Math.ceil(Math.abs(el.turnDeg) / ARC_STEP_DEG));
      const dx = x - cx;
      const dy = y - cy;

      for (let i = 1; i <= steps; i++) {
        const a = -right * sweep * (i / steps);
        points.push({
          x: cx + dx * Math.cos(a) - dy * Math.sin(a),
          y: cy + dx * Math.sin(a) + dy * Math.cos(a),
        });
      }

      const last = points[points.length - 1];
      x = last.x;
      y = last.y;
      heading -= right * sweep;
      turnSumDeg += el.turnDeg;
    }

    runs.push({
      elementIndex,
      kind: el.kind,
      gradePct: el.pct,
      startDistanceM,
      lengthM,
      points,
    });
    startDistanceM += lengthM;
  });

  const all = runs.flatMap((r) => r.points);

  return {
    runs,
    lapDistanceM: startDistanceM,
    bounds: {
      minX: Math.min(...all.map((p) => p.x)),
      minY: Math.min(...all.map((p) => p.y)),
      maxX: Math.max(...all.map((p) => p.x)),
      maxY: Math.max(...all.map((p) => p.y)),
    },
    closureErrorM: Math.hypot(x, y),
    turnSumDeg,
  };
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -- tracks/__tests__/geometry.test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 7: Add the glossary entries**

In `CLAUDE.md`, in the Glossary block, insert after the **course** entry:

```markdown
- **track** — a closed circuit ridden in laps, authored as ordered elements rather
  than as a polyline. `tracks/types.ts#AuthoredTrack`
- **element** — the authored unit of a track: a straight or a corner, each with a
  constant grade. `tracks/types.ts#TrackElement`
- **corner** — a turn of fixed radius and signed angle. Radius is the physical
  primitive, not a severity number. `tracks/geometry.ts#trackPolyline`
```

- [ ] **Step 8: Run the glossary test and the type check**

Run: `npm test -- scripts/__tests__/glossary.test.ts && npm run typecheck`
Expected: PASS, and no type errors. If a citation fails to resolve, fix the
`file#symbol` reference rather than removing the term.

- [ ] **Step 9: Commit**

```bash
git add tracks/types.ts tracks/theBlock.ts tracks/geometry.ts \
        tracks/__tests__/geometry.test.ts CLAUDE.md
git commit -m "feat: derive the track centreline from authored elements"
```

---

### Task 2: `validateTrack`

**Files:**
- Modify: `tracks/geometry.ts`
- Modify: `tracks/__tests__/geometry.test.ts`

**Interfaces:**
- Consumes: `AuthoredTrack`, `TrackGeometry`, `trackPolyline`, `THE_BLOCK`.
- Produces: `CLOSURE_TOLERANCE_M`, `TURN_SUM_TOLERANCE_DEG`, `ELEVATION_TOLERANCE_M`, `netRiseM(geometry)`, `validateTrack(track, geometry) → { ok, errors }`.

`validateTrack` derives net rise itself from `runs`; it takes no `netRiseM`
argument. Each run carries `lengthM` and `gradePct`, which is everything the
sum needs.

- [ ] **Step 1: Write the failing test**

Append to `tracks/__tests__/geometry.test.ts`:

```ts
import { netRiseM, trackPolyline, validateTrack } from "@/tracks/geometry";
import type { AuthoredTrack } from "@/tracks/types";

const authored = (elements: AuthoredTrack["elements"]): AuthoredTrack => ({
  slug: "test",
  name: "Test",
  description: "",
  elements,
});

describe("netRiseM", () => {
  it("is zero on The Block", () => {
    // −5% × 150 m, then −2.5% × 180 m, then +8% × 150 m.
    expect(netRiseM(trackPolyline(THE_BLOCK))).toBeCloseTo(0, 9);
  });

  it("sums grade against length", () => {
    const track = authored([{ kind: "straight", m: 200, pct: 5 }]);
    expect(netRiseM(trackPolyline(track))).toBeCloseTo(10, 9);
  });
});

describe("validateTrack", () => {
  it("passes The Block", () => {
    const geometry = trackPolyline(THE_BLOCK);
    expect(validateTrack(THE_BLOCK, geometry)).toEqual({ ok: true, errors: [] });
  });

  it("fails a lap that does not close, rather than closing it", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 40, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
    ]);
    const geometry = trackPolyline(track);
    const result = validateTrack(track, geometry);

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("does not close");
    // The geometry is left exactly as derived — nothing was nudged shut.
    expect(geometry.closureErrorM).toBeGreaterThan(1);
  });

  it("fails a lap that does not turn through a full circle", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("360");
  });

  it("fails a lap that does not close in elevation", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 4 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("elevation");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tracks/__tests__/geometry.test.ts`
Expected: FAIL — `validateTrack is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `tracks/geometry.ts`:

```ts
/** A lap that ends this far from the line is a broken lap, not a rounding error. */
export const CLOSURE_TOLERANCE_M = 1;
export const TURN_SUM_TOLERANCE_DEG = 0.5;
export const ELEVATION_TOLERANCE_M = 0.1;

/** Metres climbed minus metres descended over one lap. Zero on a closed lap. */
export function netRiseM(geometry: TrackGeometry): number {
  return geometry.runs.reduce(
    (rise, run) => rise + run.lengthM * (run.gradePct / 100),
    0,
  );
}

/**
 * A lap that does not close is an authoring error, reported rather than
 * corrected: the polyline is only drawing, but the 1-D distances are what the
 * physics rides, and silently nudging one to match the other would make them
 * disagree.
 */
export function validateTrack(
  track: AuthoredTrack,
  geometry: TrackGeometry,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  if (geometry.closureErrorM > CLOSURE_TOLERANCE_M) {
    errors.push(
      `${track.slug}: lap does not close — ends ${geometry.closureErrorM.toFixed(2)} m ` +
        `from the line (tolerance ${CLOSURE_TOLERANCE_M} m)`,
    );
  }

  if (Math.abs(Math.abs(geometry.turnSumDeg) - 360) > TURN_SUM_TOLERANCE_DEG) {
    errors.push(
      `${track.slug}: turn angles sum to ${geometry.turnSumDeg.toFixed(1)}°, not ±360°`,
    );
  }

  const rise = netRiseM(geometry);
  if (Math.abs(rise) > ELEVATION_TOLERANCE_M) {
    errors.push(
      `${track.slug}: lap does not close in elevation — ${rise.toFixed(2)} m net rise`,
    );
  }

  return { ok: errors.length === 0, errors };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tracks/__tests__/geometry.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add tracks/geometry.ts tracks/__tests__/geometry.test.ts
git commit -m "feat: validate that a track closes rather than closing it"
```

---

### Task 3: `pointAtDistance` and `gradeAtDistance`

**Files:**
- Modify: `tracks/geometry.ts`
- Modify: `tracks/__tests__/geometry.test.ts`

**Interfaces:**
- Consumes: `TrackGeometry`, `TrackPoint`, `trackPolyline`, `THE_BLOCK`.
- Produces: `wrapDistanceM(distanceM, lapDistanceM)`, `runAtDistance(g, distanceM) → TrackRun`, `pointAtDistance(g, distanceM) → TrackPoint`, `gradeAtDistance(g, distanceM) → number`.

Why no arc-length table is needed: a straight's run is two points, and a
corner's points are sampled at a constant angular step, so **within any run the
points are evenly spaced by arc length**. The fraction into the run therefore
indexes the point list directly.

- [ ] **Step 1: Write the failing test**

Append to `tracks/__tests__/geometry.test.ts`:

```ts
import {
  gradeAtDistance,
  pointAtDistance,
  wrapDistanceM,
} from "@/tracks/geometry";

describe("wrapDistanceM", () => {
  it("leaves a distance inside the lap alone", () => {
    expect(wrapDistanceM(400, 1200)).toBe(400);
  });

  it("wraps a distance past the line", () => {
    expect(wrapDistanceM(1300, 1200)).toBe(100);
  });

  it("wraps a negative distance forward", () => {
    expect(wrapDistanceM(-100, 1200)).toBe(1100);
  });
});

describe("pointAtDistance", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("puts zero on the start/finish line", () => {
    const p = pointAtDistance(geometry, 0);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it("wraps a second lap onto the first", () => {
    const first = pointAtDistance(geometry, 300);
    const second = pointAtDistance(geometry, geometry.lapDistanceM + 300);
    expect(second.x).toBeCloseTo(first.x, 6);
    expect(second.y).toBeCloseTo(first.y, 6);
  });

  it("interpolates linearly along a straight", () => {
    // Element 1 is 150 m due east from the line.
    const p = pointAtDistance(geometry, 75);
    expect(p.x).toBeCloseTo(75, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });

  it("stays on the arc through a corner", () => {
    // T1 is r = 8 m, so every point on it is 8 m from the arc centre. The
    // centre sits 8 m to the right of a due-east heading, at (150, −8).
    const entry = geometry.runs[1].startDistanceM;
    const mid = pointAtDistance(geometry, entry + geometry.runs[1].lengthM / 2);
    expect(Math.hypot(mid.x - 150, mid.y - -8)).toBeCloseTo(8, 6);
  });

  it("advances monotonically around the lap", () => {
    let prev = pointAtDistance(geometry, 0);
    for (let d = 10; d < geometry.lapDistanceM; d += 10) {
      const next = pointAtDistance(geometry, d);
      // 10 m of road never moves the point more than 10 m as the crow flies.
      expect(Math.hypot(next.x - prev.x, next.y - prev.y)).toBeLessThanOrEqual(10.001);
      prev = next;
    }
  });
});

describe("gradeAtDistance", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("reads the −5% drop away from the line", () => {
    expect(gradeAtDistance(geometry, 75)).toBe(-5);
  });

  it("reads 8% on the wall", () => {
    const wall = geometry.runs[8];
    expect(gradeAtDistance(geometry, wall.startDistanceM + 1)).toBe(8);
  });

  it("reads 0% through T1, which is flat at the foot of the descent", () => {
    const t1 = geometry.runs[1];
    expect(gradeAtDistance(geometry, t1.startDistanceM + 1)).toBe(0);
  });

  it("wraps", () => {
    expect(gradeAtDistance(geometry, geometry.lapDistanceM + 75)).toBe(-5);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tracks/__tests__/geometry.test.ts`
Expected: FAIL — `wrapDistanceM is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `tracks/geometry.ts`:

```ts
/** Laps wrap, so any cumulative distance resolves onto the one lap that exists. */
export function wrapDistanceM(distanceM: number, lapDistanceM: number): number {
  if (lapDistanceM <= 0) return 0;
  const wrapped = distanceM % lapDistanceM;
  return wrapped < 0 ? wrapped + lapDistanceM : wrapped;
}

/** The run a lap-local distance falls in. Never returns undefined: a distance
 *  past the final run's end can only be floating-point slop at the line. */
export function runAtDistance(g: TrackGeometry, lapLocalM: number): TrackRun {
  for (const run of g.runs) {
    if (lapLocalM < run.startDistanceM + run.lengthM) return run;
  }
  return g.runs[g.runs.length - 1];
}

/**
 * Where on the centreline a rider at this distance is.
 *
 * Points inside a run are evenly spaced by arc length — a straight is two
 * points, and arcs are sampled at a constant angular step — so the fraction
 * into the run indexes the point list directly, with no arc-length table.
 */
export function pointAtDistance(g: TrackGeometry, distanceM: number): TrackPoint {
  const lapLocalM = wrapDistanceM(distanceM, g.lapDistanceM);
  const run = runAtDistance(g, lapLocalM);
  const span = run.points.length - 1;
  if (span <= 0) return run.points[0];

  const frac = run.lengthM > 0 ? (lapLocalM - run.startDistanceM) / run.lengthM : 0;
  const t = Math.min(Math.max(frac, 0), 1) * span;
  const i = Math.min(Math.floor(t), span - 1);
  const local = t - i;
  const a = run.points[i];
  const b = run.points[i + 1];

  return {
    x: a.x + (b.x - a.x) * local,
    y: a.y + (b.y - a.y) * local,
  };
}

/** The grade a rider at this distance is on. Constant across an element. */
export function gradeAtDistance(g: TrackGeometry, distanceM: number): number {
  return runAtDistance(g, wrapDistanceM(distanceM, g.lapDistanceM)).gradePct;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tracks/__tests__/geometry.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add tracks/geometry.ts tracks/__tests__/geometry.test.ts
git commit -m "feat: resolve a lap distance to a point and a grade"
```

---

### Task 4: Viewport fitting and the screen-point table

**Files:**
- Modify: `tracks/geometry.ts`
- Modify: `tracks/__tests__/geometry.test.ts`

**Interfaces:**
- Consumes: `TrackBounds`, `TrackPoint`, `TrackGeometry`, `pointAtDistance`.
- Produces: `TrackViewport`, `ScreenPoint`, `fitTrack(bounds, widthPx, heightPx, padPx) → TrackViewport`, `projectPoint(p, v) → ScreenPoint`, `SCREEN_TABLE_STEP_M`, `screenPointTable(g, v) → ScreenPoint[]`.

`screenPointTable` exists so the Reanimated worklet in Task 8 can find a
rider's screen position with an array lookup and a lerp, instead of calling
into this module from the UI thread. It keeps `tracks/` free of Reanimated.

- [ ] **Step 1: Write the failing test**

Append to `tracks/__tests__/geometry.test.ts`:

```ts
import {
  fitTrack,
  projectPoint,
  screenPointTable,
  SCREEN_TABLE_STEP_M,
} from "@/tracks/geometry";

describe("fitTrack", () => {
  const square = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

  it("scales to the constraining axis", () => {
    const wide = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    // 400 px of usable width over 200 m, versus 400 px of height over 100 m.
    const v = fitTrack(wide, 420, 420, 10);
    expect(v.scale).toBeCloseTo(2, 9);
  });

  it("centres on the unconstrained axis", () => {
    const wide = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    const v = fitTrack(wide, 420, 420, 10);
    const top = projectPoint({ x: 0, y: 100 }, v);
    const bottom = projectPoint({ x: 0, y: 0 }, v);
    // 200 px of drawn height inside 400 px of usable height leaves 100 px above.
    expect(top.y).toBeCloseTo(110, 6);
    expect(bottom.y).toBeCloseTo(310, 6);
  });

  it("honours the padding", () => {
    const v = fitTrack(square, 420, 420, 10);
    expect(projectPoint({ x: 0, y: 100 }, v).x).toBeCloseTo(10, 6);
    expect(projectPoint({ x: 100, y: 0 }, v).x).toBeCloseTo(410, 6);
  });

  it("does not divide by a zero span", () => {
    const v = fitTrack({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 100, 100, 10);
    expect(Number.isFinite(v.scale)).toBe(true);
    const p = projectPoint({ x: 5, y: 5 }, v);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });
});

describe("projectPoint", () => {
  it("flips y, because the model grows north and SVG grows down", () => {
    const v = fitTrack({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, 120, 120, 10);
    const north = projectPoint({ x: 50, y: 100 }, v);
    const south = projectPoint({ x: 50, y: 0 }, v);
    expect(north.y).toBeLessThan(south.y);
  });
});

describe("screenPointTable", () => {
  const geometry = trackPolyline(THE_BLOCK);
  const viewport = fitTrack(geometry.bounds, 390, 390, 24);
  const table = screenPointTable(geometry, viewport);

  it("covers the lap at the table step", () => {
    expect(table).toHaveLength(Math.ceil(geometry.lapDistanceM / SCREEN_TABLE_STEP_M));
  });

  it("agrees with projecting the point directly", () => {
    for (const d of [0, 137, 600, 1100]) {
      const direct = projectPoint(pointAtDistance(geometry, d), viewport);
      const fromTable = table[Math.round(d / SCREEN_TABLE_STEP_M) % table.length];
      expect(fromTable.x).toBeCloseTo(direct.x, 1);
      expect(fromTable.y).toBeCloseTo(direct.y, 1);
    }
  });

  it("starts on the start/finish line", () => {
    const direct = projectPoint(pointAtDistance(geometry, 0), viewport);
    expect(table[0].x).toBeCloseTo(direct.x, 9);
    expect(table[0].y).toBeCloseTo(direct.y, 9);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tracks/__tests__/geometry.test.ts`
Expected: FAIL — `fitTrack is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `tracks/geometry.ts`:

```ts
/** A point in SVG coordinates: pixels, `y` growing down. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** The whole lap, fixed in view. Plain numbers rather than a closure, so the
 *  layout can be asserted exactly. */
export interface TrackViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function fitTrack(
  bounds: TrackBounds,
  widthPx: number,
  heightPx: number,
  padPx: number,
): TrackViewport {
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const usableW = widthPx - padPx * 2;
  const usableH = heightPx - padPx * 2;

  const candidates = [
    spanX > 0 ? usableW / spanX : Infinity,
    spanY > 0 ? usableH / spanY : Infinity,
  ];
  const fitted = Math.min(...candidates);
  const scale = Number.isFinite(fitted) ? fitted : 1;

  return {
    scale,
    offsetX: padPx + (usableW - spanX * scale) / 2 - bounds.minX * scale,
    offsetY: padPx + (usableH - spanY * scale) / 2 + bounds.maxY * scale,
  };
}

/** Model metres to SVG pixels. The y flip lives here and nowhere else. */
export function projectPoint(p: TrackPoint, v: TrackViewport): ScreenPoint {
  return {
    x: p.x * v.scale + v.offsetX,
    y: v.offsetY - p.y * v.scale,
  };
}

/** One metre is well under a pixel at whole-lap scale, so this is finer than
 *  the screen can show. */
export const SCREEN_TABLE_STEP_M = 1;

/**
 * The whole lap pre-projected, one entry per `SCREEN_TABLE_STEP_M`.
 *
 * The gliding dots run on Reanimated's UI thread, which cannot call back into
 * this module. Handing the worklet a flat array lets it find a rider with an
 * index and a lerp, and keeps `tracks/` free of any Reanimated syntax.
 */
export function screenPointTable(
  g: TrackGeometry,
  v: TrackViewport,
): ScreenPoint[] {
  const count = Math.ceil(g.lapDistanceM / SCREEN_TABLE_STEP_M);
  const table: ScreenPoint[] = [];
  for (let i = 0; i < count; i++) {
    table.push(projectPoint(pointAtDistance(g, i * SCREEN_TABLE_STEP_M), v));
  }
  return table;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tracks/__tests__/geometry.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add tracks/geometry.ts tracks/__tests__/geometry.test.ts
git commit -m "feat: fit a lap to a viewport and pre-project it for the dots"
```

---

### Task 5: The gap to the rider ahead

**Files:**
- Create: `components/race/prototype/gap.ts`
- Create: `components/race/prototype/__tests__/gap.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `RiderSnapshot`, `AheadState`, `INITIAL_AHEAD`, `AHEAD_MIN_LEAD_M`, `AHEAD_HOLD_TICKS`, `GAP_TAU_SEC`, `smoothGapM(prevM, nextM, dtSec)`, `updateAhead(prev, riders, playerId, dtSec) → AheadState`, `gapSeconds(gapM, playerSpeedMps)`.

`AheadState` is the whole memory the gap readout needs, threaded tick to tick.
Two separate jitters are being suppressed: the **figure**, by an exponential
moving average over metres, and the **identity** of the rider ahead, by
requiring a challenger to hold a real lead for two consecutive ticks.

- [ ] **Step 1: Write the failing test**

`components/race/prototype/__tests__/gap.test.ts`:

```ts
import {
  AHEAD_HOLD_TICKS,
  gapSeconds,
  INITIAL_AHEAD,
  smoothGapM,
  updateAhead,
  type RiderSnapshot,
} from "@/components/race/prototype/gap";

const riders = (...pairs: [string, number][]): RiderSnapshot[] =>
  pairs.map(([id, distanceM]) => ({ id, distanceM }));

describe("smoothGapM", () => {
  it("moves toward the new reading without jumping to it", () => {
    const next = smoothGapM(10, 20, 1);
    expect(next).toBeGreaterThan(10);
    expect(next).toBeLessThan(20);
  });

  it("converges on a held reading", () => {
    let gap = 10;
    for (let i = 0; i < 30; i++) gap = smoothGapM(gap, 20, 1);
    expect(gap).toBeCloseTo(20, 3);
  });

  it("moves further on a longer step", () => {
    expect(smoothGapM(0, 10, 2)).toBeGreaterThan(smoothGapM(0, 10, 1));
  });
});

describe("gapSeconds", () => {
  it("is metres over speed", () => {
    expect(gapSeconds(27.4, 11.4)).toBeCloseTo(2.4, 1);
  });

  it("is zero when stopped, rather than infinite", () => {
    expect(gapSeconds(27.4, 0)).toBe(0);
  });
});

describe("updateAhead", () => {
  it("finds the nearest rider ahead", () => {
    const state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 130], ["b", 105], ["c", 90]),
      "you",
      1,
    );
    expect(state.riderId).toBe("b");
    expect(state.gapM).toBeCloseTo(5, 6);
  });

  it("reports nobody when the player leads", () => {
    const state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 200], ["a", 190], ["b", 180]),
      "you",
      1,
    );
    expect(state.riderId).toBeNull();
  });

  it("holds the incumbent against a challenger that has not yet held a lead", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 112]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    // b edges ahead of a by 2 m — more than the threshold, but only once.
    state = updateAhead(state, riders(["you", 100], ["a", 112], ["b", 110]), "you", 1);
    expect(state.riderId).toBe("a");
    expect(state.challengerId).toBe("b");
  });

  it("hands the label over once the challenger has held its lead", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 112]),
      "you",
      1,
    );
    for (let i = 0; i < AHEAD_HOLD_TICKS; i++) {
      state = updateAhead(state, riders(["you", 100], ["a", 112], ["b", 110]), "you", 1);
    }
    expect(state.riderId).toBe("b");
    expect(state.challengerId).toBeNull();
  });

  it("does not flip on two riders trading places inside the threshold", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 110.4]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    for (let i = 0; i < 10; i++) {
      const swapped = i % 2 === 0;
      state = updateAhead(
        state,
        riders(["you", 100], ["a", swapped ? 110.4 : 110], ["b", swapped ? 110 : 110.4]),
        "you",
        1,
      );
      expect(state.riderId).toBe("a");
    }
  });

  it("switches immediately when the player passes the incumbent", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 140]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    state = updateAhead(state, riders(["you", 120], ["a", 110], ["b", 140]), "you", 1);
    expect(state.riderId).toBe("b");
  });

  it("takes the raw gap on a switch rather than smoothing across riders", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 200]),
      "you",
      1,
    );
    state = updateAhead(state, riders(["you", 120], ["a", 110], ["b", 200]), "you", 1);
    expect(state.riderId).toBe("b");
    expect(state.gapM).toBeCloseTo(80, 6);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- components/race/prototype/__tests__/gap.test.ts`
Expected: FAIL — `Cannot find module '@/components/race/prototype/gap'`.

- [ ] **Step 3: Write the implementation**

`components/race/prototype/gap.ts`:

```ts
/**
 * The gap to the rider ahead, and which rider that is.
 *
 * PROTOTYPE — throwaway, but pure and tested, because both halves of it are
 * jitter suppression and jitter is invisible in a screenshot. A raw per-tick
 * figure flickers, and two riders swapping wheels flips the label every tick.
 */

export interface RiderSnapshot {
  id: string;
  /** Cumulative, not lap-local. Riders on different laps must still compare. */
  distanceM: number;
}

export interface AheadState {
  /** The rider the readout is about. Null when the player leads the race. */
  riderId: string | null;
  /** Whoever is trying to take the label, and for how many ticks. */
  challengerId: string | null;
  challengerTicks: number;
  /** Smoothed, in metres. */
  gapM: number;
}

export const INITIAL_AHEAD: AheadState = {
  riderId: null,
  challengerId: null,
  challengerTicks: 0,
  gapM: 0,
};

/** A challenger must beat the incumbent by more than this to count at all. */
export const AHEAD_MIN_LEAD_M = 1;
/** ...and must do it this many ticks running before the label moves. */
export const AHEAD_HOLD_TICKS = 2;
/** Time constant of the gap average. Two seconds reads as steady without lagging. */
export const GAP_TAU_SEC = 2;

/** Exponential moving average, framed in time rather than in ticks so a late
 *  tick weighs correctly. */
export function smoothGapM(prevM: number, nextM: number, dtSec: number): number {
  const alpha = 1 - Math.exp(-Math.max(dtSec, 0) / GAP_TAU_SEC);
  return prevM + (nextM - prevM) * alpha;
}

export function gapSeconds(gapM: number, playerSpeedMps: number): number {
  return playerSpeedMps > 0 ? gapM / playerSpeedMps : 0;
}

export function updateAhead(
  prev: AheadState,
  riders: RiderSnapshot[],
  playerId: string,
  dtSec: number,
): AheadState {
  const player = riders.find((r) => r.id === playerId);
  if (!player) return INITIAL_AHEAD;

  const ahead = riders
    .filter((r) => r.id !== playerId && r.distanceM > player.distanceM)
    .sort((a, b) => a.distanceM - b.distanceM);

  const nearest = ahead[0];
  if (!nearest) return INITIAL_AHEAD;

  const incumbent = prev.riderId
    ? ahead.find((r) => r.id === prev.riderId)
    : undefined;

  let riderId: string;
  let challengerId: string | null = null;
  let challengerTicks = 0;

  if (!incumbent) {
    // No incumbent, or the player has ridden past them. Nothing to defend.
    riderId = nearest.id;
  } else if (nearest.id === incumbent.id) {
    riderId = incumbent.id;
  } else {
    const marginM = incumbent.distanceM - nearest.distanceM;
    const ticks = prev.challengerId === nearest.id ? prev.challengerTicks + 1 : 1;

    if (marginM > AHEAD_MIN_LEAD_M && ticks >= AHEAD_HOLD_TICKS) {
      riderId = nearest.id;
    } else {
      riderId = incumbent.id;
      challengerId = nearest.id;
      challengerTicks = ticks;
    }
  }

  const subject = ahead.find((r) => r.id === riderId)!;
  const rawGapM = subject.distanceM - player.distanceM;
  // Smoothing across a change of subject would average two different gaps.
  const gapM =
    prev.riderId === riderId ? smoothGapM(prev.gapM, rawGapM, dtSec) : rawGapM;

  return { riderId, challengerId, challengerTicks, gapM };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- components/race/prototype/__tests__/gap.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add components/race/prototype/gap.ts \
        components/race/prototype/__tests__/gap.test.ts
git commit -m "feat: settle which rider is ahead and smooth the gap to them"
```

---

### Task 6: The canned race

**Files:**
- Create: `components/race/prototype/cannedRace.ts`
- Create: `components/race/prototype/__tests__/cannedRace.test.ts`

**Interfaces:**
- Consumes: `TrackGeometry`, `gradeAtDistance`, `THE_BLOCK`, `trackPolyline`.
- Produces: `RiderSample`, `RiderState`, `PLAYER_ID`, `RIDER_IDS`, `RACE_LAPS`, `RACE_DURATION_SEC`, `raceSampleAt(geometry, tSec) → RiderSample[]`.

`raceSampleAt` is a pure function of time, not a stepped simulation, so the
replay hook can jump anywhere — which is what the background-return fault
needs, and what makes a set-piece reachable without waiting ten minutes for it.
It integrates internally at 1 s from `t = 0`; 640 steps is nothing.

Speed is modulated by the grade under each rider, so bunching on the wall and
stringing out on the descent fall out of the track rather than being scripted.

- [ ] **Step 1: Write the failing test**

`components/race/prototype/__tests__/cannedRace.test.ts`:

```ts
import {
  PLAYER_ID,
  RACE_DURATION_SEC,
  RACE_LAPS,
  raceSampleAt,
  RIDER_IDS,
} from "@/components/race/prototype/cannedRace";
import { trackPolyline } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

const geometry = trackPolyline(THE_BLOCK);
const at = (t: number) => raceSampleAt(geometry, t);
const find = (t: number, id: string) => at(t).find((r) => r.id === id)!;

describe("raceSampleAt", () => {
  it("fields eight riders including the player", () => {
    expect(RIDER_IDS).toHaveLength(8);
    expect(RIDER_IDS).toContain(PLAYER_ID);
    expect(at(0)).toHaveLength(8);
  });

  it("starts everyone on the line", () => {
    for (const rider of at(0)) expect(rider.distanceM).toBeCloseTo(0, 6);
  });

  it("never moves a rider backwards", () => {
    for (const id of RIDER_IDS) {
      let prev = -1;
      for (let t = 0; t <= RACE_DURATION_SEC; t += 5) {
        const d = find(t, id).distanceM;
        expect(d).toBeGreaterThanOrEqual(prev);
        prev = d;
      }
    }
  });

  it("finishes the full distance inside the scripted duration", () => {
    const lapDistanceM = geometry.lapDistanceM;
    const leader = Math.max(
      ...at(RACE_DURATION_SEC).map((r) => r.distanceM),
    );
    expect(leader).toBeGreaterThanOrEqual(lapDistanceM * RACE_LAPS);
  });

  it("is deterministic", () => {
    expect(at(217)).toEqual(at(217));
  });

  describe("the set-pieces really happen", () => {
    it("holds the pack together early", () => {
      const spread = at(60).map((r) => r.distanceM);
      expect(Math.max(...spread) - Math.min(...spread)).toBeLessThan(20);
    });

    it("sends one rider clear, marked as attacking", () => {
      const sample = at(190);
      const attacker = sample.find((r) => r.state === "attacking");
      expect(attacker).toBeDefined();

      const others = sample.filter((r) => r.id !== attacker!.id);
      const lead = attacker!.distanceM - Math.max(...others.map((r) => r.distanceM));
      expect(lead).toBeGreaterThan(20);
    });

    it("brings the attack back", () => {
      const sample = at(280);
      const spread = sample.map((r) => r.distanceM);
      expect(Math.max(...spread) - Math.min(...spread)).toBeLessThan(40);
      expect(sample.some((r) => r.state === "attacking")).toBe(false);
    });

    it("cracks a rider, who loses places and stays lost", () => {
      const early = at(290);
      const late = at(400);
      const cracked = late.find((r) => r.state === "cracked");
      expect(cracked).toBeDefined();

      const placeAt = (sample: typeof early, id: string) =>
        [...sample].sort((a, b) => b.distanceM - a.distanceM).findIndex((r) => r.id === id);

      expect(placeAt(late, cracked!.id)).toBeGreaterThan(placeAt(early, cracked!.id));
      expect(placeAt(at(RACE_DURATION_SEC), cracked!.id)).toBe(7);
    });

    it("puts the player mid-pack at the start", () => {
      const order = [...at(60)].sort((a, b) => b.distanceM - a.distanceM);
      const place = order.findIndex((r) => r.id === PLAYER_ID);
      expect(place).toBeGreaterThan(0);
      expect(place).toBeLessThan(7);
    });

    it("slows the field on the wall and lets it run on the descent", () => {
      // Sampled across a lap, the slowest moment is uphill and the fastest is down.
      let slowest = { speedMps: Infinity, gradePct: 0 };
      let fastest = { speedMps: -Infinity, gradePct: 0 };
      for (let t = 40; t < 160; t += 2) {
        const you = find(t, PLAYER_ID);
        if (you.speedMps < slowest.speedMps) slowest = you;
        if (you.speedMps > fastest.speedMps) fastest = you;
      }
      expect(slowest.gradePct).toBeGreaterThan(0);
      expect(fastest.gradePct).toBeLessThan(0);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- components/race/prototype/__tests__/cannedRace.test.ts`
Expected: FAIL — `Cannot find module '@/components/race/prototype/cannedRace'`.

- [ ] **Step 3: Write the implementation**

`components/race/prototype/cannedRace.ts`:

```ts
import { gradeAtDistance, type TrackGeometry } from "@/tracks/geometry";

/**
 * PROTOTYPE — throwaway. A scripted race, not a simulated one.
 *
 * The screen exists to be judged by eye, and the things worth judging — a
 * solo attack, a rider cracking, a pack compressing — have to happen on
 * demand rather than whenever a simulation gets round to them. Nothing here
 * is physics; `advanceVirtualSpeed` is not involved and no rider pays for
 * anything. That is issue #12–#14's work.
 */

export type RiderState = "normal" | "attacking" | "cracked";

export interface RiderSample {
  id: string;
  /** Cumulative across laps. */
  distanceM: number;
  speedMps: number;
  watts: number;
  state: RiderState;
  /** Grade under this rider, for the HUD readout. */
  gradePct: number;
  /** 0 in the wind, 1 fully sheltered. */
  shelter: number;
}

export const PLAYER_ID = "you";
export const RIDER_IDS = [PLAYER_ID, "b1", "b2", "b3", "b4", "b5", "b6", "b7"];
export const RACE_LAPS = 6;
export const RACE_DURATION_SEC = 700;

/** Flat-road pace of the field, about 41 km/h. */
const BASE_SPEED_MPS = 11.4;
/** How hard a gradient bites. 8% costs about a third of the speed. */
const GRADE_SENSITIVITY = 0.045;
const STEP_SEC = 1;

const ATTACKER_ID = "b3";
const ATTACK_START_SEC = 150;
const ATTACK_END_SEC = 215;
const CAUGHT_BY_SEC = 265;

const CRACKER_ID = "b6";
const CRACK_START_SEC = 300;

/** Each bot's steady offset from the field pace, so the pack is never a
 *  single body moving as one. Fixed, not random — the race must replay. */
const PACE_OFFSET_MPS: Record<string, number> = {
  [PLAYER_ID]: 0.0,
  b1: 0.09,
  b2: 0.05,
  b3: 0.07,
  b4: 0.02,
  b5: -0.03,
  b6: 0.04,
  b7: -0.07,
};

/** A slow jostle inside the pack, so dots move relative to each other even
 *  when nothing is happening. */
function jostleMps(id: string, tSec: number): number {
  const phase = RIDER_IDS.indexOf(id) * 0.8;
  return 0.35 * Math.sin(tSec / 9 + phase);
}

function scriptedOffsetMps(id: string, tSec: number): number {
  if (id === ATTACKER_ID) {
    if (tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) return 2.4;
    if (tSec >= ATTACK_END_SEC && tSec < CAUGHT_BY_SEC) return -1.6;
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return -1.9;
  return 0;
}

function stateAt(id: string, tSec: number): RiderState {
  if (id === ATTACKER_ID && tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) {
    return "attacking";
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return "cracked";
  return "normal";
}

function speedMpsAt(
  geometry: TrackGeometry,
  id: string,
  tSec: number,
  distanceM: number,
): number {
  const gradePct = gradeAtDistance(geometry, distanceM);
  const gradeFactor = Math.max(0.35, 1 - GRADE_SENSITIVITY * gradePct);
  const flat =
    BASE_SPEED_MPS +
    PACE_OFFSET_MPS[id] +
    jostleMps(id, tSec) +
    scriptedOffsetMps(id, tSec);
  return Math.max(1, flat * gradeFactor);
}

/**
 * The field at time `t`. Pure: same geometry and same `t`, same answer, so
 * the replay can jump anywhere without the race diverging.
 */
export function raceSampleAt(
  geometry: TrackGeometry,
  tSec: number,
): RiderSample[] {
  const clamped = Math.max(0, Math.min(tSec, RACE_DURATION_SEC));

  return RIDER_IDS.map((id) => {
    let distanceM = 0;
    let speedMps = speedMpsAt(geometry, id, 0, 0);

    for (let t = 0; t < clamped; t += STEP_SEC) {
      const step = Math.min(STEP_SEC, clamped - t);
      speedMps = speedMpsAt(geometry, id, t, distanceM);
      distanceM += speedMps * step;
    }

    const gradePct = gradeAtDistance(geometry, distanceM);
    const state = stateAt(id, clamped);

    return {
      id,
      distanceM,
      speedMps,
      // Watts are decoration here — a plausible number, not a model.
      watts: Math.round(220 + speedMps * 12 + gradePct * 14),
      state,
      gradePct,
      shelter: shelterFor(id, clamped),
    };
  });
}

/** Scripted, not derived from gaps — the drafting model is issue #11's. */
function shelterFor(id: string, tSec: number): number {
  if (id === ATTACKER_ID && tSec >= ATTACK_START_SEC && tSec < ATTACK_END_SEC) {
    return 0;
  }
  if (id === CRACKER_ID && tSec >= CRACK_START_SEC) return 0;
  return id === PLAYER_ID ? 0.7 : 0.6;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- components/race/prototype/__tests__/cannedRace.test.ts && npm run typecheck`
Expected: PASS.

If the "finishes the full distance" or a set-piece test fails, tune the
constants at the top of the file — `BASE_SPEED_MPS`, `RACE_DURATION_SEC`, the
attack window — rather than loosening the assertion. The assertions are the
specification of what the prototype must be able to show.

- [ ] **Step 5: Commit**

```bash
git add components/race/prototype/cannedRace.ts \
        components/race/prototype/__tests__/cannedRace.test.ts
git commit -m "feat: script a canned race with the set-pieces worth looking at"
```

---

### Task 7: The drawn track

**Files:**
- Create: `components/race/prototype/RaceMap.tsx`

**Interfaces:**
- Consumes: `TrackGeometry`, `TrackViewport`, `TrackRun`, `projectPoint`, `pointAtDistance`, `gradeColor`, `HUD`, `HUD_MONO`.
- Produces: `RaceMap({ geometry, viewport, width, height, children })`.

No tests — throwaway presentation, per the spec.

- [ ] **Step 1: Write the component**

`components/race/prototype/RaceMap.tsx`:

```tsx
import React, { useMemo } from "react";
import Svg, { Circle, G, Line, Path, Text as SvgText } from "react-native-svg";

import { HUD, HUD_MONO } from "@/constants/hud";
import { gradeColor } from "@/constants/gradeColors";
import {
  pointAtDistance,
  projectPoint,
  type TrackGeometry,
  type TrackRun,
  type TrackViewport,
} from "@/tracks/geometry";

/** The road body under the coloured line, so grade reads as a stripe on a
 *  road rather than as the road itself. */
const ROAD_WIDTH = 14;
const LINE_WIDTH = 6;
/** How far outside the lap a corner label sits. */
const LABEL_OFFSET = 20;
const TICK_LENGTH = 9;

function runPath(run: TrackRun, viewport: TrackViewport): string {
  return run.points
    .map((p, i) => {
      const s = projectPoint(p, viewport);
      return `${i === 0 ? "M" : "L"}${s.x.toFixed(2)} ${s.y.toFixed(2)}`;
    })
    .join(" ");
}

/**
 * The lap, whole and fixed in view.
 *
 * Grade is the stroke colour, because a plan view otherwise hides the one
 * thing the rider is feeling. Corners are marked rather than coloured — a
 * second colour language would compete with grade on a lap whose hardest
 * corner sits on a gradient.
 */
export function RaceMap({
  geometry,
  viewport,
  width,
  height,
  children,
}: {
  geometry: TrackGeometry;
  viewport: TrackViewport;
  width: number;
  height: number;
  children?: React.ReactNode;
}) {
  const paths = useMemo(
    () => geometry.runs.map((run) => ({ run, d: runPath(run, viewport) })),
    [geometry, viewport],
  );

  // Corner marks are pushed away from the lap's centre, which is close enough
  // to "outward" on a convex four-corner block and needs no arc metadata.
  const centre = useMemo(() => {
    const { minX, maxX, minY, maxY } = geometry.bounds;
    return projectPoint({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, viewport);
  }, [geometry, viewport]);

  const corners = useMemo(() => {
    let index = 0;
    return geometry.runs
      .filter((run) => run.kind === "corner")
      .map((run) => {
        index += 1;
        const at = projectPoint(
          pointAtDistance(geometry, run.startDistanceM + run.lengthM / 2),
          viewport,
        );
        const dx = at.x - centre.x;
        const dy = at.y - centre.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = dx / len;
        const ny = dy / len;
        return {
          label: `T${index}`,
          at,
          tick: { x: at.x + nx * TICK_LENGTH, y: at.y + ny * TICK_LENGTH },
          label_at: { x: at.x + nx * LABEL_OFFSET, y: at.y + ny * LABEL_OFFSET },
        };
      });
  }, [geometry, viewport, centre]);

  const startLine = useMemo(() => {
    const a = projectPoint(pointAtDistance(geometry, 0), viewport);
    const b = projectPoint(pointAtDistance(geometry, 6), viewport);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular to the road, half to each side.
    const px = (-dy / len) * (ROAD_WIDTH / 2 + 4);
    const py = (dx / len) * (ROAD_WIDTH / 2 + 4);
    return { x1: a.x - px, y1: a.y - py, x2: a.x + px, y2: a.y + py, at: a };
  }, [geometry, viewport]);

  return (
    <Svg width={width} height={height}>
      <G>
        {paths.map(({ run, d }) => (
          <Path
            key={`road-${run.elementIndex}`}
            d={d}
            stroke={HUD.sunken}
            strokeWidth={ROAD_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
        {paths.map(({ run, d }) => (
          <Path
            key={`grade-${run.elementIndex}`}
            d={d}
            stroke={gradeColor(run.gradePct)}
            strokeWidth={LINE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </G>

      {corners.map((corner) => (
        <G key={corner.label}>
          <Line
            x1={corner.at.x}
            y1={corner.at.y}
            x2={corner.tick.x}
            y2={corner.tick.y}
            stroke={HUD.muted}
            strokeWidth={1.5}
          />
          <SvgText
            x={corner.label_at.x}
            y={corner.label_at.y + 3}
            fill={HUD.muted}
            fontFamily={HUD_MONO}
            fontSize={9}
            textAnchor="middle"
          >
            {corner.label}
          </SvgText>
        </G>
      ))}

      <G>
        <Line
          x1={startLine.x1}
          y1={startLine.y1}
          x2={startLine.x2}
          y2={startLine.y2}
          stroke={HUD.text}
          strokeWidth={3}
        />
        <Circle cx={startLine.at.x} cy={startLine.at.y} r={2} fill={HUD.text} />
      </G>

      {children}
    </Svg>
  );
}
```

- [ ] **Step 2: Type check**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Run the full suite to confirm nothing regressed**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add components/race/prototype/RaceMap.tsx
git commit -m "feat: draw the lap with grade as the stroke and corners marked"
```

---

### Task 8: The dots and their gliding

**Files:**
- Create: `components/race/prototype/RaceDots.tsx`

**Interfaces:**
- Consumes: `RiderSample`, `PLAYER_ID`, `ScreenPoint`, `SCREEN_TABLE_STEP_M`, `HUD`.
- Produces: `RaceDots({ samples, table, lapDistanceM, exaggeration, tickAtMs, snapToken })`.

The animated value is each rider's **cumulative** distance. The wrap into the
lap happens inside the worklet's table lookup, so the value is monotonic and
never jumps at the line.

`table` is the pre-projected `ScreenPoint[]` from `screenPointTable`. The
worklet indexes it rather than calling `tracks/geometry`, because the UI thread
cannot reach into a JS module.

- [ ] **Step 1: Write the component**

`components/race/prototype/RaceDots.tsx`:

```tsx
import React, { useEffect, useRef } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Circle } from "react-native-svg";

import {
  PLAYER_ID,
  type RiderSample,
} from "@/components/race/prototype/cannedRace";
import { HUD } from "@/constants/hud";
import { SCREEN_TABLE_STEP_M, type ScreenPoint } from "@/tracks/geometry";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const BOT_RADIUS = 5;
const PLAYER_RADIUS = 6.5;
/** The floor on a catch-up glide. Below this a late tick reads as a jump. */
const MIN_GLIDE_MS = 250;
const NOMINAL_TICK_MS = 1000;

function RiderDot({
  sample,
  table,
  lapDistanceM,
  playerDistance,
  exaggeration,
  tickAtMs,
  snapToken,
}: {
  sample: RiderSample;
  table: ScreenPoint[];
  lapDistanceM: number;
  playerDistance: SharedValue<number>;
  exaggeration: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const distance = useSharedValue(sample.distanceM);
  const lastSnap = useRef(snapToken);
  const lastTickAt = useRef(tickAtMs);

  const isPlayer = sample.id === PLAYER_ID;

  useEffect(() => {
    const target = sample.distanceM;

    // Returning from the background, or a deliberate jump: land, do not glide.
    // Reanimated does not run backgrounded, so animating the catch-up would
    // slide the dot across a third of a lap.
    if (snapToken !== lastSnap.current) {
      lastSnap.current = snapToken;
      lastTickAt.current = tickAtMs;
      cancelAnimation(distance);
      distance.value = target;
      if (isPlayer) {
        cancelAnimation(playerDistance);
        playerDistance.value = target;
      }
      return;
    }

    // Race distance only increases. Refuse anything that would slide back.
    if (target <= distance.value) return;

    // A late tick has eaten part of its own glide. Spend what is left rather
    // than stalling and then lurching.
    const lagMs = Math.max(0, tickAtMs - lastTickAt.current - NOMINAL_TICK_MS);
    lastTickAt.current = tickAtMs;
    const duration = Math.max(MIN_GLIDE_MS, NOMINAL_TICK_MS - lagMs);
    const config = { duration, easing: Easing.linear };

    distance.value = withTiming(target, config);
    if (isPlayer) playerDistance.value = withTiming(target, config);
  }, [
    sample.distanceM,
    tickAtMs,
    snapToken,
    isPlayer,
    distance,
    playerDistance,
  ]);

  const animatedProps = useAnimatedProps(() => {
    "worklet";
    // Exaggeration stretches the field around the player, so a pack that is
    // 15 m long — under two dot diameters at whole-lap scale — can be pulled
    // apart to see whether the honest version was actually unreadable.
    const drawn =
      playerDistance.value + (distance.value - playerDistance.value) * exaggeration;

    let lapLocal = drawn % lapDistanceM;
    if (lapLocal < 0) lapLocal += lapDistanceM;

    const raw = lapLocal / SCREEN_TABLE_STEP_M;
    const i = Math.floor(raw) % table.length;
    const next = (i + 1) % table.length;
    const f = raw - Math.floor(raw);
    const a = table[i];
    const b = table[next];

    return {
      cx: a.x + (b.x - a.x) * f,
      cy: a.y + (b.y - a.y) * f,
    };
  }, [exaggeration, lapDistanceM, table]);

  const fill =
    sample.state === "attacking"
      ? HUD.accentBright
      : isPlayer
        ? HUD.accent
        : HUD.muted;

  return (
    <>
      {sample.state === "attacking" && (
        <AnimatedCircle
          animatedProps={animatedProps}
          r={isPlayer ? PLAYER_RADIUS + 6 : BOT_RADIUS + 6}
          fill="none"
          stroke={HUD.accentBright}
          strokeWidth={1.5}
          opacity={0.45}
        />
      )}
      <AnimatedCircle
        animatedProps={animatedProps}
        r={isPlayer ? PLAYER_RADIUS : BOT_RADIUS}
        fill={fill}
        stroke={isPlayer ? HUD.text : HUD.ink}
        strokeWidth={isPlayer ? 2 : 1.5}
        opacity={sample.state === "cracked" ? 0.45 : 1}
      />
    </>
  );
}

/**
 * Eight riders on one polyline at `distance mod lapDistanceM`. Laps wrap, so
 * there is no six-lap geometry to draw and no seam to cross.
 *
 * The player is drawn last so a pack never buries them.
 */
export function RaceDots({
  samples,
  table,
  lapDistanceM,
  exaggeration,
  tickAtMs,
  snapToken,
}: {
  samples: RiderSample[];
  table: ScreenPoint[];
  lapDistanceM: number;
  exaggeration: number;
  tickAtMs: number;
  snapToken: number;
}) {
  const playerDistance = useSharedValue(0);
  const ordered = [
    ...samples.filter((s) => s.id !== PLAYER_ID),
    ...samples.filter((s) => s.id === PLAYER_ID),
  ];

  return (
    <>
      {ordered.map((sample) => (
        <RiderDot
          key={sample.id}
          sample={sample}
          table={table}
          lapDistanceM={lapDistanceM}
          playerDistance={playerDistance}
          exaggeration={exaggeration}
          tickAtMs={tickAtMs}
          snapToken={snapToken}
        />
      ))}
    </>
  );
}
```

- [ ] **Step 2: Type check**

Run: `npm run typecheck`
Expected: no errors.

Note: the rider list is a fixed eight, so one `RiderDot` component per rider
keeps its own shared value without breaking the rules of hooks.

- [ ] **Step 3: Commit**

```bash
git add components/race/prototype/RaceDots.tsx
git commit -m "feat: glide eight rider dots between 1 Hz race ticks"
```

---

### Task 9: The HUD, the dev controls, the screen, and the way in

**Files:**
- Create: `components/race/prototype/useCannedRace.ts`
- Create: `components/race/prototype/RaceHud.tsx`
- Create: `components/race/prototype/RaceDevControls.tsx`
- Create: `app/raceProto.tsx`
- Modify: `app/(tabs)/rideHub.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces: the running screen. Nothing downstream consumes it.

- [ ] **Step 1: Write the replay hook**

`components/race/prototype/useCannedRace.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  raceSampleAt,
  RACE_DURATION_SEC,
  type RiderSample,
} from "@/components/race/prototype/cannedRace";
import type { TrackGeometry } from "@/tracks/geometry";

const TICK_MS = 1000;
const LATE_TICK_EXTRA_MS = 600;
const JUMP_SEC = 30;

export interface CannedRace {
  tSec: number;
  samples: RiderSample[];
  /** When this tick was delivered. Feeds the late-tick catch-up. */
  tickAtMs: number;
  /** Changes when the dots must land rather than glide. */
  snapToken: number;
  running: boolean;
  toggleRunning: () => void;
  injectLateTick: () => void;
  injectDroppedTick: () => void;
  injectJump: () => void;
}

/**
 * Replays the canned race at 1 Hz and owns the fault injection.
 *
 * Faults live here rather than in the feed because they are about delivery,
 * not about the race: the same scripted race, arriving late or not at all, is
 * exactly the failure the dots have to survive.
 */
export function useCannedRace(geometry: TrackGeometry): CannedRace {
  const [tSec, setTSec] = useState(0);
  const [tickAtMs, setTickAtMs] = useState(() => Date.now());
  const [snapToken, setSnapToken] = useState(0);
  const [running, setRunning] = useState(true);

  const delayRef = useRef(0);
  const dropRef = useRef(false);

  useEffect(() => {
    if (!running) return;
    const extra = delayRef.current;
    delayRef.current = 0;

    const id = setTimeout(() => {
      if (dropRef.current) {
        dropRef.current = false;
        // The tick is skipped entirely: time moves, no sample is delivered,
        // and the next tick has two seconds of ground to make up.
        setTSec((t) => Math.min(t + 2, RACE_DURATION_SEC));
      } else {
        setTSec((t) => Math.min(t + 1, RACE_DURATION_SEC));
      }
      setTickAtMs(Date.now());
    }, TICK_MS + extra);

    return () => clearTimeout(id);
  }, [running, tSec]);

  // Reanimated does not run backgrounded. On return, land the dots.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setSnapToken((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const injectLateTick = useCallback(() => {
    delayRef.current = LATE_TICK_EXTRA_MS;
  }, []);

  const injectDroppedTick = useCallback(() => {
    dropRef.current = true;
  }, []);

  const injectJump = useCallback(() => {
    setTSec((t) => Math.min(t + JUMP_SEC, RACE_DURATION_SEC));
    setTickAtMs(Date.now());
    setSnapToken((n) => n + 1);
  }, []);

  return {
    tSec,
    samples: raceSampleAt(geometry, tSec),
    tickAtMs,
    snapToken,
    running,
    toggleRunning: () => setRunning((r) => !r),
    injectLateTick,
    injectDroppedTick,
    injectJump,
  };
}
```

- [ ] **Step 2: Write the HUD overlay**

`components/race/prototype/RaceHud.tsx`:

```tsx
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

/** Three chevrons filling with shelter, so draft reads without a number. */
function DraftIndicator({ shelter }: { shelter: number }) {
  return (
    <View style={styles.draft} accessibilityLabel={`draft ${Math.round(shelter * 100)}%`}>
      {[0.33, 0.66, 1].map((threshold) => (
        <Text
          key={threshold}
          style={[
            styles.chevron,
            { color: shelter >= threshold ? HUD.accent : HUD.hairline },
          ]}
        >
          ≈
        </Text>
      ))}
    </View>
  );
}

export function RaceHud({
  lap,
  laps,
  position,
  fieldSize,
  watts,
  speedKph,
  gradePct,
  shelter,
}: {
  lap: number;
  laps: number;
  position: number;
  fieldSize: number;
  watts: number;
  speedKph: number;
  gradePct: number;
  shelter: number;
}) {
  return (
    <>
      <View style={styles.topLeft} pointerEvents="none">
        <Text style={styles.corner}>{`LAP ${lap}/${laps}`}</Text>
      </View>
      <View style={styles.topRight} pointerEvents="none">
        <Text style={styles.corner}>{`P ${position}/${fieldSize}`}</Text>
      </View>

      <View style={styles.bar} pointerEvents="none">
        <Text style={styles.metric}>{`${watts} W`}</Text>
        <Text style={styles.metric}>{`${speedKph.toFixed(1)} km/h`}</Text>
        <Text style={styles.metric}>{`${gradePct.toFixed(1)}%`}</Text>
        <DraftIndicator shelter={shelter} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topLeft: { position: "absolute", top: 0, left: 0 },
  topRight: { position: "absolute", top: 0, right: 0 },
  corner: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 2,
    color: HUD.text,
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: HUD.hairline,
    paddingTop: 14,
  },
  metric: {
    fontFamily: HUD_MONO,
    fontSize: 15,
    color: HUD.text,
  },
  draft: { flexDirection: "row", gap: 2 },
  chevron: { fontFamily: HUD_MONO, fontSize: 15 },
});
```

- [ ] **Step 3: Write the dev controls**

`components/race/prototype/RaceDevControls.tsx`:

```tsx
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

const EXAGGERATIONS = [1, 2, 4];

function Chip({ label, onPress, active }: { label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

/** Throwaway rig. Faults on the left, the pack-spread toggle on the right. */
export function RaceDevControls({
  running,
  exaggeration,
  onToggleRunning,
  onLateTick,
  onDroppedTick,
  onJump,
  onExaggeration,
}: {
  running: boolean;
  exaggeration: number;
  onToggleRunning: () => void;
  onLateTick: () => void;
  onDroppedTick: () => void;
  onJump: () => void;
  onExaggeration: (value: number) => void;
}) {
  return (
    <View style={styles.row}>
      <Chip label={running ? "pause" : "play"} onPress={onToggleRunning} />
      <Chip label="late" onPress={onLateTick} />
      <Chip label="drop" onPress={onDroppedTick} />
      <Chip label="jump" onPress={onJump} />
      <View style={styles.spacer} />
      {EXAGGERATIONS.map((value) => (
        <Chip
          key={value}
          label={`×${value}`}
          active={exaggeration === value}
          onPress={() => onExaggeration(value)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  spacer: { flex: 1 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { borderColor: HUD.accent, backgroundColor: HUD.track },
  chipText: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  chipTextActive: { color: HUD.accent },
});
```

- [ ] **Step 4: Write the screen**

`app/raceProto.tsx`:

```tsx
import { useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { G, Text as SvgText } from "react-native-svg";

import {
  PLAYER_ID,
  RACE_LAPS,
  RIDER_IDS,
} from "@/components/race/prototype/cannedRace";
import {
  gapSeconds,
  INITIAL_AHEAD,
  updateAhead,
  type AheadState,
} from "@/components/race/prototype/gap";
import { RaceDevControls } from "@/components/race/prototype/RaceDevControls";
import { RaceDots } from "@/components/race/prototype/RaceDots";
import { RaceHud } from "@/components/race/prototype/RaceHud";
import { RaceMap } from "@/components/race/prototype/RaceMap";
import { useCannedRace } from "@/components/race/prototype/useCannedRace";
import { HUD, HUD_MONO } from "@/constants/hud";
import {
  fitTrack,
  projectPoint,
  pointAtDistance,
  screenPointTable,
  trackPolyline,
} from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

const MAP_PADDING = 28;

/**
 * PROTOTYPE — throwaway. Answers issue #15: does a whole-lap plan view with
 * gliding dots read as a race?
 *
 * No physics, no trainer, no persistence. The riders are canned. Deliberately
 * no braking prompt — map decision 11 excludes one, and if the screen turns
 * out to need a caption to be playable that is evidence for issue #10.
 */
export default function RaceProtoScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width, height } = useWindowDimensions();

  const geometry = useMemo(() => trackPolyline(THE_BLOCK), []);

  const mapWidth = width;
  const mapHeight = height - insets.top - insets.bottom - 150;
  const viewport = useMemo(
    () => fitTrack(geometry.bounds, mapWidth, mapHeight, MAP_PADDING),
    [geometry, mapWidth, mapHeight],
  );
  const table = useMemo(
    () => screenPointTable(geometry, viewport),
    [geometry, viewport],
  );

  const race = useCannedRace(geometry);
  const [exaggeration, setExaggeration] = useState(1);

  const player = race.samples.find((s) => s.id === PLAYER_ID)!;

  // Threaded tick to tick, so the gap figure and the rider it names both hold
  // still. A ref rather than state: it changes on every tick and nothing
  // renders off it except the label below.
  const aheadRef = useRef<AheadState>(INITIAL_AHEAD);
  const lastTRef = useRef(0);
  const dt = Math.max(race.tSec - lastTRef.current, 0.001);
  lastTRef.current = race.tSec;
  aheadRef.current = updateAhead(aheadRef.current, race.samples, PLAYER_ID, dt);
  const ahead = aheadRef.current;

  const lap = Math.min(
    RACE_LAPS,
    Math.floor(player.distanceM / geometry.lapDistanceM) + 1,
  );
  const position =
    [...race.samples]
      .sort((a, b) => b.distanceM - a.distanceM)
      .findIndex((s) => s.id === PLAYER_ID) + 1;

  // The gap is drawn inside the SVG so it travels with the dot. Whether that
  // stays readable as it crosses the line is one of the things to find out.
  const gapAnchor = projectPoint(
    pointAtDistance(geometry, player.distanceM),
    viewport,
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <View style={[styles.map, { width: mapWidth, height: mapHeight }]}>
        <RaceMap
          geometry={geometry}
          viewport={viewport}
          width={mapWidth}
          height={mapHeight}
        >
          <RaceDots
            samples={race.samples}
            table={table}
            lapDistanceM={geometry.lapDistanceM}
            exaggeration={exaggeration}
            tickAtMs={race.tickAtMs}
            snapToken={race.snapToken}
          />
          {ahead.riderId && (
            <G>
              <SvgText
                x={gapAnchor.x}
                y={gapAnchor.y - 14}
                fill={HUD.text}
                fontFamily={HUD_MONO}
                fontSize={11}
                textAnchor="middle"
              >
                {`+${gapSeconds(ahead.gapM, player.speedMps).toFixed(1)}s`}
              </SvgText>
            </G>
          )}
        </RaceMap>

        <View style={styles.hud} pointerEvents="box-none">
          <RaceHud
            lap={lap}
            laps={RACE_LAPS}
            position={position}
            fieldSize={RIDER_IDS.length}
            watts={player.watts}
            speedKph={player.speedMps * 3.6}
            gradePct={player.gradePct}
            shelter={player.shelter}
          />
        </View>
      </View>

      <View style={[styles.controls, { paddingBottom: insets.bottom + 8 }]}>
        <RaceDevControls
          running={race.running}
          exaggeration={exaggeration}
          onToggleRunning={race.toggleRunning}
          onLateTick={race.injectLateTick}
          onDroppedTick={race.injectDroppedTick}
          onJump={race.injectJump}
          onExaggeration={setExaggeration}
        />
        <Text style={styles.exit} onPress={() => router.back()}>
          leave
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg },
  map: { position: "relative" },
  hud: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 20, paddingTop: 8 },
  controls: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  exit: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
    letterSpacing: 2,
  },
});
```

- [ ] **Step 5: Add the way in**

In `app/(tabs)/rideHub.tsx`, add the card after the **Courses** card, inside
the `ScrollView`:

```tsx
        {__DEV__ && (
          <RideCard
            title="Race (prototype)"
            blurb="Canned crit on The Block. No trainer, no physics."
            onPress={() => router.push("/raceProto")}
          />
        )}
```

No new imports are needed — `RideCard` and `router` are already in scope.

- [ ] **Step 6: Run the full suite and the type check**

Run: `npm test && npm run typecheck`
Expected: PASS, no type errors. `app/__tests__/` has hub tests; if one asserts
an exact card count it will need the `__DEV__` card accounted for.

- [ ] **Step 7: Run it on a device and look at it**

Run: `npx expo run:ios`

**Not Expo Go** — the app needs a development build. Bluetooth is not involved
here, so the iOS Simulator is fine for this screen.

Open Ride → Race (prototype), and answer the questions the ticket asked:

1. Does a 1 s glide read as motion, or as a slideshow?
2. Press **late**, then **drop**. Does a dot ever slide backwards or lurch?
3. Press **jump**, then background and foreground the app. Do the dots land
   rather than sliding across the lap?
4. At ×1, is the pack a legible group or an unreadable smear? Compare ×2 and ×4.
5. Does the gap figure stay readable as it crosses the track line?
6. Does the grade colouring warn you about the wall before you reach it?
7. Did you ever want a braking prompt? If so, write it on issue #10 — do not
   add one here.

- [ ] **Step 8: Commit**

```bash
git add components/race/prototype/useCannedRace.ts \
        components/race/prototype/RaceHud.tsx \
        components/race/prototype/RaceDevControls.tsx \
        app/raceProto.tsx app/\(tabs\)/rideHub.tsx
git commit -m "feat: assemble the race screen prototype behind a dev route"
```

- [ ] **Step 9: Report findings on the issue**

```bash
gh issue comment 15 --body "<what the seven questions above answered>"
```

The findings are the deliverable. The screen is scaffolding.

---

## Self-Review

**Spec coverage.** Every section of the spec maps to a task: `tracks/` types
and The Block (1), `trackPolyline` (1), `validateTrack` (2), distance lookups
(3), viewport fitting (4), the gap (5), the canned feed and its faults (6, 9),
the drawn track and corner marks (7), dots and interpolation (8), the HUD and
the screen (9). The glossary lands in Task 1, in the same commit as the terms.

**Deviations from the spec, deliberate:**

- The authored shape uses `slug`, not `id`, matching the prototype sheet
  verbatim.
- `screenPointTable` is new. The spec did not anticipate that a Reanimated
  worklet cannot call into `tracks/geometry`; pre-projecting the lap is what
  keeps that module free of Reanimated syntax.
- The canned feed gets a test, against the spec's "the feed carries no tests".
  A set-piece that silently is not there costs a whole device session, and the
  assertions are cheap.
- Corner grades on The Block are all `0`. The spec's test sketch said
  `gradeAtDistance` reads −5 in the tightest corner; it is the 150 m
  **approach** to T1 that is at −5%, and T1 itself is flat. Task 3 tests both.
