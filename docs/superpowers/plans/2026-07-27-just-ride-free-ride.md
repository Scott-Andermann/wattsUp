# Just Ride — Free Ride Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an unstructured "free ride" mode, launched from the Just Ride tab, with no intervals, no ERG, and a full power ring coloured by intensity instead of filled against a target.

**Architecture:** A free ride gets its own small reducer (`freeRideReducer`) and session hook (`useFreeRideSession`) rather than a mode flag on `rideReducer`, because it has no `Stage` for the landmark walk, zone accounting, shortfall detector or effort-set finalizer to operate on. It reuses the pieces that are genuinely shared — the effort budget, the ride clock, and presentational HUD components extracted from `app/ride.tsx` along the way. Persistence reuses the existing `RideCommit` payload with a new `freeRide` flag that excludes these rides from the capacity model.

**Tech Stack:** React Native + Expo Router (file-based routing), TypeScript, Jest (`jest-expo` preset) with `@testing-library/react-native`, `react-native-svg`, Firestore via `@react-native-firebase`.

**Spec:** `docs/superpowers/specs/2026-07-27-just-ride-free-ride-design.md`

## Global Constraints

- Path alias: `@/` maps to the repo root. Always import via `@/`, never relative paths across directories.
- Colour scale: fully cool at or below `0.5 ×` FTP, yellow exactly at FTP, fully hot at or above `1.5 ×` FTP. Hues `210°` → `48°` → `8°`. Fixed saturation `0.9`, lightness `0.53`.
- Free ride persists `workoutName: 'Just Ride'`, `workoutSignature: 'free'`, `endReason: 'completed'`.
- A free ride counts toward the profile ride tally at `elapsedSec >= 300` — riding seconds, excluding paused time.
- HUD styling uses `HUD` and `HUD_MONO` from `@/constants/hud`. No hardcoded colours except where an existing file already does so.
- Run tests with `npx jest --watchman=false <path>`. Run the full suite with `npm test`. Typecheck with `npm run typecheck`.
- The baseline is green: 30 suites, 306 tests, clean typecheck. Every task must leave it green.
- Do not change the behaviour of the workout ride. Extractions must be behaviour-preserving.

## File Structure

**Created:**

| File | Responsibility |
| --- | --- |
| `game/intensityColor.ts` | Power → hue → hex, and `zoneLabel`. Pure. |
| `game/freeRideReducer.ts` | Free-ride state machine. Pure. |
| `game/freeRideCommit.ts` | `FreeRideState` → `RideCommit`. Pure. |
| `hooks/useRideClock.ts` | Fixed-interval ride clock, extracted from `useRideSession`. |
| `hooks/useFreshTick.ts` | Staleness-gated trainer reading, extracted from `ride.tsx`. |
| `hooks/useFreeRideSession.ts` | Wires reducer + clock + commit lifecycle. |
| `components/ride/TrainerStatus.tsx` | Connection dot + device label + `statusColor`. |
| `components/ride/Tile.tsx` | The label / value / sub HUD tile. |
| `components/ride/MetricTiles.tsx` | The cadence + speed row. |
| `components/ride/SummaryStats.tsx` | The `Stat` tile shared by both summaries. |
| `components/ride/ConfirmExit.tsx` | Plain end-ride confirm sheet. |
| `components/ride/FreeRideSummary.tsx` | Post-free-ride summary. |
| `app/freeRide.tsx` | The free-ride HUD screen. |

**Modified:**

| File | Change |
| --- | --- |
| `game/rideCommit.ts` | `RideCommit` gains `freeRide: boolean`. |
| `game/capacity.ts` | `RideOutcome` gains `freeRide?`; `estimateCapacity` filters them out. |
| `services/effortRecords.ts` | `commitRideOutcome` writes `freeRide`. |
| `components/ride/PowerRing.tsx` | `target` prop becomes a `scale` discriminated union. |
| `components/ride/RideSummary.tsx` | Uses the extracted `Stat`. |
| `hooks/useRideSession.ts` | Uses `useRideClock`. |
| `hooks/useStartRideGate.ts` | `requestRide` takes a destination. |
| `app/ride.tsx` | Uses the extracted hooks and components. |
| `app/_layout.tsx` | Registers the `freeRide` route. |
| `app/(tabs)/justRide.tsx` | Stub becomes the launcher. |
| `app/(tabs)/index.tsx` | Just Ride button routes to `/freeRide`. |
| `app/ride-detail.tsx` | Hides crack fields for free rides. |

---

### Task 1: Intensity colour scale

The ring's colour rule, as a pure module so it can be asserted exactly without rendering. `zoneLabel` moves here from `app/ride.tsx` — both answer "what does this wattage mean against FTP".

**Files:**
- Create: `game/intensityColor.ts`
- Test: `game/__tests__/intensityColor-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `intensityHue(watts: number, ftp: number): number`, `intensityColor(watts: number, ftp: number): string` (returns lowercase hex, e.g. `'#f3c81b'`), `zoneLabel(watts: number, ftp: number): string`, and the constants `COOL_RATIO = 0.5`, `HOT_RATIO = 1.5`, `COOL_HUE = 210`, `FTP_HUE = 48`, `HOT_HUE = 8`.

- [x] **Step 1: Write the failing test**

Create `game/__tests__/intensityColor-test.ts`:

```ts
import {
  COOL_HUE,
  COOL_RATIO,
  FTP_HUE,
  HOT_HUE,
  HOT_RATIO,
  intensityColor,
  intensityHue,
  zoneLabel,
} from "@/game/intensityColor";

const FTP = 250;

describe("intensityHue", () => {
  it("is yellow exactly at FTP", () => {
    expect(intensityHue(FTP, FTP)).toBe(FTP_HUE);
  });

  it("clamps to cool at or below half FTP", () => {
    expect(intensityHue(FTP * COOL_RATIO, FTP)).toBe(COOL_HUE);
    expect(intensityHue(0, FTP)).toBe(COOL_HUE);
  });

  it("clamps to hot at or above 1.5x FTP", () => {
    expect(intensityHue(FTP * HOT_RATIO, FTP)).toBe(HOT_HUE);
    expect(intensityHue(FTP * 4, FTP)).toBe(HOT_HUE);
  });

  it("falls monotonically across the whole range", () => {
    const hues = [0, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6].map((r) =>
      intensityHue(FTP * r, FTP)
    );
    for (let i = 1; i < hues.length; i++) {
      expect(hues[i]).toBeLessThanOrEqual(hues[i - 1]);
    }
  });

  it("treats a zero or negative FTP as 1W rather than dividing by zero", () => {
    expect(Number.isFinite(intensityHue(200, 0))).toBe(true);
    expect(intensityHue(200, 0)).toBe(HOT_HUE);
  });
});

describe("intensityColor", () => {
  it("renders the FTP hue as the HUD accent yellow", () => {
    expect(intensityColor(FTP, FTP)).toBe("#f3c81b");
  });

  it("renders the cool end blue and the hot end red", () => {
    expect(intensityColor(0, FTP)).toBe("#1b87f3");
    expect(intensityColor(FTP * 2, FTP)).toBe("#f3381b");
  });

  it("always returns a six-digit hex string", () => {
    for (const ratio of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]) {
      expect(intensityColor(FTP * ratio, FTP)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("zoneLabel", () => {
  it("names each zone at its boundary", () => {
    expect(zoneLabel(FTP * 0.5, FTP)).toBe("Endurance");
    expect(zoneLabel(FTP * 0.55, FTP)).toBe("Tempo");
    expect(zoneLabel(FTP * 0.75, FTP)).toBe("Threshold");
    expect(zoneLabel(FTP * 0.9, FTP)).toBe("VO2");
    expect(zoneLabel(FTP * 1.05, FTP)).toBe("Anaerobic");
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false game/__tests__/intensityColor-test.ts`
Expected: FAIL — `Cannot find module '@/game/intensityColor'`.

- [x] **Step 3: Write the implementation**

Create `game/intensityColor.ts`:

```ts
/**
 * The free ride's power ring carries intensity in its colour rather than in how
 * far an arc has filled, because a free ride has no target to fill toward.
 *
 * Interpolation is over hue, not RGB. Blue to yellow in RGB passes through a
 * muddy olive-grey at the midpoint — which is exactly where FTP sits. Hue runs
 * blue -> cyan -> green -> yellow -> orange -> red, which is the ramp intended.
 */

/** At or below this fraction of FTP the ring is fully cool. */
export const COOL_RATIO = 0.5;
/** At or above this fraction of FTP the ring is fully hot. */
export const HOT_RATIO = 1.5;

export const COOL_HUE = 210;
/** Lands on HUD.accent (#F5C518) at the saturation and lightness below. */
export const FTP_HUE = 48;
export const HOT_HUE = 8;

const SATURATION = 0.9;
const LIGHTNESS = 0.53;

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/**
 * Hue in degrees for a power reading. Two segments rather than one, so yellow
 * lands exactly on FTP instead of somewhere in the greens.
 */
export function intensityHue(watts: number, ftp: number): number {
  const ratio = watts / Math.max(ftp, 1);
  if (ratio <= COOL_RATIO) return COOL_HUE;
  if (ratio >= HOT_RATIO) return HOT_HUE;
  if (ratio <= 1) {
    return lerp(COOL_HUE, FTP_HUE, (ratio - COOL_RATIO) / (1 - COOL_RATIO));
  }
  return lerp(FTP_HUE, HOT_HUE, (ratio - 1) / (HOT_RATIO - 1));
}

/** Converted here rather than emitting `hsl()`, so nothing downstream depends
 * on react-native-svg's colour parsing and the output is exactly assertable. */
function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];

  const channel = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

export function intensityColor(watts: number, ftp: number): string {
  return hslToHex(intensityHue(watts, ftp), SATURATION, LIGHTNESS);
}

/** Coarse zone name for the power currently being held, relative to FTP. */
export function zoneLabel(watts: number, ftp: number): string {
  const pct = watts / Math.max(ftp, 1);
  if (pct < 0.55) return "Endurance";
  if (pct < 0.75) return "Tempo";
  if (pct < 0.9) return "Threshold";
  if (pct < 1.05) return "VO2";
  return "Anaerobic";
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false game/__tests__/intensityColor-test.ts`
Expected: PASS, 9 tests.

- [x] **Step 5: Commit**

```bash
git add game/intensityColor.ts game/__tests__/intensityColor-test.ts
git commit -m "feat: add intensity colour scale for the free ride ring"
```

---

### Task 2: Free-ride reducer

**Files:**
- Create: `game/freeRideReducer.ts`
- Test: `game/__tests__/freeRideReducer-test.ts`

**Interfaces:**
- Consumes: `initBudget`, `updateBudget`, `EffortBudgetConfig`, `EffortBudgetState` from `@/game/effortBudget`.
- Produces: `FreeRideState`, `FreeRideAction`, `initFreeRideState(config: EffortBudgetConfig): FreeRideState`, `freeRideReducer(state: FreeRideState, action: FreeRideAction): FreeRideState`, `freeRideAvgWatts(state: FreeRideState): number`.

- [x] **Step 1: Write the failing test**

Create `game/__tests__/freeRideReducer-test.ts`:

```ts
import { defaultBudgetConfig } from "@/game/effortBudget";
import {
  freeRideAvgWatts,
  freeRideReducer,
  initFreeRideState,
  type FreeRideState,
} from "@/game/freeRideReducer";

const FTP = 250;

const start = (): FreeRideState => initFreeRideState(defaultBudgetConfig(FTP));

/** Drive `seconds` at a constant power, 1 Hz. */
const ride = (
  state: FreeRideState,
  watts: number,
  seconds: number
): FreeRideState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = freeRideReducer(next, { type: "tick", watts, dt: 1 });
  }
  return next;
};

describe("freeRideReducer", () => {
  it("accumulates riding time and the power average", () => {
    const state = ride(start(), 200, 60);
    expect(state.elapsedSec).toBe(60);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("weights the average by dt rather than by tick count", () => {
    let state = freeRideReducer(start(), { type: "tick", watts: 100, dt: 1 });
    state = freeRideReducer(state, { type: "tick", watts: 300, dt: 3 });
    expect(state.elapsedSec).toBe(4);
    // (100*1 + 300*3) / 4 = 250
    expect(freeRideAvgWatts(state)).toBe(250);
  });

  it("keeps the max as a high-water mark through a later easy stretch", () => {
    const state = ride(ride(start(), 600, 5), 120, 60);
    expect(state.maxWatts).toBe(600);
  });

  it("burns effort above FTP", () => {
    const state = ride(start(), FTP + 100, 30);
    expect(state.effort.burnedJ).toBeCloseTo(3000);
    expect(state.effort.peakBurnedJ).toBeCloseTo(3000);
  });

  it("sends paused ticks to pausedSec without diluting the average", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "pause" });
    state = ride(state, 0, 120);

    expect(state.paused).toBe(true);
    expect(state.pausedSec).toBe(120);
    expect(state.elapsedSec).toBe(60);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("resumes accumulating after a pause", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "pause" });
    state = ride(state, 0, 30);
    state = freeRideReducer(state, { type: "resume" });
    state = ride(state, 200, 60);

    expect(state.paused).toBe(false);
    expect(state.elapsedSec).toBe(120);
    expect(state.pausedSec).toBe(30);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("ignores every tick once ended", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "end" });
    const ended = state;
    state = ride(state, 400, 60);

    expect(state).toBe(ended);
    expect(state.elapsedSec).toBe(60);
  });

  it("clears pause when the ride ends", () => {
    let state = freeRideReducer(start(), { type: "pause" });
    state = freeRideReducer(state, { type: "end" });
    expect(state.status).toBe("ended");
    expect(state.paused).toBe(false);
  });

  it("reports a zero average before any riding", () => {
    expect(freeRideAvgWatts(start())).toBe(0);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false game/__tests__/freeRideReducer-test.ts`
Expected: FAIL — `Cannot find module '@/game/freeRideReducer'`.

- [x] **Step 3: Write the implementation**

Create `game/freeRideReducer.ts`:

```ts
import {
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";

/**
 * A ride with no plan. Deliberately much smaller than `RideState`: with no
 * targets there is nothing for landmarks, zone accounting, the shortfall
 * detector or effort sets to measure against, so none of them exist here.
 */
export interface FreeRideState {
  config: EffortBudgetConfig;
  /** Riding seconds. Paused time is tracked separately and never counted here. */
  elapsedSec: number;
  pausedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
  maxWatts: number;
  effort: EffortBudgetState;
  paused: boolean;
  status: "active" | "ended";
}

export type FreeRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

export function initFreeRideState(config: EffortBudgetConfig): FreeRideState {
  return {
    config,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    paused: false,
    status: "active",
  };
}

export function freeRideReducer(
  state: FreeRideState,
  action: FreeRideAction
): FreeRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;

      // Paused time is real time but not ride time: crediting it would dilute
      // the average with a stretch the rider was not pedalling through.
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
      };
    }

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      return { ...state, paused: false };

    case "end":
      if (state.status === "ended") return state;
      return { ...state, status: "ended", paused: false };

    default:
      return state;
  }
}

export function freeRideAvgWatts(state: FreeRideState): number {
  return state.elapsedSec > 0
    ? Math.round(state.wattSum / state.elapsedSec)
    : 0;
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false game/__tests__/freeRideReducer-test.ts`
Expected: PASS, 9 tests.

- [x] **Step 5: Commit**

```bash
git add game/freeRideReducer.ts game/__tests__/freeRideReducer-test.ts
git commit -m "feat: add free ride reducer"
```

---

### Task 3: Free-ride commit payload

`RideCommit` gains a required `freeRide` flag so every producer must state which kind of ride it built. `buildRideCommit` sets `false`; the new `buildFreeRideCommit` sets `true`.

**Files:**
- Modify: `game/rideCommit.ts`
- Create: `game/freeRideCommit.ts`
- Test: `game/__tests__/freeRideCommit-test.ts`

**Interfaces:**
- Consumes: `FreeRideState` from Task 2; `RideCommit`, `BuildRideCommitOptions` from `@/game/rideCommit`.
- Produces: `buildFreeRideCommit(state: FreeRideState, options: BuildRideCommitOptions): RideCommit`, `FREE_RIDE_NAME = 'Just Ride'`, `FREE_RIDE_SIGNATURE = 'free'`, `MIN_COUNTED_FREE_RIDE_SEC = 300`. `RideCommit` now carries `freeRide: boolean`.

- [x] **Step 1: Write the failing test**

Create `game/__tests__/freeRideCommit-test.ts`:

```ts
import { defaultBudgetConfig } from "@/game/effortBudget";
import {
  buildFreeRideCommit,
  FREE_RIDE_NAME,
  FREE_RIDE_SIGNATURE,
  MIN_COUNTED_FREE_RIDE_SEC,
} from "@/game/freeRideCommit";
import {
  freeRideReducer,
  initFreeRideState,
  type FreeRideState,
} from "@/game/freeRideReducer";

const FTP = 250;
const NOW = 1_700_000_000_000;
const options = { rideId: "free-1", ftpAtRide: FTP, endedAtMs: NOW };

const ride = (watts: number, seconds: number): FreeRideState => {
  let state = initFreeRideState(defaultBudgetConfig(FTP));
  for (let i = 0; i < seconds; i++) {
    state = freeRideReducer(state, { type: "tick", watts, dt: 1 });
  }
  return freeRideReducer(state, { type: "end" });
};

describe("buildFreeRideCommit", () => {
  it("labels the ride so History can name it", () => {
    const commit = buildFreeRideCommit(ride(200, 600), options);
    expect(commit.freeRide).toBe(true);
    expect(commit.workoutName).toBe(FREE_RIDE_NAME);
    expect(commit.workoutSignature).toBe(FREE_RIDE_SIGNATURE);
  });

  it("reports a completed ride, because ending one is not abandoning it", () => {
    const commit = buildFreeRideCommit(ride(200, 600), options);
    expect(commit.endReason).toBe("completed");
  });

  it("never cracks, because there is no target to fall short of", () => {
    const commit = buildFreeRideCommit(ride(50, 600), options);
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.crackAtElapsedSec).toBeNull();
  });

  it("writes no effort records", () => {
    expect(buildFreeRideCommit(ride(400, 600), options).records).toEqual([]);
  });

  it("carries the burn totals and ride identity", () => {
    const commit = buildFreeRideCommit(ride(FTP + 100, 60), options);
    expect(commit.rideId).toBe("free-1");
    expect(commit.ftpAtRide).toBe(FTP);
    expect(commit.endedAtMs).toBe(NOW);
    expect(commit.totalBurnJ).toBeGreaterThan(0);
    expect(commit.peakBurnJ).toBeGreaterThanOrEqual(commit.totalBurnJ);
  });

  it("does not count toward the tally one second short of the threshold", () => {
    const commit = buildFreeRideCommit(
      ride(200, MIN_COUNTED_FREE_RIDE_SEC - 1),
      options
    );
    expect(commit.elapsedSec).toBe(MIN_COUNTED_FREE_RIDE_SEC - 1);
    expect(commit.countsAsCompletedRide).toBe(false);
  });

  it("counts toward the tally exactly at the threshold", () => {
    const commit = buildFreeRideCommit(
      ride(200, MIN_COUNTED_FREE_RIDE_SEC),
      options
    );
    expect(commit.countsAsCompletedRide).toBe(true);
  });

  it("excludes paused time from the threshold", () => {
    let state = initFreeRideState(defaultBudgetConfig(FTP));
    for (let i = 0; i < 120; i++) {
      state = freeRideReducer(state, { type: "tick", watts: 200, dt: 1 });
    }
    state = freeRideReducer(state, { type: "pause" });
    for (let i = 0; i < 600; i++) {
      state = freeRideReducer(state, { type: "tick", watts: 0, dt: 1 });
    }
    state = freeRideReducer(state, { type: "end" });

    const commit = buildFreeRideCommit(state, options);
    expect(commit.elapsedSec).toBe(120);
    expect(commit.pausedSec).toBe(600);
    expect(commit.countsAsCompletedRide).toBe(false);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false game/__tests__/freeRideCommit-test.ts`
Expected: FAIL — `Cannot find module '@/game/freeRideCommit'`.

- [x] **Step 3: Add the flag to `RideCommit`**

In `game/rideCommit.ts`, add the field to the interface, immediately after `countsAsCompletedRide`:

```ts
  countsAsCompletedRide: boolean;
  /** True for an unstructured ride: no plan, no targets, no effort records. */
  freeRide: boolean;
```

And in the object returned by `buildRideCommit`, after `countsAsCompletedRide`:

```ts
    countsAsCompletedRide: endReason === "completed",
    freeRide: false,
```

Also update the `countsAsCompletedRide` doc. Replace the existing comment above `commitRideRecords` usage by adding this line directly above the field in the interface:

```ts
  /** Whether this ride counts toward the rider's ride tally. */
  countsAsCompletedRide: boolean;
```

- [x] **Step 4: Write the free-ride builder**

Create `game/freeRideCommit.ts`:

```ts
import type { FreeRideState } from "@/game/freeRideReducer";
import type { BuildRideCommitOptions, RideCommit } from "@/game/rideCommit";

/** What History shows as the row's primary label. */
export const FREE_RIDE_NAME = "Just Ride";

/** There is no structure to hash, so every free ride shares one sentinel. */
export const FREE_RIDE_SIGNATURE = "free";

/** Riding seconds a free ride must reach before it counts toward the tally. */
export const MIN_COUNTED_FREE_RIDE_SEC = 300;

/**
 * Flatten a finished free ride into the same payload the workout path
 * produces, so the persistence layer needs no free-ride branch of its own.
 *
 * `cracked` is hardcoded false rather than detected: the shortfall detector
 * measures against an interval's target, and a free ride has none. That is
 * also why `freeRide` exists — the capacity model must not read this as a
 * survived burn (see `estimateCapacity`).
 */
export function buildFreeRideCommit(
  state: FreeRideState,
  options: BuildRideCommitOptions
): RideCommit {
  return {
    rideId: options.rideId,
    workoutSignature: FREE_RIDE_SIGNATURE,
    workoutName: FREE_RIDE_NAME,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    // A free ride the rider ends is finished, not abandoned.
    endReason: "completed",
    records: [],
    countsAsCompletedRide: state.elapsedSec >= MIN_COUNTED_FREE_RIDE_SEC,
    freeRide: true,
  };
}
```

- [x] **Step 5: Run tests and typecheck**

Run: `npx jest --watchman=false game/__tests__/freeRideCommit-test.ts game/__tests__/rideCommit-test.ts`
Expected: PASS — 8 new tests, and the existing `rideCommit` suite still green.

Run: `npm run typecheck`
Expected: one error — the `const commit: RideCommit` fixture at `services/__tests__/effortRecords-test.ts:85` is now missing `freeRide`. Add `freeRide: false` to that literal and re-run; expect no output.

- [x] **Step 6: Commit**

```bash
git add game/rideCommit.ts game/freeRideCommit.ts game/__tests__/freeRideCommit-test.ts
git commit -m "feat: build a ride commit payload for free rides"
```

---

### Task 4: Keep free rides out of the capacity model

A free ride always reports `cracked: false`, including the one where the rider blew up and soft-pedalled home. `estimateCapacity` reads non-cracked rides as a survived-burn lower bound, so it must not see them.

**Files:**
- Modify: `game/capacity.ts:1-10` (the `RideOutcome` interface), `game/capacity.ts:57-58` (the window filter)
- Modify: `services/effortRecords.ts` (`commitRideOutcome` payload)
- Test: `game/__tests__/capacity-test.ts`, `services/__tests__/effortRecords-test.ts`

**Interfaces:**
- Consumes: `RideCommit.freeRide` from Task 3.
- Produces: `RideOutcome.freeRide?: boolean`; `StoredRideOutcome` inherits it.

- [x] **Step 1: Write the failing capacity tests**

Append to `game/__tests__/capacity-test.ts`, inside the file's top level:

```ts
describe("estimateCapacity with free rides", () => {
  const base = {
    endedAtMs: 1_000_000,
    ftpAtRide: 250,
    cracked: false,
    burnAtCrackJ: null,
    endReason: "completed" as const,
  };

  it("ignores a free ride when setting the survived-burn lower bound", () => {
    const estimate = estimateCapacity(
      [
        { ...base, rideId: "workout", totalBurnJ: 20_000 },
        { ...base, rideId: "free", totalBurnJ: 90_000, freeRide: true },
      ],
      base.endedAtMs
    );

    expect(estimate.lowerJ).toBe(20_000);
  });

  it("does not count a free ride as a sample", () => {
    const estimate = estimateCapacity(
      [{ ...base, rideId: "free", totalBurnJ: 90_000, freeRide: true }],
      base.endedAtMs
    );

    expect(estimate.sampleCount).toBe(0);
    expect(estimate.lowerJ).toBeNull();
  });

  it("still counts an outcome stored before the flag existed", () => {
    const estimate = estimateCapacity(
      [{ ...base, rideId: "legacy", totalBurnJ: 30_000 }],
      base.endedAtMs
    );

    expect(estimate.sampleCount).toBe(1);
    expect(estimate.lowerJ).toBe(30_000);
  });
});
```

If `estimateCapacity` is not already imported at the top of that file, add it to the existing import from `@/game/capacity`.

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false game/__tests__/capacity-test.ts`
Expected: FAIL — the first two tests, because free rides are still counted (`lowerJ` is `90000`, `sampleCount` is `1`). It may also fail to compile on the unknown `freeRide` property.

- [x] **Step 3: Add the field and the filter**

In `game/capacity.ts`, add to the `RideOutcome` interface:

```ts
export interface RideOutcome {
  rideId: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  endReason: "completed" | "abandoned";
  /**
   * Optional so documents written before free ride existed still count.
   * Free rides are excluded entirely: with no target there is no shortfall to
   * detect, so `cracked` is structurally false even for a ride the rider blew
   * up on — which would inflate the survived-burn lower bound.
   */
  freeRide?: boolean;
}
```

And change the window filter in `estimateCapacity`:

```ts
  const inWindow = outcomes.filter((o) => !o.freeRide && o.endedAtMs >= cutoff);
```

- [x] **Step 4: Run the capacity tests**

Run: `npx jest --watchman=false game/__tests__/capacity-test.ts`
Expected: PASS — the whole suite, including the three new tests.

- [x] **Step 5: Write the failing persistence test**

`services/__tests__/effortRecords-test.ts` already has a module-level `const commit: RideCommit` fixture and a `setCalls` array captured from the firestore mock. Add to the existing `describe('commitRideOutcome', ...)` block:

```ts
  it('writes the free ride flag through to the document', async () => {
    await commitRideOutcome({
      ...commit,
      freeRide: true,
      workoutName: 'Just Ride',
    });

    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written!.data.freeRide).toBe(true);
    expect(written!.data.workoutName).toBe('Just Ride');
  });
```

- [x] **Step 6: Run test to verify it fails**

Run: `npx jest --watchman=false services/__tests__/effortRecords-test.ts`
Expected: FAIL — `expect(received).toBe(true)`, received `undefined`.

- [x] **Step 7: Write the flag in `commitRideOutcome`**

In `services/effortRecords.ts`, add to the `payload` object in `commitRideOutcome`, after `endReason`:

```ts
    endReason: commit.endReason,
    freeRide: commit.freeRide,
```

- [x] **Step 8: Run tests to verify they pass**

Run: `npx jest --watchman=false services/__tests__/effortRecords-test.ts game/__tests__/capacity-test.ts`
Expected: PASS, both suites.

- [x] **Step 9: Commit**

```bash
git add game/capacity.ts services/effortRecords.ts game/__tests__/capacity-test.ts services/__tests__/effortRecords-test.ts
git commit -m "feat: exclude free rides from the capacity model"
```

---

### Task 5: Extract the ride clock

Both sessions need the same thing: hold the last trainer sample in a ref, fire a one-second wall-clock interval, resolve `dt` and watts, stop when the ride ends. Currently inline at `hooks/useRideSession.ts:161-190`.

**Files:**
- Create: `hooks/useRideClock.ts`
- Modify: `hooks/useRideSession.ts:161-190`
- Test: `hooks/__tests__/useRideClock-test.ts`

**Interfaces:**
- Consumes: `resolveTickDt`, `resolveTickWatts`, `TimestampedSample` from `@/game/rideClock`; `SensorTick` from `@/services/sensors/types`.
- Produces: `useRideClock(lastTick: SensorTick | null, active: boolean, onTick: (watts: number, dt: number) => void): void`.

- [x] **Step 1: Write the failing test**

Create `hooks/__tests__/useRideClock-test.ts`:

```ts
import { act, renderHook } from "@testing-library/react-native";

import { useRideClock } from "@/hooks/useRideClock";
import type { SensorTick } from "@/services/sensors/types";

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useRideClock", () => {
  it("fires once per second with the last sample's watts", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), true, onTick));

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });

    expect(onTick).toHaveBeenCalledTimes(3);
    expect(onTick).toHaveBeenLastCalledWith(220, 1);
  });

  it("credits zero watts once the sample has gone stale", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), true, onTick));

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });

    expect(onTick).toHaveBeenLastCalledWith(0, 1);
  });

  it("does not tick when inactive", async () => {
    const onTick = jest.fn();
    await renderHook(() => useRideClock(tick(220), false, onTick));

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(onTick).not.toHaveBeenCalled();
  });

  it("keeps ticking when the callback identity changes every render", async () => {
    const calls: number[] = [];
    const { rerender } = await renderHook(
      ({ n }: { n: number }) =>
        useRideClock(tick(200), true, () => calls.push(n)),
      { initialProps: { n: 1 } }
    );

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    rerender({ n: 2 });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    // Two ticks total, and the second used the latest callback — a rebuilt
    // interval would have reset the dt baseline and dropped a tick.
    expect(calls).toEqual([1, 2]);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false hooks/__tests__/useRideClock-test.ts`
Expected: FAIL — `Cannot find module '@/hooks/useRideClock'`.

- [x] **Step 3: Write the hook**

Create `hooks/useRideClock.ts`:

```ts
import { useEffect, useRef } from "react";

import {
  resolveTickDt,
  resolveTickWatts,
  type TimestampedSample,
} from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";

const TICK_INTERVAL_MS = 1000;

/**
 * Drives a ride from a fixed wall-clock interval rather than the trainer's own
 * cadence. FTMS notifications arrive when the trainer feels like it and stop
 * entirely when the rider does, so the last sample is held here and re-read on
 * a steady tick: a silent or dropped link still advances the ride at zero
 * watts instead of freezing it.
 */
export function useRideClock(
  lastTick: SensorTick | null,
  active: boolean,
  onTick: (watts: number, dt: number) => void,
): void {
  const sampleRef = useRef<TimestampedSample | null>(null);
  useEffect(() => {
    if (!lastTick) return;
    sampleRef.current = { watts: lastTick.watts, atMs: Date.now() };
  }, [lastTick]);

  // Held in a ref because callers pass an inline closure: depending on it
  // directly would tear down and rebuild the interval on every render, and the
  // rebuilt one resets its own dt baseline.
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  useEffect(() => {
    if (!active) return;

    let lastTickMs = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = resolveTickDt(lastTickMs, now);
      lastTickMs = now;
      if (dt <= 0) return;

      onTickRef.current(resolveTickWatts(sampleRef.current, now), dt);
    }, TICK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [active]);
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false hooks/__tests__/useRideClock-test.ts`
Expected: PASS, 4 tests.

- [x] **Step 5: Refactor `useRideSession` onto it**

In `hooks/useRideSession.ts`, delete the `sampleRef` effect and the `setInterval` effect (currently lines 161-190, from `const sampleRef = useRef<TimestampedSample | null>(null);` through the closing `}, [ended]);` of the interval effect) but **keep** the `const ended = state.status === 'ended';` line that sits between them. Replace with:

```ts
  const ended = state.status === 'ended';

  useRideClock(lastTick, !ended, (watts, dt) =>
    // The reducer's tick carries hr for future use; nothing consumes it yet
    // and no FTMS trainer in this app reports it.
    dispatch({ type: 'tick', watts, hr: 0, dt }),
  );
```

Add the import:

```ts
import { useRideClock } from '@/hooks/useRideClock';
```

Then remove what is now unused: the `TICK_INTERVAL_MS` const, and `resolveTickDt`, `resolveTickWatts`, `TimestampedSample` from the `@/game/rideClock` import. If nothing else in the file imports from `@/game/rideClock`, delete that import statement entirely.

- [x] **Step 6: Verify nothing regressed**

Run: `npm run typecheck`
Expected: no output.

Run: `npm test`
Expected: PASS — all suites, now 31 with the new one. No workout-ride test may fail.

- [x] **Step 7: Commit**

```bash
git add hooks/useRideClock.ts hooks/__tests__/useRideClock-test.ts hooks/useRideSession.ts
git commit -m "refactor: extract the ride clock into useRideClock"
```

---

### Task 6: Extract the stale-sample reading

A trainer that has gone quiet means zero watts, not the last number it sent. Currently inline at `app/ride.tsx:114-127`.

**Files:**
- Create: `hooks/useFreshTick.ts`
- Modify: `app/ride.tsx:114-127`
- Test: `hooks/__tests__/useFreshTick-test.ts`

**Interfaces:**
- Consumes: `SAMPLE_STALE_MS` from `@/game/rideClock`; `SensorTick` from `@/services/sensors/types`.
- Produces: `useFreshTick(lastTick: SensorTick | null): FreshTick` where `FreshTick` is `{ watts: number; cadence: number | undefined; speedKph: number | undefined; fresh: boolean }`.

- [x] **Step 1: Write the failing test**

Create `hooks/__tests__/useFreshTick-test.ts`:

```ts
import { renderHook } from "@testing-library/react-native";

import { useFreshTick } from "@/hooks/useFreshTick";
import type { SensorTick } from "@/services/sensors/types";

const sample = (watts: number): SensorTick =>
  ({ watts, cadence: 88, speedKph: 31.5 }) as SensorTick;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useFreshTick", () => {
  it("reports nothing before the trainer has sent anything", async () => {
    const { result } = await renderHook(() => useFreshTick(null));

    expect(result.current.fresh).toBe(false);
    expect(result.current.watts).toBe(0);
    expect(result.current.cadence).toBeUndefined();
    expect(result.current.speedKph).toBeUndefined();
  });

  it("passes a recent reading straight through", async () => {
    const { result } = await renderHook(() => useFreshTick(sample(240)));

    expect(result.current.fresh).toBe(true);
    expect(result.current.watts).toBe(240);
    expect(result.current.cadence).toBe(88);
    expect(result.current.speedKph).toBe(31.5);
  });

  it("drops to zero once the reading ages out", async () => {
    const tick = sample(240);
    const { result, rerender } = await renderHook(
      ({ t }: { t: SensorTick | null }) => useFreshTick(t),
      { initialProps: { t: tick } }
    );

    jest.setSystemTime(10_000);
    rerender({ t: tick });

    expect(result.current.fresh).toBe(false);
    expect(result.current.watts).toBe(0);
    expect(result.current.cadence).toBeUndefined();
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false hooks/__tests__/useFreshTick-test.ts`
Expected: FAIL — `Cannot find module '@/hooks/useFreshTick'`.

- [x] **Step 3: Write the hook**

Create `hooks/useFreshTick.ts`:

```ts
import { useEffect, useRef } from "react";

import { SAMPLE_STALE_MS } from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";

export interface FreshTick {
  watts: number;
  cadence: number | undefined;
  speedKph: number | undefined;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

/**
 * The last trainer reading, but only while it is recent. Trainers go quiet when
 * the rider stops pedalling, so a held-over number would read as still riding.
 */
export function useFreshTick(lastTick: SensorTick | null): FreshTick {
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);

  const fresh =
    lastTick != null && Date.now() - lastSampleAt.current <= SAMPLE_STALE_MS;

  return {
    watts: fresh ? lastTick!.watts : 0,
    cadence: fresh ? lastTick!.cadence : undefined,
    speedKph: fresh ? lastTick!.speedKph : undefined,
    fresh,
  };
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false hooks/__tests__/useFreshTick-test.ts`
Expected: PASS, 3 tests.

- [x] **Step 5: Use it in `app/ride.tsx`**

Delete this block (the `lastSampleAt` ref, its effect, the `fresh` const, and the three derived consts):

```ts
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);
  const fresh =
    lastTick != null && Date.now() - lastSampleAt.current <= SAMPLE_STALE_MS;

  const watts = fresh ? lastTick!.watts : 0;
  const cadence = fresh ? lastTick!.cadence : undefined;
  const speedKph = fresh ? lastTick!.speedKph : undefined;
```

Replace with:

```ts
  const { watts, cadence, speedKph } = useFreshTick(lastTick);
```

Add the import `import { useFreshTick } from "@/hooks/useFreshTick";` and remove the now-unused `SAMPLE_STALE_MS` import from `@/game/rideClock`. Leave the surrounding comment about trainers going quiet on the hook, not the screen — it now lives in `useFreshTick`.

- [x] **Step 6: Verify nothing regressed**

Run: `npm run typecheck`
Expected: no output.

Run: `npm test`
Expected: PASS, all suites.

- [x] **Step 7: Commit**

```bash
git add hooks/useFreshTick.ts hooks/__tests__/useFreshTick-test.ts app/ride.tsx
git commit -m "refactor: extract the stale-sample reading into useFreshTick"
```

---

### Task 7: Free-ride session hook

**Files:**
- Create: `hooks/useFreeRideSession.ts`
- Test: `hooks/__tests__/useFreeRideSession-test.ts`

**Interfaces:**
- Consumes: Task 2's reducer, Task 3's `buildFreeRideCommit`, Task 5's `useRideClock`; `defaultBudgetConfig`, `toMatches` from `@/game/effortBudget`; `DEFAULT_FTP` from `@/game/defaultWorkout`; `CommitStatus` from `@/hooks/useRideSession`; `commitRideOutcome`, `commitRideRecords` from `@/services/effortRecords`; `getUserProfile` from `@/services/firestore`.
- Produces: `FreeRideSession` and `useFreeRideSession(lastTick: SensorTick | null): FreeRideSession`, with `end: () => void` — no argument, unlike `useRideSession.end`.

- [x] **Step 1: Write the failing test**

Create `hooks/__tests__/useFreeRideSession-test.ts`:

```ts
import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250 }),
}));

import { useFreeRideSession } from "@/hooks/useFreeRideSession";
import type { SensorTick } from "@/services/sensors/types";

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return React.createElement(
    QueryClientProvider,
    { client },
    children,
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useFreeRideSession", () => {
  it("accumulates from the trainer feed", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });

    expect(result.current.elapsedSec).toBe(10);
    expect(result.current.avgWatts).toBe(200);
    expect(result.current.maxWatts).toBe(200);
  });

  it("holds the clock while paused", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.paused).toBe(true);
    expect(result.current.elapsedSec).toBe(5);
    expect(result.current.pausedSec).toBe(5);
  });

  it("commits once when the ride ends", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });

    expect(result.current.ended).toBe(true);
    expect(mockCommitRecords).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome.mock.calls[0][0].freeRide).toBe(true);
  });

  it("reports a commit failure and can retry it", async () => {
    mockCommitRecords.mockRejectedValueOnce(new Error("offline"));

    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });

    await act(async () => {
      result.current.end();
    });

    expect(result.current.commitStatus).toBe("error");
    expect(result.current.commitError).toBe("offline");

    await act(async () => {
      result.current.retryCommit();
    });

    expect(result.current.commitStatus).toBe("saved");
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false hooks/__tests__/useFreeRideSession-test.ts`
Expected: FAIL — `Cannot find module '@/hooks/useFreeRideSession'`.

- [x] **Step 3: Write the hook**

Create `hooks/useFreeRideSession.ts`:

```ts
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { DEFAULT_FTP } from '@/game/defaultWorkout';
import { defaultBudgetConfig, toMatches } from '@/game/effortBudget';
import { buildFreeRideCommit } from '@/game/freeRideCommit';
import {
  freeRideAvgWatts,
  freeRideReducer,
  initFreeRideState,
  type FreeRideState,
} from '@/game/freeRideReducer';
import { useRideClock } from '@/hooks/useRideClock';
import type { CommitStatus } from '@/hooks/useRideSession';
import { commitRideOutcome, commitRideRecords } from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import type { SensorTick } from '@/services/sensors/types';

export interface FreeRideSession {
  state: FreeRideState;
  ftp: number;
  elapsedSec: number;
  pausedSec: number;
  avgWatts: number;
  maxWatts: number;
  matchesBurned: number;
  paused: boolean;
  ended: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  pause: () => void;
  resume: () => void;
  /**
   * Takes no reason, unlike `useRideSession.end`. That answer only exists to
   * set or clear a crack latch, and a free ride has none.
   */
  end: () => void;
  retryCommit: () => void;
}

/**
 * Runs an unstructured ride off the live trainer feed. Same clock and same
 * effort budget as a workout ride; none of the plan.
 */
export function useFreeRideSession(
  lastTick: SensorTick | null,
): FreeRideSession {
  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const ftp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;

  // Frozen at first render, as the workout path freezes its own config: a late
  // profile fetch must not re-scale a burn total that is already accumulating.
  const [state, dispatch] = useReducer(freeRideReducer, null, () =>
    initFreeRideState(defaultBudgetConfig(ftp)),
  );

  const ended = state.status === 'ended';

  useRideClock(lastTick, !ended, (watts, dt) =>
    dispatch({ type: 'tick', watts, dt }),
  );

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const end = useCallback(() => dispatch({ type: 'end' }), []);

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const rideId = useRef(
    `free-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  // `stateRef` keeps the commit effect off `state`, which changes every tick.
  const stateRef = useRef(state);
  stateRef.current = state;
  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    const payload = buildFreeRideCommit(stateRef.current, {
      rideId,
      ftpAtRide: ftp,
      endedAtMs: Date.now(),
    });

    try {
      await commitRideRecords(payload);
      await commitRideOutcome(payload);
      setCommitStatus('saved');
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
    }
  }, [ftp, rideId]);

  useEffect(() => {
    if (!ended || committed.current) return;
    committed.current = true;
    commit();
  }, [ended, commit]);

  const retryCommit = useCallback(() => {
    if (commitStatus === 'saving') return;
    commit();
  }, [commit, commitStatus]);

  return {
    state,
    ftp,
    elapsedSec: state.elapsedSec,
    pausedSec: state.pausedSec,
    avgWatts: freeRideAvgWatts(state),
    maxWatts: Math.round(state.maxWatts),
    matchesBurned: toMatches(state.effort.burnedJ, state.config),
    paused: state.paused,
    ended,
    commitStatus,
    commitError,
    pause,
    resume,
    end,
    retryCommit,
  };
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false hooks/__tests__/useFreeRideSession-test.ts`
Expected: PASS, 4 tests.

- [x] **Step 5: Commit**

```bash
git add hooks/useFreeRideSession.ts hooks/__tests__/useFreeRideSession-test.ts
git commit -m "feat: add free ride session hook"
```

---

### Task 8: Intensity mode on the power ring

**Files:**
- Modify: `components/ride/PowerRing.tsx`
- Modify: `app/ride.tsx` (the one `<PowerRing />` call site)
- Test: `components/ride/__tests__/PowerRing-test.tsx`

**Interfaces:**
- Consumes: `intensityColor`, `zoneLabel` from Task 1.
- Produces: `PowerRingScale = { kind: 'target'; target: number } | { kind: 'intensity'; ftp: number }`; `PowerRing` props become `{ watts: number; scale: PowerRingScale; live?: boolean }`.

- [x] **Step 1: Write the failing test**

Create `components/ride/__tests__/PowerRing-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { PowerRing } from "@/components/ride/PowerRing";
import { intensityColor } from "@/game/intensityColor";

describe("PowerRing", () => {
  it("shows the target beneath the number in target mode", async () => {
    const view = await render(
      <PowerRing watts={210} scale={{ kind: "target", target: 250 }} />,
    );

    expect(view.getByText("target 250 W")).toBeTruthy();
    expect(view.getByText("210")).toBeTruthy();
  });

  it("shows the zone instead of a target in intensity mode", async () => {
    const view = await render(
      <PowerRing watts={260} scale={{ kind: "intensity", ftp: 250 }} />,
    );

    expect(view.getByText("VO2")).toBeTruthy();
    expect(view.queryByText(/target/)).toBeNull();
  });

  it("colours the zone label by intensity", async () => {
    const view = await render(
      <PowerRing watts={125} scale={{ kind: "intensity", ftp: 250 }} />,
    );

    const label = view.getByText("Endurance");
    expect(JSON.stringify(label.props.style)).toContain(
      intensityColor(125, 250),
    );
  });

  it("renders a placeholder rather than a number when not live", async () => {
    const view = await render(
      <PowerRing watts={0} scale={{ kind: "intensity", ftp: 250 }} live={false} />,
    );

    expect(view.getByText("--")).toBeTruthy();
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false components/ride/__tests__/PowerRing-test.tsx`
Expected: FAIL — TypeScript rejects the `scale` prop, or the zone assertions fail.

- [x] **Step 3: Rewrite `PowerRing`**

Replace the whole of `components/ride/PowerRing.tsx` body (keep the geometry constants at the top unchanged) so the file reads:

```tsx
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { HUD, HUD_MONO } from '@/constants/hud';
import { intensityColor, zoneLabel } from '@/game/intensityColor';

const SIZE = 280;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** On-screen points the 280-unit viewBox is scaled into. */
const RENDER_SIZE = 232;

/**
 * How the ring reads power. `target` fills an arc toward a number the rider is
 * meant to hold; `intensity` has no such number, so the whole ring is drawn and
 * the colour carries the effort instead.
 */
export type PowerRingScale =
  | { kind: 'target'; target: number }
  | { kind: 'intensity'; ftp: number };

type Props = {
  watts: number;
  scale: PowerRingScale;
  /** Rendered instead of the number when the trainer has sent nothing yet. */
  live?: boolean;
};

export function PowerRing({ watts, scale, live = true }: Props) {
  const intense = scale.kind === 'intensity' ? intensityColor(watts, scale.ftp) : null;

  const target = scale.kind === 'target' ? scale.target : 0;
  const ratio = watts / Math.max(target, 1);
  const progress = Math.min(ratio, 1) * CIRCUMFERENCE;
  const over = ratio > 1;
  // A zero-length dash still paints its round cap, which reads as a stray dot
  // at 12 o'clock whenever the rider is coasting.
  const showArc = progress > 0;

  return (
    <View style={styles.wrap}>
      <Svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={StyleSheet.absoluteFill}>
        <G rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}>
          {intense ? (
            // No track behind it: the ring is always full, so nothing would
            // ever show through.
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke={intense}
              strokeWidth={STROKE}
            />
          ) : (
            <>
              <Circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={HUD.track}
                strokeWidth={STROKE}
              />
              {showArc ? (
                <Circle
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={over ? HUD.over : HUD.accent}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  strokeDasharray={`${progress} ${CIRCUMFERENCE - progress}`}
                />
              ) : null}
            </>
          )}
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS - 22}
            fill="none"
            stroke="rgba(196,201,210,0.18)"
            strokeWidth={3}
            strokeDasharray="4 10"
          />
        </G>
      </Svg>

      <View style={styles.readout}>
        <Text style={styles.label}>POWER</Text>
        <Text style={styles.watts}>{live ? Math.round(watts) : '--'}</Text>
        {scale.kind === 'intensity' ? (
          <Text style={[styles.zone, { color: intense! }]}>
            {zoneLabel(watts, scale.ftp)}
          </Text>
        ) : (
          <Text style={styles.target}>target {target} W</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    // Fixed rather than a percentage with aspectRatio: the box must be exactly
    // as tall as the artwork, or the ring floats in dead space. Held under the
    // SVG's own 280 units so the whole HUD fits a phone screen unscrolled.
    width: RENDER_SIZE,
    height: RENDER_SIZE,
    alignSelf: 'center',
  },
  readout: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 3,
    color: HUD.muted,
  },
  watts: {
    fontSize: 64,
    lineHeight: 70,
    fontWeight: '700',
    letterSpacing: -1,
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  target: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 14,
    color: HUD.accent,
  },
  zone: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
});
```

- [x] **Step 4: Update the workout ride's call site**

In `app/ride.tsx`, change:

```tsx
          <PowerRing watts={watts} target={target} live={connected} />
```

to:

```tsx
          <PowerRing
            watts={watts}
            scale={{ kind: 'target', target }}
            live={connected}
          />
```

- [x] **Step 5: Run tests and typecheck**

Run: `npx jest --watchman=false components/ride/__tests__/PowerRing-test.tsx`
Expected: PASS, 4 tests.

Run: `npm run typecheck`
Expected: no output.

- [x] **Step 6: Commit**

```bash
git add components/ride/PowerRing.tsx components/ride/__tests__/PowerRing-test.tsx app/ride.tsx
git commit -m "feat: add an intensity scale to the power ring"
```

---

### Task 9: Extract the shared HUD components

Three pieces of `app/ride.tsx` are needed verbatim by the free-ride HUD. Extracting them is behaviour-preserving — the workout ride must look and behave identically afterwards.

**Files:**
- Create: `components/ride/TrainerStatus.tsx`, `components/ride/Tile.tsx`, `components/ride/MetricTiles.tsx`
- Modify: `app/ride.tsx`
- Test: `components/ride/__tests__/TrainerStatus-test.tsx`

**Interfaces:**
- Consumes: `HUD`, `HUD_MONO` from `@/constants/hud`.
- Produces:
  - `statusColor(status: string): string`
  - `TrainerStatus({ status, label }: { status: string; label: string })`
  - `Tile({ label, value, sub }: { label: string; value: string; sub?: string })`
  - `MetricTiles({ cadence, speedKph }: { cadence?: number; speedKph?: number })`

- [x] **Step 1: Write the failing test**

Create `components/ride/__tests__/TrainerStatus-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { MetricTiles } from "@/components/ride/MetricTiles";
import { Tile } from "@/components/ride/Tile";
import { statusColor, TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD } from "@/constants/hud";

describe("statusColor", () => {
  it("is green when connected, accent while working, and hot otherwise", () => {
    expect(statusColor("connected")).toBe("#4ADE80");
    expect(statusColor("connecting")).toBe(HUD.accent);
    expect(statusColor("scanning")).toBe(HUD.accent);
    expect(statusColor("disconnected")).toBe(HUD.over);
  });
});

describe("TrainerStatus", () => {
  it("shows the device label", async () => {
    const view = await render(
      <TrainerStatus status="connected" label="KICKR CORE" />,
    );
    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });
});

describe("Tile", () => {
  it("shows the label, value and optional sub-line", async () => {
    const view = await render(
      <Tile label="Total time" value="12:30" sub="3:00 left" />,
    );
    expect(view.getByText("Total time")).toBeTruthy();
    expect(view.getByText("12:30")).toBeTruthy();
    expect(view.getByText("3:00 left")).toBeTruthy();
  });

  it("omits the sub-line when there is none", async () => {
    const view = await render(<Tile label="Avg power" value="212" />);
    expect(view.queryByText("3:00 left")).toBeNull();
  });
});

describe("MetricTiles", () => {
  it("rounds cadence and shows one decimal of speed", async () => {
    const view = await render(<MetricTiles cadence={87.6} speedKph={31.44} />);
    expect(view.getByText("88")).toBeTruthy();
    expect(view.getByText("31.4")).toBeTruthy();
  });

  it("shows placeholders when the trainer reports neither", async () => {
    const view = await render(<MetricTiles />);
    expect(view.getAllByText("--")).toHaveLength(2);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false components/ride/__tests__/TrainerStatus-test.tsx`
Expected: FAIL — `Cannot find module '@/components/ride/TrainerStatus'`.

- [x] **Step 3: Create `TrainerStatus.tsx`**

```tsx
import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

export function statusColor(status: string): string {
  if (status === 'connected') return '#4ADE80';
  if (status === 'connecting' || status === 'scanning') return HUD.accent;
  return HUD.over;
}

/** The connection dot and device name shown in every ride HUD's header. */
export function TrainerStatus({
  status,
  label,
}: {
  status: string;
  label: string;
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: statusColor(status) }]} />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  text: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});
```

- [x] **Step 4: Create `Tile.tsx`**

```tsx
import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/** A headline figure in the ride HUD: total time, average power, matches. */
export function Tile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <View style={styles.tile}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  value: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  sub: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
});
```

- [x] **Step 5: Create `MetricTiles.tsx`**

```tsx
import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/** The cadence and speed pair, sunken beneath the headline tiles. */
export function MetricTiles({
  cadence,
  speedKph,
}: {
  cadence?: number;
  speedKph?: number;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.tile}>
        <Text style={styles.label}>Cadence</Text>
        <Text style={styles.value}>
          {cadence != null ? Math.round(cadence) : '--'}
          <Text style={styles.unit}> rpm</Text>
        </Text>
      </View>
      <View style={styles.tile}>
        <Text style={styles.label}>Speed</Text>
        <Text style={styles.value}>
          {speedKph != null ? speedKph.toFixed(1) : '--'}
          <Text style={styles.unit}> kph</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  tile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.sunken,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  value: {
    marginTop: 2,
    fontSize: 30,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  unit: {
    fontSize: 14,
    fontWeight: '400',
    color: HUD.muted,
  },
});
```

- [x] **Step 6: Run the component tests**

Run: `npx jest --watchman=false components/ride/__tests__/TrainerStatus-test.tsx`
Expected: PASS, 6 tests.

- [x] **Step 7: Rewire `app/ride.tsx`**

Add the imports:

```tsx
import { MetricTiles } from '@/components/ride/MetricTiles';
import { Tile } from '@/components/ride/Tile';
import { statusColor, TrainerStatus } from '@/components/ride/TrainerStatus';
```

Delete the local `statusColor` function and the local `zoneLabel` function (the latter now lives in `@/game/intensityColor` from Task 1 — import it: `import { zoneLabel } from '@/game/intensityColor';`).

Replace the status block inside the header:

```tsx
                <View>
                  <Text style={styles.brand}>wattsUp</Text>
                  <View style={styles.statusRow}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: statusColor(status) },
                      ]}
                    />
                    <Text style={styles.brand} numberOfLines={1}>
                      {deviceLabel}
                    </Text>
                  </View>
                </View>
```

with:

```tsx
                <View>
                  <Text style={styles.brand}>wattsUp</Text>
                  <TrainerStatus status={status} label={deviceLabel} />
                </View>
```

Replace the two time tiles:

```tsx
          <View style={styles.tileRow}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Total time</Text>
              <Text style={styles.tileValue}>{formatTime(elapsedSec)}</Text>
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Interval time</Text>
              <Text style={styles.tileValue}>
                {formatTime(landmarkElapsedSec)}
              </Text>
              <Text style={styles.tileSub}>
                {formatTime(landmarkRemainingSec)} left
              </Text>
            </View>
          </View>
```

with:

```tsx
          <View style={styles.tileRow}>
            <Tile label="Total time" value={formatTime(elapsedSec)} />
            <Tile
              label="Interval time"
              value={formatTime(landmarkElapsedSec)}
              sub={`${formatTime(landmarkRemainingSec)} left`}
            />
          </View>
```

Replace the cadence/speed block:

```tsx
          <View style={styles.tileRow}>
            <View style={styles.metricTile}>
              ...cadence...
            </View>
            <View style={styles.metricTile}>
              ...speed...
            </View>
          </View>
```

with:

```tsx
          <MetricTiles cadence={cadence} speedKph={speedKph} />
```

Finally delete the now-unused entries from the file's `StyleSheet.create`: `statusRow`, `dot`, `tile`, `metricTile`, `tileLabel`, `tileValue`, `tileSub`, `metricValue`, `metricUnit`. Keep `tileRow`, `brand`, and everything else still referenced.

- [x] **Step 8: Verify the workout ride is unchanged**

Run: `npm run typecheck`
Expected: no output. Any "declared but never read" error names a leftover style or import — delete it.

Run: `npm test`
Expected: PASS, all suites.

- [x] **Step 9: Commit**

```bash
git add components/ride/TrainerStatus.tsx components/ride/Tile.tsx components/ride/MetricTiles.tsx components/ride/__tests__/TrainerStatus-test.tsx app/ride.tsx
git commit -m "refactor: extract shared ride HUD components"
```

---

### Task 10: Plain end-ride confirm

`ExitPrompt` asks "I'm cooked" vs "I have to go" purely to set or clear a crack latch. A free ride has none, so it gets a plain confirm.

**Files:**
- Create: `components/ride/ConfirmExit.tsx`
- Test: `components/ride/__tests__/ConfirmExit-test.tsx`

**Interfaces:**
- Produces: `ConfirmExit({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void })`.

- [x] **Step 1: Write the failing test**

Create `components/ride/__tests__/ConfirmExit-test.tsx`:

```tsx
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { ConfirmExit } from "@/components/ride/ConfirmExit";

describe("ConfirmExit", () => {
  it("confirms the exit", async () => {
    const onConfirm = jest.fn();
    const view = await render(
      <ConfirmExit onConfirm={onConfirm} onCancel={jest.fn()} />,
    );

    fireEvent.press(view.getByLabelText("End ride"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("cancels back to the ride", async () => {
    const onCancel = jest.fn();
    const view = await render(
      <ConfirmExit onConfirm={jest.fn()} onCancel={onCancel} />,
    );

    fireEvent.press(view.getByLabelText("Keep riding"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false components/ride/__tests__/ConfirmExit-test.tsx`
Expected: FAIL — `Cannot find module '@/components/ride/ConfirmExit'`.

- [x] **Step 3: Write the component**

Create `components/ride/ConfirmExit.tsx`:

```tsx
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/**
 * Asked before a free ride ends. Unlike `ExitPrompt` there is no reason to
 * collect: the rider's answer there exists only to set or clear a crack latch,
 * and a ride with no targets can never have latched one.
 */
export function ConfirmExit({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <Text style={styles.kicker}>Ending the ride</Text>
        <Text style={styles.title}>End ride?</Text>
        <Text style={styles.body}>
          Your time, average power and matches are saved.
        </Text>

        <Pressable
          onPress={onConfirm}
          accessibilityRole="button"
          accessibilityLabel="End ride"
          style={styles.primary}
        >
          <Text style={styles.primaryText}>End ride</Text>
        </Pressable>

        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Keep riding"
          style={styles.cancel}
          hitSlop={8}
        >
          <Text style={styles.cancelText}>Keep riding</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(7,8,10,0.88)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 20,
    gap: 12,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
    color: HUD.muted,
  },
  primary: {
    height: 54,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 17,
    fontWeight: '700',
    color: HUD.ink,
  },
  cancel: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    letterSpacing: 1.4,
    color: HUD.accent,
    textTransform: 'uppercase',
  },
});
```

- [x] **Step 4: Run test to verify it passes**

Run: `npx jest --watchman=false components/ride/__tests__/ConfirmExit-test.tsx`
Expected: PASS, 2 tests.

- [x] **Step 5: Commit**

```bash
git add components/ride/ConfirmExit.tsx components/ride/__tests__/ConfirmExit-test.tsx
git commit -m "feat: add a plain end-ride confirm for free rides"
```

---

### Task 11: Free-ride summary

**Files:**
- Create: `components/ride/SummaryStats.tsx`, `components/ride/FreeRideSummary.tsx`
- Modify: `components/ride/RideSummary.tsx` (use the extracted `Stat`)
- Test: `components/ride/__tests__/FreeRideSummary-test.tsx`

**Interfaces:**
- Consumes: `FreeRideSession` from Task 7; `formatTime` from `@/components/ride/formatTime`.
- Produces: `Stat({ label, value, unit }: { label: string; value: string; unit?: string })` from `SummaryStats.tsx`; `FreeRideSummary({ session, onDone }: { session: FreeRideSession; onDone: () => void })`.

- [x] **Step 1: Write the failing test**

Create `components/ride/__tests__/FreeRideSummary-test.tsx`:

```tsx
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { FreeRideSummary } from "@/components/ride/FreeRideSummary";
import { defaultBudgetConfig } from "@/game/effortBudget";
import { initFreeRideState } from "@/game/freeRideReducer";
import type { FreeRideSession } from "@/hooks/useFreeRideSession";

jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

function session(overrides: Partial<FreeRideSession> = {}): FreeRideSession {
  return {
    state: initFreeRideState(defaultBudgetConfig(250)),
    ftp: 250,
    elapsedSec: 1830,
    pausedSec: 45,
    avgWatts: 212,
    maxWatts: 604,
    matchesBurned: 7,
    paused: false,
    ended: true,
    commitStatus: 'saved',
    commitError: null,
    pause: jest.fn(),
    resume: jest.fn(),
    end: jest.fn(),
    retryCommit: jest.fn(),
    ...overrides,
  };
}

describe("FreeRideSummary", () => {
  it("shows the ride's figures", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );

    expect(view.getByText("30:30")).toBeTruthy();
    expect(view.getByText("212")).toBeTruthy();
    expect(view.getByText("604")).toBeTruthy();
    expect(view.getByText("7")).toBeTruthy();
  });

  it("notes paused time only when there was some", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );
    expect(view.getByText(/0:45 paused/)).toBeTruthy();

    const none = await render(
      <FreeRideSummary
        session={session({ pausedSec: 0 })}
        onDone={jest.fn()}
      />,
    );
    expect(none.queryByText(/paused/)).toBeNull();
  });

  it("offers a retry when saving failed", async () => {
    const retryCommit = jest.fn();
    const view = await render(
      <FreeRideSummary
        session={session({
          commitStatus: 'error',
          commitError: 'offline',
          retryCommit,
        })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText("offline")).toBeTruthy();
    fireEvent.press(view.getByLabelText("Retry saving this ride"));
    expect(retryCommit).toHaveBeenCalledTimes(1);
  });

  it("has no verdict, on-target block or efforts block", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );

    expect(view.queryByText(/cracked/i)).toBeNull();
    expect(view.queryByText(/On target/i)).toBeNull();
    expect(view.queryByText(/Efforts/i)).toBeNull();
  });

  it("finishes on Done", async () => {
    const onDone = jest.fn();
    const view = await render(
      <FreeRideSummary session={session()} onDone={onDone} />,
    );

    fireEvent.press(view.getByLabelText("Done"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false components/ride/__tests__/FreeRideSummary-test.tsx`
Expected: FAIL — `Cannot find module '@/components/ride/FreeRideSummary'`.

- [x] **Step 3: Extract `Stat` into `SummaryStats.tsx`**

Create `components/ride/SummaryStats.tsx`:

```tsx
import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/** One figure in a post-ride summary grid. Shared by both summaries. */
export function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>
        {value}
        {unit ? <Text style={styles.unit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  value: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  unit: {
    fontSize: 14,
    fontWeight: '400',
    color: HUD.muted,
  },
});
```

In `components/ride/RideSummary.tsx`: delete the local `Stat` function and the now-unused `stat`, `statLabel`, `statValue`, `statUnit` style entries, and add `import { Stat } from '@/components/ride/SummaryStats';`.

- [x] **Step 4: Write `FreeRideSummary.tsx`**

```tsx
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatTime } from '@/components/ride/formatTime';
import { Stat } from '@/components/ride/SummaryStats';
import { HUD, HUD_MONO } from '@/constants/hud';
import type { FreeRideSession } from '@/hooks/useFreeRideSession';

type Props = {
  session: FreeRideSession;
  onDone: () => void;
};

/**
 * What a free ride came to. Deliberately shorter than `RideSummary`: with no
 * plan there is no verdict to render, no on-target percentage to compute and no
 * effort set to have set a record.
 */
export function FreeRideSummary({ session, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const {
    elapsedSec,
    pausedSec,
    avgWatts,
    maxWatts,
    matchesBurned,
    commitStatus,
    commitError,
    retryCommit,
  } = session;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insets.bottom + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <Text style={styles.kicker}>Ride complete</Text>
        <Text style={styles.title}>Just Ride</Text>
      </View>

      <View style={styles.grid}>
        <Stat label="Total time" value={formatTime(elapsedSec)} />
        <Stat label="Avg power" value={`${avgWatts}`} unit="W" />
        <Stat label="Max power" value={`${maxWatts}`} unit="W" />
        <Stat label="Matches" value={`${matchesBurned}`} />
      </View>

      {pausedSec >= 1 ? (
        <Text style={styles.note}>{formatTime(pausedSec)} paused</Text>
      ) : null}

      <View style={styles.footer}>
        <SaveStatus
          status={commitStatus}
          error={commitError}
          onRetry={retryCommit}
        />
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Done</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function SaveStatus({
  status,
  error,
  onRetry,
}: {
  status: FreeRideSession['commitStatus'];
  error: string | null;
  onRetry: () => void;
}) {
  if (status === 'saved') {
    return <Text style={styles.note}>Saved to your records</Text>;
  }
  if (status === 'error') {
    return (
      <View style={styles.errorRow}>
        <Text style={styles.error} numberOfLines={2}>
          {error ?? 'Could not save this ride'}
        </Text>
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry saving this ride"
          hitSlop={8}
        >
          <Text style={styles.retry}>Retry</Text>
        </Pressable>
      </View>
    );
  }
  return <Text style={styles.note}>Saving…</Text>;
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 24,
    gap: 18,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  note: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
  footer: {
    gap: 12,
    marginTop: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  error: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  retry: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.accent,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});
```

- [x] **Step 5: Run tests to verify they pass**

Run: `npx jest --watchman=false components/ride/__tests__/FreeRideSummary-test.tsx components/ride/__tests__/RideSummary-test.tsx`
Expected: PASS — 5 new tests, and the existing `RideSummary` suite still green.

- [x] **Step 6: Commit**

```bash
git add components/ride/SummaryStats.tsx components/ride/FreeRideSummary.tsx components/ride/RideSummary.tsx components/ride/__tests__/FreeRideSummary-test.tsx
git commit -m "feat: add free ride summary"
```

---

### Task 12: The free-ride HUD screen

**Files:**
- Create: `app/freeRide.tsx`
- Modify: `app/_layout.tsx:54-60` (the `Stack`)

**Interfaces:**
- Consumes: `useFreeRideSession` (Task 7), `useFreshTick` (Task 6), `PowerRing` with `scale` (Task 8), `TrainerStatus` / `Tile` / `MetricTiles` (Task 9), `ConfirmExit` (Task 10), `FreeRideSummary` (Task 11), plus the existing `HudCard`, `RecordingGapBanner`, `useRideKeepAwake`, `useRideBackgroundGapNotice`, `useTrainer`.
- Produces: the `/freeRide` route.

- [x] **Step 1: Write the screen**

Create `app/freeRide.tsx`:

```tsx
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmExit } from '@/components/ride/ConfirmExit';
import { formatTime } from '@/components/ride/formatTime';
import { FreeRideSummary } from '@/components/ride/FreeRideSummary';
import { HudCard } from '@/components/ride/HudCard';
import { MetricTiles } from '@/components/ride/MetricTiles';
import { PowerRing } from '@/components/ride/PowerRing';
import { RecordingGapBanner } from '@/components/ride/RecordingGapBanner';
import { Tile } from '@/components/ride/Tile';
import { TrainerStatus } from '@/components/ride/TrainerStatus';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useFreeRideSession } from '@/hooks/useFreeRideSession';
import { useFreshTick } from '@/hooks/useFreshTick';
import { useRideBackgroundGapNotice } from '@/hooks/useRideBackgroundGapNotice';
import { useRideKeepAwake } from '@/hooks/useRideKeepAwake';
import { useTrainer } from '@/hooks/useTrainer';

/**
 * An unstructured ride. Same clock, same effort budget and same chrome as the
 * workout HUD, without the plan: no interval badge, no interval timer, no
 * progress bar, and no ERG — the ring carries intensity in its colour instead
 * of filling toward a target.
 */
const FreeRideScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const {
    supported,
    status,
    connectedDevice,
    errorMessage,
    lastTick,
    autoConnect,
    reconnect,
    releaseErg,
  } = useTrainer();

  const session = useFreeRideSession(lastTick);
  const {
    ftp,
    elapsedSec,
    avgWatts,
    matchesBurned,
    paused,
    ended,
    pause,
    resume,
    end,
  } = session;

  const connected = status === 'connected';
  const reconnectAttempted = useRef(false);

  // ERG is never enabled here, but a target left holding from an earlier
  // workout ride would keep the trainer locked — release it on the way in.
  useEffect(() => {
    autoConnect();
    releaseErg();
    return () => {
      releaseErg();
    };
  }, [autoConnect, releaseErg]);

  useEffect(() => {
    if (status === 'disconnected' && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === 'connected') {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  const { watts, cadence, speedKph } = useFreshTick(lastTick);

  useRideKeepAwake(!ended && !paused);
  const { visible: gapNoticeVisible, dismiss: dismissGapNotice } =
    useRideBackgroundGapNotice(!ended);

  const deviceLabel = !supported
    ? 'bluetooth unavailable'
    : (connectedDevice?.name ?? (connected ? 'trainer' : status));

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  if (ended) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <HudCard>
          <FreeRideSummary session={session} onDone={() => router.back()} />
        </HudCard>
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <HudCard>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => {
                Alert.alert(
                  'Back',
                  "Are you sure you want to leave the ride? You will lose any progress you've made.",
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Leave', onPress: () => router.back() },
                  ],
                );
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="chevron-back" size={18} color={HUD.muted} />
            </Pressable>
            <View>
              <Text style={styles.brand}>wattsUp</Text>
              <TrainerStatus status={status} label={deviceLabel} />
            </View>
          </View>

          <Text style={styles.title}>Just Ride</Text>

          {gapNoticeVisible ? (
            <RecordingGapBanner onDismiss={dismissGapNotice} />
          ) : null}

          <View style={styles.tileRow}>
            <Tile label="Total time" value={formatTime(elapsedSec)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Avg power" value={`${avgWatts}`} />
            <Tile label="Matches" value={`${matchesBurned}`} />
          </View>

          <PowerRing
            watts={watts}
            scale={{ kind: 'intensity', ftp }}
            live={connected}
          />

          <MetricTiles cadence={cadence} speedKph={speedKph} />

          {errorMessage && !connected ? (
            <Text style={styles.error}>{errorMessage}</Text>
          ) : null}

          <Pressable
            onPress={() => (paused ? resume() : pause())}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Resume ride' : 'Pause ride'}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryText}>
              {paused ? 'Resume' : 'Pause'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setExitPromptOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="End ride"
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>End ride</Text>
          </Pressable>
        </ScrollView>
      </HudCard>

      {exitPromptOpen ? (
        <ConfirmExit
          onConfirm={() => {
            setExitPromptOpen(false);
            end();
          }}
          onCancel={() => setExitPromptOpen(false)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 12,
  },
  error: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  endButton: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});

export default FreeRideScreen;
```

- [x] **Step 2: Register the route**

In `app/_layout.tsx`, add a screen beside the existing `ride` entry:

```tsx
          <Stack.Screen name="ride" options={{ headerShown: false }} />
          <Stack.Screen name="freeRide" options={{ headerShown: false }} />
```

- [x] **Step 3: Verify**

Run: `npm run typecheck`
Expected: no output.

Run: `npm test`
Expected: PASS, all suites.

- [x] **Step 4: Commit**

```bash
git add app/freeRide.tsx app/_layout.tsx
git commit -m "feat: add the free ride HUD screen"
```

---

### Task 13: Let the start gate target a destination

`useStartRideGate` hardcodes `/ride`. Free rides need the same connect-before-you-ride treatment, pointed elsewhere.

**Files:**
- Modify: `hooks/useStartRideGate.ts`
- Test: `hooks/__tests__/useStartRideGate-test.ts`

**Interfaces:**
- Produces: `requestRide(params: RideNavParams, pathname?: string): void` — `pathname` defaults to `'/ride'`, so existing call sites are unaffected.

- [x] **Step 1: Write the failing test**

Append to the existing `describe('useStartRideGate', ...)` block in `hooks/__tests__/useStartRideGate-test.ts`:

```ts
  it('pushes an explicit destination when given one', async () => {
    mockStatus = 'connected';
    const { result } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({}, '/freeRide');
    });

    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/freeRide',
      params: {},
    });
  });

  it('remembers the destination across the connect modal', async () => {
    const { result, rerender } = await renderHook(() => useStartRideGate());

    await act(() => {
      result.current.requestRide({}, '/freeRide');
    });
    expect(result.current.modalVisible).toBe(true);

    mockStatus = 'connected';
    await rerender(undefined);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/freeRide',
      params: {},
    });
  });
```

`await rerender(undefined)` matches the arity the neighbouring tests in that file already use — passing no argument fails there.

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false hooks/__tests__/useStartRideGate-test.ts`
Expected: FAIL — pushes go to `/ride`, not `/freeRide`.

- [x] **Step 3: Thread the destination through**

In `hooks/useStartRideGate.ts`:

Replace the pending-params state with a pending-request state:

```ts
  type PendingRide = { pathname: string; params: RideNavParams };

  const [pending, setPending] = useState<PendingRide | null>(null);
```

Change `pushRide` to take both:

```ts
  const pushRide = useCallback(
    (pathname: string, params: RideNavParams) => {
      navInFlight.current = true;
      if (navTimer.current) clearTimeout(navTimer.current);
      navTimer.current = setTimeout(() => {
        navInFlight.current = false;
      }, NAV_DEBOUNCE_MS);
      router.push({ pathname, params });
    },
    [router],
  );
```

Change `requestRide`:

```ts
  const requestRide = useCallback(
    (params: RideNavParams, pathname: string = '/ride') => {
      if (status === 'connected') {
        if (navInFlight.current) return;
        pushRide(pathname, params);
        return;
      }
      if (!autoConnectAttempted.current) {
        autoConnectAttempted.current = true;
        autoConnect().catch(() => {});
      }
      setPending({ pathname, params });
      setModalVisible(true);
    },
    [status, autoConnect, pushRide],
  );
```

Change `cancel` to clear `pending` instead of `pendingParams`, and the forward-on-connect effect:

```ts
  useEffect(() => {
    if (!modalVisible || status !== 'connected' || pending == null) {
      return;
    }
    const { pathname, params } = pending;
    setModalVisible(false);
    setPending(null);
    autoConnectAttempted.current = false;
    pushRide(pathname, params);
  }, [modalVisible, status, pending, pushRide]);
```

- [x] **Step 4: Run tests to verify they pass**

Run: `npx jest --watchman=false hooks/__tests__/useStartRideGate-test.ts`
Expected: PASS — the whole suite, old tests included.

- [x] **Step 5: Commit**

```bash
git add hooks/useStartRideGate.ts hooks/__tests__/useStartRideGate-test.ts
git commit -m "feat: let the start ride gate target a destination"
```

---

### Task 14: The Just Ride launcher

**Files:**
- Modify: `app/(tabs)/justRide.tsx` (replaces the stub entirely)
- Test: `app/__tests__/justRide-test.tsx`

**Interfaces:**
- Consumes: `useStartRideGate` (Task 13), `TrainerStatus` (Task 9), `ConnectTrainerModal`, `useTrainer`.

- [x] **Step 1: Write the failing test**

Create `app/__tests__/justRide-test.tsx`:

```tsx
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockRequestRide = jest.fn();

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
  }),
}));

jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

import JustRideScreen from "@/app/(tabs)/justRide";

beforeEach(() => {
  mockRequestRide.mockClear();
});

describe("JustRideScreen", () => {
  it("shows the connected trainer", async () => {
    const view = await render(<JustRideScreen />);
    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });

  it("starts a free ride through the connect gate", async () => {
    const view = await render(<JustRideScreen />);

    fireEvent.press(view.getByLabelText("Start riding"));

    expect(mockRequestRide).toHaveBeenCalledWith({}, "/freeRide");
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false app/__tests__/justRide-test.tsx`
Expected: FAIL — the stub renders neither the device name nor a "Start riding" button.

- [x] **Step 3: Write the launcher**

Replace the whole of `app/(tabs)/justRide.tsx`:

```tsx
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';
import { TrainerStatus } from '@/components/ride/TrainerStatus';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useStartRideGate } from '@/hooks/useStartRideGate';
import { useTrainer } from '@/hooks/useTrainer';

/**
 * The way into a free ride. A launcher rather than the ride itself: selecting a
 * tab by accident must not start recording, and the connect gate needs somewhere
 * to put its modal.
 */
const JustRideScreen = () => {
  const insets = useSafeAreaInsets();
  const { supported, status, connectedDevice } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const connected = status === 'connected';
  const deviceLabel = !supported
    ? 'bluetooth unavailable'
    : (connectedDevice?.name ?? (connected ? 'trainer' : status));

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24 }]}>
      <View style={styles.body}>
        <Text style={styles.kicker}>Free ride</Text>
        <Text style={styles.title}>Just Ride</Text>
        <Text style={styles.blurb}>
          No plan and no targets. The ring turns from blue through yellow at your
          FTP to red as you push.
        </Text>
        <TrainerStatus status={status} label={deviceLabel} />
      </View>

      <Pressable
        onPress={() => requestRide({}, '/freeRide')}
        accessibilityRole="button"
        accessibilityLabel="Start riding"
        style={[styles.primaryButton, { marginBottom: insets.bottom + 90 }]}
      >
        <Text style={styles.primaryText}>Start riding</Text>
      </Pressable>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: 12,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: HUD.text,
  },
  blurb: {
    fontSize: 15,
    lineHeight: 22,
    color: HUD.muted,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default JustRideScreen;
```

- [x] **Step 4: Run tests to verify they pass**

Run: `npx jest --watchman=false app/__tests__/justRide-test.tsx`
Expected: PASS, 2 tests.

- [x] **Step 5: Commit**

```bash
git add "app/(tabs)/justRide.tsx" app/__tests__/justRide-test.tsx
git commit -m "feat: add the Just Ride launcher screen"
```

---

### Task 15: Point Home's Just Ride button at the free ride

The button is labelled "Just Ride" with `accessibilityLabel="Free ride"` but calls `requestRide({ id: '2', type: 'featured' })` — it opens the workout ride screen.

**Files:**
- Modify: `app/(tabs)/index.tsx:108`

- [x] **Step 1: Change the destination**

In `app/(tabs)/index.tsx`, the Just Ride `Pressable` (the one with `accessibilityLabel="Free ride"`), change:

```tsx
              onPress={() => requestRide({ id: "2", type: "featured" })}
```

to:

```tsx
              onPress={() => requestRide({}, "/freeRide")}
```

Leave the other two `requestRide` call sites — the featured-ride card and the FTP ramp — exactly as they are.

- [x] **Step 2: Verify**

Run: `npm run typecheck`
Expected: no output.

Run: `npm test`
Expected: PASS, all suites.

- [x] **Step 3: Commit**

```bash
git add "app/(tabs)/index.tsx"
git commit -m "fix: route Home's Just Ride button to the free ride"
```

---

### Task 16: Hide crack fields on a free ride's detail

`ride-detail.tsx` renders a fixed field list. Four entries are structurally dead on a free ride: Cracked is always "No", Burn at crack and Crack at are always "—", and Workout signature is the bare sentinel `free`.

**Files:**
- Modify: `app/ride-detail.tsx`
- Test: `app/__tests__/ride-detail-test.tsx`

**Interfaces:**
- Consumes: `StoredRideOutcome.freeRide` from Task 4.

- [x] **Step 1: Write the failing test**

Create `app/__tests__/ride-detail-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { StoredRideOutcome } from "@/services/effortRecords";

const mockLoadRideOutcome = jest.fn();

jest.mock("@/services/effortRecords", () => ({
  loadRideOutcome: (...args: unknown[]) => mockLoadRideOutcome(...args),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ rideId: "r1" }),
  Stack: { Screen: () => null },
}));

import RideDetailScreen from "@/app/ride-detail";

const outcome = (
  overrides: Partial<StoredRideOutcome> = {},
): StoredRideOutcome =>
  ({
    rideId: "r1",
    workoutSignature: "abc12345",
    workoutName: "default ride",
    endedAtMs: 1_700_000_000_000,
    ftpAtRide: 250,
    totalBurnJ: 40_000,
    peakBurnJ: 50_000,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 1800,
    endReason: "completed",
    ...overrides,
  }) as StoredRideOutcome;

async function renderDetail() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RideDetailScreen />
    </QueryClientProvider>,
  );
}

describe("RideDetailScreen", () => {
  it("shows the crack fields for a workout ride", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    const view = await renderDetail();

    expect(await view.findByText("Cracked")).toBeTruthy();
    expect(view.getByText("Workout signature")).toBeTruthy();
  });

  it("hides fields a free ride could never have answered", async () => {
    mockLoadRideOutcome.mockResolvedValue(
      outcome({ freeRide: true, workoutName: "Just Ride" }),
    );
    const view = await renderDetail();

    expect(await view.findByText("Name")).toBeTruthy();
    expect(view.queryByText("Cracked")).toBeNull();
    expect(view.queryByText("Burn at crack")).toBeNull();
    expect(view.queryByText("Crack at")).toBeNull();
    expect(view.queryByText("Workout signature")).toBeNull();
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npx jest --watchman=false app/__tests__/ride-detail-test.tsx`
Expected: FAIL — the second test finds "Cracked", which is still rendered.

- [x] **Step 3: Gate the four fields**

In `app/ride-detail.tsx`, inside the `ScrollView`, wrap the four entries. Replace:

```tsx
            <Field label="Cracked" value={data.cracked ? 'Yes' : 'No'} />
            <Field
              label="Burn at crack"
              value={
                data.burnAtCrackJ == null
                  ? '—'
                  : `${Math.round(data.burnAtCrackJ)} J`
              }
            />
            <Field
              label="Crack at"
              value={
                data.crackAtElapsedSec == null
                  ? '—'
                  : `${data.crackAtElapsedSec}s`
              }
            />
            <Field label="Paused" value={`${data.pausedSec}s`} />
            <Field label="Workout signature" value={data.workoutSignature} />
```

with:

```tsx
            {/* A free ride has no targets, so it can never have cracked and
                its signature is a fixed sentinel — all four read as noise. */}
            {data.freeRide ? null : (
              <>
                <Field label="Cracked" value={data.cracked ? 'Yes' : 'No'} />
                <Field
                  label="Burn at crack"
                  value={
                    data.burnAtCrackJ == null
                      ? '—'
                      : `${Math.round(data.burnAtCrackJ)} J`
                  }
                />
                <Field
                  label="Crack at"
                  value={
                    data.crackAtElapsedSec == null
                      ? '—'
                      : `${data.crackAtElapsedSec}s`
                  }
                />
              </>
            )}
            <Field label="Paused" value={`${data.pausedSec}s`} />
            {data.freeRide ? null : (
              <Field label="Workout signature" value={data.workoutSignature} />
            )}
```

- [x] **Step 4: Run tests to verify they pass**

Run: `npx jest --watchman=false app/__tests__/ride-detail-test.tsx`
Expected: PASS, 2 tests.

- [x] **Step 5: Full verification**

Run: `npm run typecheck`
Expected: no output.

Run: `npm test`
Expected: PASS, every suite.

- [x] **Step 6: Commit**

```bash
git add app/ride-detail.tsx app/__tests__/ride-detail-test.tsx
git commit -m "feat: hide crack fields on a free ride's detail"
```

---

## Manual verification

Jest runs neither BLE nor SVG rendering, so the ring and the trainer path need a pass on a device with the Kickr connected. Rebuild first — BLE needs the native app, not Expo Go:

```bash
npx expo run:ios
```

Then, from the **Just Ride** tab:

1. With the trainer off, tap **Start riding** — the connect modal appears. Power the trainer on and confirm the ride opens by itself once it connects.
2. At rest the ring is solid blue and the number reads `0`. Disconnect the trainer and confirm it reads `--` instead.
3. Ride easy, then at roughly FTP, then sprint. The ring runs blue → green → yellow → orange → red, and the zone label beneath the number tracks it.
4. Tap **Pause**. Total time and Avg power both hold. Resume and confirm the average is not dented by the break.
5. Background the app for 20 seconds and return — the recording gap banner appears and dismisses.
6. Ride more than five minutes, then **End ride** → **End ride**. The summary shows time, average, max and matches, and reports "Saved to your records".
7. Open **History**: the ride appears as **Just Ride**, marked Completed. Open it — no Cracked, Burn at crack, Crack at, or Workout signature fields.
8. Check the profile ride counter went up by one. Then do a ride under five minutes and confirm it does *not* go up, while still appearing in History.
