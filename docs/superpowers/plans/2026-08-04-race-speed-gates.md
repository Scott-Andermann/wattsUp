# Race Speed Gates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace race cornering physics with speed gates — a 14% resistance wall the rider must shed speed under, released on reaching an authored per-corner target, with an alert tone at the ramp and a confirmation tone at release.

**Architecture:** A new pure module `game/speedGates.ts` owns a four-state gate machine (arm → hold → clear → disarm) plus a forward projection of when a held gate will clear. The reducer runs the machine for every rider and applies the wall inside `advanceVirtualSpeed`, so bots and the player ride identical physics. `useRaceSession` adds the two write-side latency leads that are the player's alone, and exposes the booleans that drive the tones and the HUD cue.

**Tech Stack:** TypeScript, React Native / Expo SDK 55, expo-router, Jest (`jest-expo`), `@testing-library/react-native`, `expo-audio`.

## Global Constants

Copy these values verbatim. Every task's requirements implicitly include this section.

| Constant | Value | Home |
|---|---|---|
| `GATE_WALL_GRADE_PCT` | `14` | `game/speedGates.ts` |
| `GATE_ONSET_LATENCY_SEC` | `2.25` | `game/speedGates.ts` |
| `GATE_RELEASE_LATENCY_SEC` | `2.9` | `game/speedGates.ts` |
| `GATE_MIN_HOLD_SEC` | `1.0` | `game/speedGates.ts` |
| `PROJECTION_CAP_SEC` | `30` | `game/speedGates.ts` |

The Block's authored gates, tuned in the spec against a full-lap simulation. Do not "improve" them without re-running that simulation:

| Corner | element index in `THE_BLOCK.elements` | `gateKph` | `leadM` | fires? |
|---|---|---|---|---|
| T1 | 2 (`r: 8`) | 18 | 95 | yes — the hard one |
| T2 | 4 (`r: 18`) | 24 | 55 | yes |
| T3 | 7 (`r: 40`) | 48 | 25 | **no — free at every realistic power** |
| T4 | 11 (`r: 12`) | 27 | 30 | **no — free at every realistic power** |

**Two live gates per lap is the design, not a shortfall.** Four braking-and-reacceleration
cycles per 1200 m lap is unrideable. T3 and T4 keep the physically-derived speeds the old
ceiling used and arm free — no wall, no tones. Do not "fix" them into firing; they stay
authored so they can be tightened later without a code change.

Project rules that apply throughout:

- `game/` is pure — no React, no I/O, no `Date.now()`, no `Math.random()`.
- Tests are colocated under `__tests__/`. The race slice uses `<name>-test.ts`; `hooks/` uses `<name>.test.ts`; `components/` uses `<name>.test.tsx`. Follow the neighbouring files.
- Use the factories in `game/testing/helpers.ts`. Do not hand-build a `RaceRider`.
- `npm test` and `npm run typecheck` must both pass before any commit.
- Conventional commits, one logical change each.

**Before starting:** the working tree may carry unrelated uncommitted work in `hooks/useRaceSession.ts`, `hooks/__tests__/useRaceSession.test.ts` and `app/__tests__/raceRide.test.tsx` (ride-sample recording), plus an `expo-audio` install in `package.json`. Commit or stash that first, and **preserve the recorder wiring** when Task 5 edits the hook.

---

### Task 1: Authored gates on the track

Radius keeps owning geometry and drawing. Speed becomes authored.

**Files:**
- Modify: `tracks/types.ts` — the `corner` variant of `TrackElement`
- Modify: `utilities/types.ts` — `TrackCorner`
- Modify: `tracks/derive.ts` — the `if (el.kind === "corner")` branch of `deriveTrack`
- Modify: `tracks/theBlock.ts` — the four corner elements
- Test: `tracks/__tests__/derive-test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `TrackCorner.gateSpeedMps: number` and `TrackCorner.gateLeadM: number`. Every later task reads these two.

- [ ] **Step 1: Write the failing test**

Append to `tracks/__tests__/derive-test.ts` (the file already imports `deriveTrack` and `THE_BLOCK` — reuse those imports rather than re-adding them):

```ts
describe("gates", () => {
  it("converts the authored kph to m/s once, at derive time", () => {
    const track = deriveTrack(THE_BLOCK);
    const [t1, t2, t3, t4] = track.corners;

    expect(t1.gateSpeedMps).toBeCloseTo(18 / 3.6, 10);
    expect(t2.gateSpeedMps).toBeCloseTo(24 / 3.6, 10);
    expect(t3.gateSpeedMps).toBeCloseTo(48 / 3.6, 10);
    expect(t4.gateSpeedMps).toBeCloseTo(27 / 3.6, 10);
  });

  it("carries the authored lead through untouched", () => {
    const [t1, t2, t3, t4] = deriveTrack(THE_BLOCK).corners;
    expect([t1.gateLeadM, t2.gateLeadM, t3.gateLeadM, t4.gateLeadM]).toEqual([95, 55, 25, 30]);
  });

  it("never arms a gate inside the previous corner", () => {
    // The load-bearing invariant of the whole set: an arm point that reached
    // back past the previous exit would put two gates on the road at once.
    const track = deriveTrack(THE_BLOCK);
    track.corners.forEach((corner, i) => {
      const armAtM = corner.entryDistanceM - corner.gateLeadM;
      const previousExitM = i === 0 ? 0 : track.corners[i - 1].exitDistanceM;
      expect(armAtM).toBeGreaterThan(previousExitM);
    });
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest tracks/__tests__/derive-test.ts --watchman=false`
Expected: FAIL — `gateSpeedMps` is `undefined`, and TypeScript reports it is not a property of `TrackCorner`.

- [ ] **Step 3: Add the authored fields**

In `tracks/types.ts`, replace the `TrackElement` type:

```ts
export type TrackElement =
  | { kind: "straight"; m: number; pct: number }
  | {
      kind: "corner";
      r: number;
      turnDeg: number;
      pct: number;
      /** Speed the rider must reach before the resistance wall releases. */
      gateKph: number;
      /**
       * Road before the entry over which the wall is held. The tuning knob:
       * it alone decides whether a gate is passable at the top of the watt
       * range. See the spec's tuned table before changing one.
       */
      leadM: number;
    };
```

- [ ] **Step 4: Carry them onto the derived corner**

In `utilities/types.ts`, add to `TrackCorner` and fix the now-false comment on `arcLengthM`:

```ts
export interface TrackCorner {
  /** 1-based — "T1". */
  index: number;
  /** Where braking must be finished. */
  entryDistanceM: number;
  exitDistanceM: number;
  radiusM: number;
  /** Signed: positive right, negative left. */
  turnDeg: number;
  /** The corner's own length on the distance axis. */
  arcLengthM: number;
  gradePct: number;
  /** Gate speed in m/s. Authored as kph; converted once, here. */
  gateSpeedMps: number;
  /** Road before `entryDistanceM` over which the gate wall is held. */
  gateLeadM: number;
}
```

In `tracks/derive.ts`, extend the corner push:

```ts
    if (el.kind === "corner") {
      corners.push({
        index: corners.length + 1,
        entryDistanceM: startM,
        exitDistanceM: startM + lengthM,
        radiusM: el.r,
        turnDeg: el.turnDeg,
        arcLengthM: lengthM,
        gradePct: el.pct,
        gateSpeedMps: el.gateKph / 3.6,
        gateLeadM: el.leadM,
      });
    }
```

- [ ] **Step 5: Author The Block's gates**

In `tracks/theBlock.ts`, replace the four corner elements. Leave every straight untouched — the lap closes at 1200.52 m and must keep closing:

```ts
    { kind: "straight", m: 150, pct: -5 }, //  1  drop away from the line
    { kind: "corner", r: 8, turnDeg: 90, pct: 0, gateKph: 18, leadM: 95 }, //  2  T1 — arms at 55 m, the hardest gate on the lap
    { kind: "straight", m: 286, pct: 0 }, //  3  back straight
    { kind: "corner", r: 18, turnDeg: 90, pct: 0, gateKph: 24, leadM: 55 }, //  4  T2
    { kind: "straight", m: 180, pct: -2.5 }, //  5  false flat down
    { kind: "straight", m: 67, pct: 0 }, //  6  levels out before T3
    { kind: "corner", r: 40, turnDeg: 90, pct: 0, gateKph: 48, leadM: 25 }, //  7  T3 — the sweeper; gate sits above arrival speed, so it never fires
    { kind: "straight", m: 80, pct: 0 }, //  8  run to the wall
    { kind: "straight", m: 150, pct: 8 }, //  9  the wall
    { kind: "straight", m: 30, pct: 0 }, // 10  crest — T4's lead is exactly this
    { kind: "corner", r: 12, turnDeg: 90, pct: 0, gateKph: 27, leadM: 30 }, // 11  T4 — the climb dumps you under the gate, so it never fires
    { kind: "straight", m: 135, pct: 0 }, // 12  sprint to the line
```

- [ ] **Step 6: Run the tests and watch them pass**

Run: `npx jest tracks/ --watchman=false && npm run typecheck`
Expected: `tracks/` PASS. `typecheck` still fails in `game/raceReducer.ts` and `hooks/useRaceSession.ts` only if you touched them — it should be clean here.

- [ ] **Step 7: Commit**

```bash
git add tracks/types.ts tracks/derive.ts tracks/theBlock.ts utilities/types.ts tracks/__tests__/derive-test.ts && git commit -m "feat(tracks): author a speed gate and lead on every corner"
```

---

### Task 2: The gate constants and the clear projection

**Files:**
- Create: `game/speedGates.ts`
- Test: `game/__tests__/speedGates-test.ts`

**Interfaces:**
- Consumes: `advanceVirtualSpeed`, `SIM_CW_KG_PER_M` from `game/coursePhysics.ts`.
- Produces:
  - `GATE_WALL_GRADE_PCT`, `GATE_ONSET_LATENCY_SEC`, `GATE_RELEASE_LATENCY_SEC`, `GATE_MIN_HOLD_SEC`, `PROJECTION_CAP_SEC` — all `number`
  - `secondsToGate(input: { watts: number; speedMps: number; gateSpeedMps: number; massKg: number }): number`

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/speedGates-test.ts`:

```ts
import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  GATE_WALL_GRADE_PCT,
  PROJECTION_CAP_SEC,
  secondsToGate,
} from "@/game/speedGates";

const MASS_KG = 93;
const mps = (kph: number) => kph / 3.6;

/** The Block's T1: a 42 kph approach onto an 18 kph gate. */
const t1 = (watts: number) =>
  secondsToGate({ watts, speedMps: mps(42), gateSpeedMps: mps(18), massKg: MASS_KG });

describe("secondsToGate", () => {
  it("is zero when the rider is already at or under the gate", () => {
    expect(secondsToGate({ watts: 250, speedMps: 5, gateSpeedMps: 5, massKg: MASS_KG })).toBe(0);
    expect(secondsToGate({ watts: 250, speedMps: 4, gateSpeedMps: 5, massKg: MASS_KG })).toBe(0);
  });

  it("projects T1's hold at race watts", () => {
    // The spec's tuned figure is 5.6 s. Banded, not pinned: the integrator's
    // step size is an implementation detail and should be free to move.
    expect(t1(250)).toBeGreaterThan(5);
    expect(t1(250)).toBeLessThan(6.5);
  });

  it("takes materially longer at higher watts — power fights the wall", () => {
    expect(t1(400)).toBeGreaterThan(t1(150) * 1.25);
  });

  it("runs the wall grade undrafted, not the terrain", () => {
    // One projection step must be one step of the real integrator at the wall,
    // so the estimate and the truth cannot drift apart.
    const speedMps = mps(42);
    const afterOneStep = advanceVirtualSpeed({
      watts: 250,
      gradePct: GATE_WALL_GRADE_PCT,
      massKg: MASS_KG,
      speedMps,
      dt: 0.1,
      cwKgPerM: SIM_CW_KG_PER_M,
    });
    const fromStepped = secondsToGate({
      watts: 250,
      speedMps: afterOneStep,
      gateSpeedMps: mps(18),
      massKg: MASS_KG,
    });
    expect(t1(250)).toBeCloseTo(fromStepped + 0.1, 6);
  });

  it("caps rather than looping forever when the wall cannot hold the rider", () => {
    const unreachable = secondsToGate({
      watts: 5000,
      speedMps: 10,
      gateSpeedMps: 1,
      massKg: MASS_KG,
    });
    expect(unreachable).toBeCloseTo(PROJECTION_CAP_SEC, 6);
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/speedGates-test.ts --watchman=false`
Expected: FAIL — `Cannot find module '@/game/speedGates'`.

- [ ] **Step 3: Write the module**

Create `game/speedGates.ts`:

```ts
import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";

/**
 * A speed gate is a per-corner speed the rider must reach before the resistance
 * wall releases. Nothing clamps speed anywhere in racing — the wall is the only
 * brake, and reaching the gate is an input rather than something the model does
 * on the rider's behalf.
 *
 * Pure. The reducer runs this for every rider; the write-side latency leads
 * belong to `hooks/useRaceSession.ts` and are the player's alone.
 */

/**
 * The wall. An **absolute override** on the authored grade, never additive: a
 * gate authored on a descent must still be a wall. Moot on The Block, where all
 * four corners sit at 0%, and load-bearing the moment one does not.
 */
export const GATE_WALL_GRADE_PCT = 14;

/** Measured on a KICKR CORE: write to felt resistance. */
export const GATE_ONSET_LATENCY_SEC = 2.25;

/**
 * Measured release spread. Erring high frees the legs slightly before the gate
 * is truly met, which makes a gate marginally cheaper; erring low leaves the
 * wall standing. 2.9 aligns; drop it if gates start to feel soft.
 */
export const GATE_RELEASE_LATENCY_SEC = 2.9;

/**
 * A hold shorter than this cannot be rendered — the write would land and lift
 * inside the actuator's own latency. Such gates are treated as free, so the
 * model never slows a rider for something their legs never felt.
 */
export const GATE_MIN_HOLD_SEC = 1.0;

/** What stops the projection loop when a gate is unreachable at these watts. */
export const PROJECTION_CAP_SEC = 30;

const PROJECTION_STEP_SEC = 0.1;

export interface GateProjectionInput {
  watts: number;
  speedMps: number;
  gateSpeedMps: number;
  massKg: number;
}

/**
 * Seconds until the rider reaches the gate, holding watts constant and running
 * the *real* integrator at the wall grade, undrafted.
 *
 * Holding watts constant is not because watts barely matter — between 150 W and
 * 400 W a T1 hold moves from 5.0 s to 6.9 s. It is sound because this is
 * re-evaluated every tick and only has to be right over the last
 * `GATE_RELEASE_LATENCY_SEC` of the hold.
 */
export function secondsToGate(input: GateProjectionInput): number {
  const { watts, gateSpeedMps, massKg } = input;
  let speedMps = input.speedMps;
  let elapsedSec = 0;

  while (speedMps > gateSpeedMps && elapsedSec < PROJECTION_CAP_SEC) {
    speedMps = advanceVirtualSpeed({
      watts,
      gradePct: GATE_WALL_GRADE_PCT,
      massKg,
      speedMps,
      dt: PROJECTION_STEP_SEC,
      cwKgPerM: SIM_CW_KG_PER_M,
    });
    elapsedSec += PROJECTION_STEP_SEC;
  }

  return elapsedSec;
}
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx jest game/__tests__/speedGates-test.ts --watchman=false`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add game/speedGates.ts game/__tests__/speedGates-test.ts && git commit -m "feat(game): add gate constants and the clear projection"
```

---

### Task 3: The gate state machine

**Files:**
- Modify: `game/speedGates.ts` — append `gateCorner`, `isFreeGate`, `advanceGate`
- Modify: `utilities/types.ts` — add `RiderGate`, add `gate` to `RaceRider`
- Modify: `game/testing/helpers.ts` — `makeRaceRider`
- Test: `game/__tests__/speedGates-test.ts`

**Interfaces:**
- Consumes: `secondsToGate`, `GATE_MIN_HOLD_SEC` from Task 2; `TrackCorner.gateSpeedMps` / `.gateLeadM` from Task 1; `nextCorner` from `game/lapPosition.ts`.
- Produces:
  - `interface RiderGate { cornerIndex: number; held: boolean; exitDistanceM: number }` in `utilities/types.ts`
  - `RaceRider.gate: RiderGate | null`
  - `gateCorner(track: Track, gate: RiderGate): TrackCorner`
  - `isFreeGate(input: { corner: TrackCorner; speedMps: number; watts: number; massKg: number }): boolean`
  - `advanceGate(input: { track: Track; gate: RiderGate | null; distanceM: number; speedMps: number; watts: number; massKg: number }): RiderGate | null`

- [ ] **Step 1: Write the failing test**

Append to `game/__tests__/speedGates-test.ts`, and extend the import from `@/game/speedGates` with `advanceGate`:

```ts
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RiderGate } from "@/utilities/types";

const track = deriveTrack(THE_BLOCK);
const T1 = track.corners[0];
const T2 = track.corners[1];
const armPointM = T1.entryDistanceM - T1.gateLeadM;
const base = { track, watts: 250, massKg: MASS_KG };
const heldAtT1: RiderGate = {
  cornerIndex: T1.index,
  held: true,
  exitDistanceM: T1.exitDistanceM,
};

describe("advanceGate — arming", () => {
  it("does not arm before the lead", () => {
    expect(
      advanceGate({ ...base, gate: null, distanceM: armPointM - 1, speedMps: 12 }),
    ).toBeNull();
  });

  it("arms held at the lead, recording the exit as an absolute distance", () => {
    expect(
      advanceGate({ ...base, gate: null, distanceM: armPointM, speedMps: 12 }),
    ).toEqual({
      cornerIndex: T1.index,
      held: true,
      exitDistanceM: T1.exitDistanceM,
    });
  });

  it("arms free when the rider is already under the gate", () => {
    const gate = advanceGate({
      ...base,
      gate: null,
      distanceM: armPointM,
      speedMps: T1.gateSpeedMps - 0.1,
    });
    expect(gate?.held).toBe(false);
  });

  it("arms free when the hold would be too short to render", () => {
    // A hair over the gate: the projection comes in well under GATE_MIN_HOLD_SEC.
    const gate = advanceGate({
      ...base,
      gate: null,
      distanceM: armPointM,
      speedMps: T1.gateSpeedMps + 0.05,
    });
    expect(gate?.held).toBe(false);
  });
});

describe("advanceGate — holding and clearing", () => {
  it("holds until the gate speed is reached, and clears exactly there", () => {
    expect(
      advanceGate({ ...base, gate: heldAtT1, distanceM: 100, speedMps: T1.gateSpeedMps + 0.01 }),
    ).toBe(heldAtT1);
    expect(
      advanceGate({ ...base, gate: heldAtT1, distanceM: 100, speedMps: T1.gateSpeedMps }),
    ).toEqual({ ...heldAtT1, held: false });
  });

  it("carries the wall past the corner when the gate is never met", () => {
    expect(
      advanceGate({
        ...base,
        gate: heldAtT1,
        distanceM: T1.exitDistanceM + 50,
        speedMps: 12,
      }),
    ).toBe(heldAtT1);
  });

  it("blocks the next corner from arming while a gate is held", () => {
    const atT2Lead = T2.entryDistanceM - T2.gateLeadM;
    const gate = advanceGate({ ...base, gate: heldAtT1, distanceM: atT2Lead, speedMps: 12 });
    expect(gate?.cornerIndex).toBe(T1.index);
  });
});

describe("advanceGate — disarming", () => {
  const cleared: RiderGate = { ...heldAtT1, held: false };

  it("holds the slot until the rider is past the exit", () => {
    expect(
      advanceGate({ ...base, gate: cleared, distanceM: T1.exitDistanceM, speedMps: 12 }),
    ).toBe(cleared);
  });

  it("disarms past the exit, freeing the next corner", () => {
    expect(
      advanceGate({ ...base, gate: cleared, distanceM: T1.exitDistanceM + 0.01, speedMps: 12 }),
    ).toBeNull();
  });

  it("disarms on absolute distance, so lap 2's gate is not confused with lap 1's", () => {
    const lap2Exit = track.lapDistanceM + T1.exitDistanceM;
    const onLap2: RiderGate = { ...cleared, exitDistanceM: lap2Exit };
    expect(
      advanceGate({ ...base, gate: onLap2, distanceM: lap2Exit - 1, speedMps: 12 }),
    ).toBe(onLap2);
    expect(
      advanceGate({ ...base, gate: onLap2, distanceM: lap2Exit + 1, speedMps: 12 }),
    ).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/speedGates-test.ts --watchman=false`
Expected: FAIL — `advanceGate is not a function`, and TypeScript cannot resolve `RiderGate`.

- [ ] **Step 3: Add the type**

In `utilities/types.ts`, immediately above `RaceRider`:

```ts
/**
 * The gate a rider is serving. One at a time, deliberately: a held gate blocks
 * the next corner from arming, which is what makes "the wall persists past the
 * corner until met" fall out of the ordering rather than needing its own rule.
 */
export interface RiderGate {
  cornerIndex: number;
  /** True while the wall is on. Cleared by reaching the gate speed. */
  held: boolean;
  /**
   * Absolute, cumulative distance of the corner exit — not lap-local. Disarming
   * against an absolute distance is what keeps the rule free of lap-wrap cases.
   */
  exitDistanceM: number;
}
```

Add the field to `RaceRider`, after `attacking`:

```ts
  /** The speed gate being served, if any. */
  gate: RiderGate | null;
```

- [ ] **Step 4: Add `gate: null` to the rider factory**

In `game/testing/helpers.ts`, inside `makeRaceRider`'s returned object, after `attacking: false,`:

```ts
    gate: null,
```

- [ ] **Step 5: Write the state machine**

Append to `game/speedGates.ts`, and extend its imports:

```ts
import { nextCorner } from "@/game/lapPosition";
import type { RiderGate, Track, TrackCorner } from "@/utilities/types";
```

```ts
/** The corner a gate is serving. */
export function gateCorner(track: Track, gate: RiderGate): TrackCorner {
  const corner = track.corners.find((c) => c.index === gate.cornerIndex);
  if (!corner) {
    throw new Error(`gate names corner ${gate.cornerIndex}, which this track lacks`);
  }
  return corner;
}

export interface FreeGateInput {
  corner: TrackCorner;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * A gate the rider is already under, or one whose hold is too short for the
 * hardware to render. Neither walls nor sounds — a free gate is a non-event.
 */
export function isFreeGate(input: FreeGateInput): boolean {
  const { corner, speedMps, watts, massKg } = input;
  if (speedMps <= corner.gateSpeedMps) return true;
  return (
    secondsToGate({ watts, speedMps, gateSpeedMps: corner.gateSpeedMps, massKg }) <
    GATE_MIN_HOLD_SEC
  );
}

export interface GateAdvanceInput {
  track: Track;
  gate: RiderGate | null;
  distanceM: number;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * One step of the gate machine, evaluated against the position and speed the
 * rider has already reached. Returns the gate unchanged — by identity — when
 * nothing happened, so the reducer's structural sharing stays intact.
 */
export function advanceGate(input: GateAdvanceInput): RiderGate | null {
  const { track, gate, distanceM, speedMps, watts, massKg } = input;

  if (gate) {
    if (!gate.held) return distanceM > gate.exitDistanceM ? null : gate;
    const corner = gateCorner(track, gate);
    return speedMps <= corner.gateSpeedMps ? { ...gate, held: false } : gate;
  }

  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  if (distanceToEntryM > corner.gateLeadM) return null;

  return {
    cornerIndex: corner.index,
    held: !isFreeGate({ corner, speedMps, watts, massKg }),
    exitDistanceM: distanceM + distanceToEntryM + corner.arcLengthM,
  };
}
```

- [ ] **Step 6: Run the tests and watch them pass**

Run: `npx jest game/__tests__/speedGates-test.ts --watchman=false && npm run typecheck`
Expected: `speedGates-test.ts` PASS, 15 tests. `typecheck` reports `gate` missing on the rider literals in `game/raceReducer.ts` — that is Task 4's job. Everything else clean.

- [ ] **Step 7: Commit**

```bash
git add game/speedGates.ts game/__tests__/speedGates-test.ts utilities/types.ts game/testing/helpers.ts && git commit -m "feat(game): add the speed gate state machine"
```

---

### Task 4: The reducer rides the wall

Removes the speed ceiling. This is the task that makes bots subject to gates — through the same lines, with no bot-specific code.

**Files:**
- Modify: `game/raceReducer.ts` — imports, `initRaceState`, the rider map inside `tick`'s substep loop
- Test: `game/__tests__/raceReducer-test.ts`

**Interfaces:**
- Consumes: `advanceGate`, `GATE_WALL_GRADE_PCT` from Task 3; `RaceRider.gate` from Task 3.
- Produces: every `RaceRider` in `RaceState` carries a live `gate`. Task 5 reads the player's.

- [ ] **Step 1: Write the failing test**

In `game/__tests__/raceReducer-test.ts`, delete the `import { cornerTargetSpeedMps } from "@/game/cornering";` line and replace the whole `it("holds the corner ceiling regardless of watts", ...)` case with:

```ts
  it("arms and holds T1's gate on the opening descent", () => {
    // The arm point is 55 m; from the grid at 10 m/s on the −5% the player
    // reaches it around t=6 and is still shedding at t=9.
    const player = playerRider(run(init(), 9, 250));
    expect(player.gate).toEqual({
      cornerIndex: 1,
      held: true,
      exitDistanceM: track.corners[0].exitDistanceM,
    });
  });

  it("sheds speed under the wall until the gate is met", () => {
    let state = init();
    let slowest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 25; i += 1) {
      state = raceReducer(state, { type: "tick", watts: 250, dtSec: 1 });
      slowest = Math.min(slowest, playerRider(state).speedMps);
    }
    expect(slowest).toBeLessThanOrEqual(track.corners[0].gateSpeedMps);
    expect(playerRider(state).gate?.held ?? false).toBe(false);
  });

  it("subjects bots to the same wall through the same kernel", () => {
    const after = run(init(), 9, 250);
    expect(after.riders.every((r) => r.gate !== null)).toBe(true);
    expect(after.riders.some((r) => !r.isPlayer && r.gate?.held === true)).toBe(true);
  });

  it("carries the wall past the corner when the rider refuses to shed speed", () => {
    // 1200 W cannot be shed inside T1's 95 m lead, so the gate is still held
    // after the exit. Under the old ceiling this was impossible by
    // construction — the model braked whether the rider did or not.
    let state = init();
    let heldPastExit = false;
    for (let i = 0; i < 30; i += 1) {
      state = raceReducer(state, { type: "tick", watts: 1200, dtSec: 1 });
      const player = playerRider(state);
      if (player.gate?.held && player.distanceM > player.gate.exitDistanceM) {
        heldPastExit = true;
      }
    }
    expect(heldPastExit).toBe(true);
  });
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/raceReducer-test.ts --watchman=false`
Expected: FAIL — `player.gate` is `undefined`.

- [ ] **Step 3: Swap the ceiling for the wall**

In `game/raceReducer.ts`, replace the cornering import:

```ts
import { advanceGate, GATE_WALL_GRADE_PCT } from "@/game/speedGates";
```

and extend the `coursePhysics` import to bring in `SIM_CW_KG_PER_M`:

```ts
import { advanceVirtualSpeed, SIM_CW_KG_PER_M } from "@/game/coursePhysics";
```

Delete `import { brakeArmed, speedCeilingMps } from "@/game/cornering";`.

In `initRaceState`, add `gate: null,` to both the `player` literal and the `bots` map literal, after `attacking: false,`.

In `tick`, replace the body of the per-rider map from `const gradePct = ...` through `const distanceM = ...` with:

```ts
      // The gate machine reads the position and speed already reached, then the
      // wall it decides on is what this step integrates against. Bots run these
      // exact lines: a bot that attacks into a corner carries the wall out the
      // other side, same as the player.
      const gate = advanceGate({
        track,
        gate: rider.gate,
        distanceM: rider.distanceM,
        speedMps: rider.speedMps,
        watts: rider.watts,
        massKg: state.massKg,
      });
      const wall = gate?.held ?? false;

      // Nothing clamps speed. The wall is the only brake in racing.
      const speedMps = advanceVirtualSpeed({
        watts: rider.watts,
        gradePct: wall ? GATE_WALL_GRADE_PCT : gradeFor(track, rider.distanceM),
        massKg: state.massKg,
        speedMps: rider.speedMps,
        dt: stepSec,
        cwKgPerM: wall ? SIM_CW_KG_PER_M : draftedCwKgPerM(gapM, rider.skills),
      });
      const distanceM = rider.distanceM + speedMps * stepSec;
```

and add `gate` to the returned rider:

```ts
      return { ...rider, gate, speedMps, distanceM, effort, lapTimesSec, finishTimeSec };
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx jest game/ --watchman=false`
Expected: `raceReducer-test.ts` PASS. `cornering-test.ts` still passes — the module is now unused but not yet deleted, which is Task 8.

- [ ] **Step 5: Commit**

```bash
git add game/raceReducer.ts game/__tests__/raceReducer-test.ts && git commit -m "feat(game): ride the gate wall instead of a corner speed ceiling"
```

---

### Task 5: The write-side latency leads

The model is defined at the legs; the write leads it on both sides. **Preserve the ride-recorder wiring already in this hook** — this task touches the grade/write effect and the returned session object, nothing else.

**Files:**
- Modify: `game/speedGates.ts` — append `wallWritePending`
- Modify: `hooks/useRaceSession.ts` — `ComposeGradeInput`, `composeRaceGradePct`, `RaceSession`, the write effect
- Test: `game/__tests__/speedGates-test.ts`, `hooks/__tests__/useRaceSession.test.ts`

**Interfaces:**
- Consumes: `advanceGate`, `gateCorner`, `isFreeGate`, `secondsToGate`, the four gate constants.
- Produces:
  - `wallWritePending(input: { track: Track; gate: RiderGate | null; distanceM: number; speedMps: number; watts: number; massKg: number }): boolean`
  - `RaceSession.wallWrite: boolean`, `RaceSession.gateHeld: boolean`, `RaceSession.gateTargetKph: number | null`
  - `ComposeGradeInput.wall: boolean` replaces `ComposeGradeInput.braking`

- [ ] **Step 1: Write the failing tests**

Append to `game/__tests__/speedGates-test.ts`, adding `GATE_ONSET_LATENCY_SEC` and `wallWritePending` to the `@/game/speedGates` import:

```ts
describe("wallWritePending", () => {
  it("opens the write a full onset latency of travel ahead of the arm point", () => {
    const speedMps = 12;
    const writeFromM = armPointM - speedMps * GATE_ONSET_LATENCY_SEC;
    expect(
      wallWritePending({ ...base, gate: null, distanceM: writeFromM - 1, speedMps }),
    ).toBe(false);
    expect(
      wallWritePending({ ...base, gate: null, distanceM: writeFromM + 1, speedMps }),
    ).toBe(true);
  });

  it("stops driving the write once the gate itself has armed", () => {
    // From here `gate.held` owns the write, so this must not double-count.
    expect(
      wallWritePending({ ...base, gate: heldAtT1, distanceM: armPointM + 5, speedMps: 12 }),
    ).toBe(false);
  });

  it("never writes for a gate the rider will arrive under", () => {
    expect(
      wallWritePending({
        ...base,
        gate: null,
        distanceM: armPointM - 5,
        speedMps: T1.gateSpeedMps - 0.5,
      }),
    ).toBe(false);
  });
});
```

In `hooks/__tests__/useRaceSession.test.ts`, replace the `@/game/cornering` import with `import { GATE_WALL_GRADE_PCT } from "@/game/speedGates";`, rename `braking: false` to `wall: false` in `base`, and replace the two spike cases:

```ts
  it("overrides the terrain with the wall, never adds to it", () => {
    // Absolute, so a gate on a descent is still a wall. Additive composition
    // would put 22% on the trainer at the top of The Block's 8% climb.
    expect(composeRaceGradePct({ ...base, terrainPct: 8, wall: true }).gradePct).toBe(
      GATE_WALL_GRADE_PCT,
    );
    expect(composeRaceGradePct({ ...base, terrainPct: -5, wall: true }).gradePct).toBe(
      GATE_WALL_GRADE_PCT,
    );
  });

  it("zeroes the draft offset for the whole wall window", () => {
    const { gradePct, draftPct } = composeRaceGradePct({
      ...base,
      wall: true,
      shelter: 0.4,
      lastDraftPct: -1.5,
    });
    expect(draftPct).toBe(0);
    expect(gradePct).toBe(GATE_WALL_GRADE_PCT);
  });
```

and in the remaining `it("keeps the draft at a fraction of the spike", ...)` case, rename it to `"keeps the draft at a fraction of the wall"` and replace `BRAKE_GRADE_OFFSET_PCT` with `GATE_WALL_GRADE_PCT`.

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest game/__tests__/speedGates-test.ts hooks/__tests__/useRaceSession.test.ts --watchman=false`
Expected: FAIL — `wallWritePending is not a function`, and `composeRaceGradePct` still adds the old offset to the terrain.

- [ ] **Step 3: Add the write-side helper**

Append to `game/speedGates.ts`:

```ts
export interface WallWriteInput {
  track: Track;
  gate: RiderGate | null;
  distanceM: number;
  speedMps: number;
  watts: number;
  massKg: number;
}

/**
 * Is the wall write due *before* the gate itself arms?
 *
 * The write leads the model by `GATE_ONSET_LATENCY_SEC` so the wall lands on the
 * legs exactly at the arm point, where the model starts holding it. The alert
 * tone rides this edge, which is why the tone genuinely warns rather than
 * announcing a wall that already arrived.
 *
 * False once a gate exists — from there `gate.held` owns the write.
 *
 * The free-gate check runs against the rider's *current* speed, an onset
 * latency before they reach the arm point. If they change speed materially in
 * between, the write can open for a gate that then arms free. Bounded at one
 * latency of wall, and accepted for the prototype.
 */
export function wallWritePending(input: WallWriteInput): boolean {
  const { track, gate, distanceM, speedMps, watts, massKg } = input;
  if (gate) return false;

  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const toArmPointM = distanceToEntryM - corner.gateLeadM;
  if (toArmPointM > speedMps * GATE_ONSET_LATENCY_SEC) return false;

  return !isFreeGate({ corner, speedMps, watts, massKg });
}
```

- [ ] **Step 4: Rewrite the hook's grade composition**

In `hooks/useRaceSession.ts`, replace the `@/game/cornering` import with:

```ts
import {
  GATE_RELEASE_LATENCY_SEC,
  GATE_WALL_GRADE_PCT,
  gateCorner,
  secondsToGate,
  wallWritePending,
} from "@/game/speedGates";
```

Replace `ComposeGradeInput` and `composeRaceGradePct`:

```ts
export interface ComposeGradeInput {
  terrainPct: number;
  /** Is the wall being *written* — not whether the model is holding a gate. */
  wall: boolean;
  shelter: number;
  speedMps: number;
  massKg: number;
  kappa: number;
  lastDraftPct: number;
}

/**
 * The one grade field carries terrain, the gate wall and the draft offset.
 *
 * The wall *replaces* the other two rather than summing with them. It is an
 * absolute 14% because it is a brake, not a hill: adding it to The Block's 8%
 * climb would write 22%, past where hardware clamps silently. Zeroing the draft
 * for the whole write window keeps the wall clean; the model and the HUD stay
 * sheltered throughout, so only the feel changes.
 */
export function composeRaceGradePct(input: ComposeGradeInput): {
  gradePct: number;
  draftPct: number;
} {
  const { terrainPct, wall, shelter, speedMps, massKg, kappa, lastDraftPct } = input;

  if (wall) return { gradePct: GATE_WALL_GRADE_PCT, draftPct: 0 };

  const desired = draftGradeOffsetPct(shelter, speedMps, massKg, kappa);
  const draftPct = quantiseDraftOffsetPct(desired, lastDraftPct);
  return { gradePct: terrainPct + draftPct, draftPct };
}
```

Add three fields to `RaceSession`, after `shelter`:

```ts
  /** True while the wall is written. Drives the alert tone and the HUD cue. */
  wallWrite: boolean;
  /** True while the model holds a gate. Its falling edge is the confirm tone. */
  gateHeld: boolean;
  /** The gate being served, in kph, or null when there is none to show. */
  gateTargetKph: number | null;
```

- [ ] **Step 5: Add the release latch and drive the new state**

In `useRaceSession`, alongside the existing `lastDraftPct` ref and `gradePct` / `shelter` state:

```ts
  /** The corner whose release write has already gone out. One shot per gate. */
  const releaseLatch = useRef<number | null>(null);
  const [wallWrite, setWallWrite] = useState(false);
  const [gateHeld, setGateHeld] = useState(false);
  const [gateTargetKph, setGateTargetKph] = useState<number | null>(null);
```

Replace the body of the write `useEffect` (the one that ends in `onSimParameters?.({...})`) with:

```ts
    if (ended) return;

    const gate = player.gate;
    if (gate === null) releaseLatch.current = null;

    const held = gate?.held ?? false;
    const corner = gate ? gateCorner(track, gate) : null;

    // Fire the release a latency early, projected off the real integrator, so
    // the legs come free at the moment the model reaches the gate. Latched:
    // a surge after this point buys early relief rather than re-arming a wall.
    if (
      gate &&
      corner &&
      held &&
      releaseLatch.current !== gate.cornerIndex &&
      secondsToGate({
        watts: player.watts,
        speedMps: player.speedMps,
        gateSpeedMps: corner.gateSpeedMps,
        massKg: state.massKg,
      }) <= GATE_RELEASE_LATENCY_SEC
    ) {
      releaseLatch.current = gate.cornerIndex;
    }

    const released = gate !== null && releaseLatch.current === gate.cornerIndex;
    const pending = wallWritePending({
      track,
      gate,
      distanceM: player.distanceM,
      speedMps: player.speedMps,
      watts: player.watts,
      massKg: state.massKg,
    });
    const wall = (pending || held) && !released;

    const gapM = gapAheadM(state, player.riderId);
    const nextShelter = wall ? 0 : effectiveShelter(gapM, player.skills);
    const terrainPct = trackGradeAt(player.distanceM);

    const { gradePct: next, draftPct } = composeRaceGradePct({
      terrainPct,
      wall,
      shelter: nextShelter,
      speedMps: player.speedMps,
      massKg: state.massKg,
      kappa: state.draftGainKappa,
      lastDraftPct: lastDraftPct.current,
    });

    // The cue tracks the write, so it appears with the alert tone rather than
    // with the wall it is warning about.
    const served = corner ?? nextCorner(track, player.distanceM).corner;
    lastDraftPct.current = draftPct;
    setShelter(nextShelter);
    setGradePct(next);
    setWallWrite(wall);
    setGateHeld(held);
    setGateTargetKph(wall || held ? mpsToKph(served.gateSpeedMps) : null);

    // Dedup, indication gating and desired-to-applied reconciliation all live in
    // the BLE layer. This hook writes what it wants and does not rate-limit.
    onSimParameters?.({
      gradePct: next,
      crr: SIM_CRR,
      cw: SIM_CW_KG_PER_M, // pinned — `cw` is not honoured, the grade carries the draft
      windSpeedMps: 0,
    });
```

Add `import { nextCorner } from "@/game/lapPosition";` to the imports. Then extend the returned `useMemo` to carry the three new fields, keeping `snapshotRecording` exactly as it is:

```ts
  return useMemo(
    () => ({
      state,
      gradePct,
      shelter,
      wallWrite,
      gateHeld,
      gateTargetKph,
      snapshotRecording,
      pause,
      resume,
      end,
    }),
    [
      state,
      gradePct,
      shelter,
      wallWrite,
      gateHeld,
      gateTargetKph,
      snapshotRecording,
      pause,
      resume,
      end,
    ],
  );
```

- [ ] **Step 6: Run the tests and watch them pass**

Run: `npx jest game/ hooks/ --watchman=false && npm run typecheck`
Expected: PASS. `typecheck` clean.

- [ ] **Step 7: Commit**

```bash
git add game/speedGates.ts game/__tests__/speedGates-test.ts hooks/useRaceSession.ts hooks/__tests__/useRaceSession.test.ts && git commit -m "feat(race): lead the gate wall write by the trainer's actuation latency"
```

---

### Task 6: The two tones

**Files:**
- Verify: `package.json` — `expo-audio` dependency
- Create: `assets/sounds/gate-arm.wav`, `assets/sounds/gate-clear.wav` (silent placeholders)
- Create: `hooks/useGateAudio.ts`
- Test: `hooks/__tests__/useGateAudio.test.ts`

**Interfaces:**
- Consumes: `RaceSession.wallWrite` and `RaceSession.gateHeld` from Task 5.
- Produces: `useGateAudio(input: { wallWrite: boolean; gateHeld: boolean }): void`

- [ ] **Step 1: Confirm the dependency**

Run: `node -e "console.log(require('./package.json').dependencies['expo-audio'])"`
Expected: a version string. If it prints `undefined`, run `npx expo install expo-audio` first. Either way this needs a native rebuild (`npx expo run:ios`) before it works on hardware — a Metro reload is not enough.

- [ ] **Step 2: Create the placeholder assets**

100 ms of silence each, so the bundle builds before the real audio lands:

```bash
mkdir -p assets/sounds && node -e "
const fs = require('fs');
const rate = 8000, samples = 800, data = Buffer.alloc(samples * 2);
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
h.write('data', 36); h.writeUInt32LE(data.length, 40);
for (const name of ['gate-arm', 'gate-clear'])
  fs.writeFileSync('assets/sounds/' + name + '.wav', Buffer.concat([h, data]));
console.log('wrote 2 placeholder wavs');
"
```

- [ ] **Step 3: Write the failing test**

Create `hooks/__tests__/useGateAudio.test.ts`:

```ts
import { renderHook } from "@testing-library/react-native";

// Keyed on call order rather than on the required asset: `useGateAudio` calls
// `useAudioPlayer` exactly twice per render, alert first. That holds however
// jest-expo chooses to resolve a `.wav`, which a source-keyed mock does not.
jest.mock("expo-audio", () => {
  const alert = { play: jest.fn(), seekTo: jest.fn() };
  const confirm = { play: jest.fn(), seekTo: jest.fn() };
  let call = 0;
  return {
    __tones: { alert, confirm },
    useAudioPlayer: () => (call++ % 2 === 0 ? alert : confirm),
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
  };
});

import { useGateAudio } from "@/hooks/useGateAudio";

const { alert, confirm } = (
  jest.requireMock("expo-audio") as {
    __tones: {
      alert: { play: jest.Mock; seekTo: jest.Mock };
      confirm: { play: jest.Mock; seekTo: jest.Mock };
    };
  }
).__tones;

const mount = () =>
  renderHook((props: { wallWrite: boolean; gateHeld: boolean }) => useGateAudio(props), {
    initialProps: { wallWrite: false, gateHeld: false },
  });

beforeEach(() => {
  for (const tone of [alert, confirm]) {
    tone.play.mockClear();
    tone.seekTo.mockClear();
  }
});

describe("useGateAudio", () => {
  it("sounds the alert on the rising edge of the wall write, once", () => {
    const { rerender } = mount();
    expect(alert.play).not.toHaveBeenCalled();

    rerender({ wallWrite: true, gateHeld: false });
    expect(alert.play).toHaveBeenCalledTimes(1);

    rerender({ wallWrite: true, gateHeld: true });
    expect(alert.play).toHaveBeenCalledTimes(1);
  });

  it("seeks to the start so a second lap is not swallowed", () => {
    const { rerender } = mount();

    rerender({ wallWrite: true, gateHeld: false });
    rerender({ wallWrite: false, gateHeld: false });
    rerender({ wallWrite: true, gateHeld: false });

    expect(alert.seekTo).toHaveBeenCalledTimes(2);
    expect(alert.play).toHaveBeenCalledTimes(2);
  });

  it("sounds the confirmation when the model clears the gate", () => {
    const { rerender } = mount();

    rerender({ wallWrite: true, gateHeld: true });
    expect(confirm.play).not.toHaveBeenCalled();

    rerender({ wallWrite: false, gateHeld: false });
    expect(confirm.play).toHaveBeenCalledTimes(1);
  });

  it("stays silent for a free gate — held never rises, so nothing clears", () => {
    const { rerender } = mount();

    rerender({ wallWrite: true, gateHeld: false });
    rerender({ wallWrite: false, gateHeld: false });
    expect(confirm.play).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 4: Run the test and watch it fail**

Run: `npx jest hooks/__tests__/useGateAudio.test.ts --watchman=false`
Expected: FAIL — `Cannot find module '@/hooks/useGateAudio'`.

- [ ] **Step 5: Write the hook**

Create `hooks/useGateAudio.ts`:

```ts
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";

const GATE_ARM = require("../assets/sounds/gate-arm.wav");
const GATE_CLEAR = require("../assets/sounds/gate-clear.wav");

export interface GateAudioInput {
  /** The write edge — the alert leads the wall by the actuation latency. */
  wallWrite: boolean;
  /** The model edge — the confirmation coincides with the felt release. */
  gateHeld: boolean;
}

/**
 * The two gate tones, fired off edges rather than levels.
 *
 * They are deliberately asymmetric. The alert rides the *write*, so it lands a
 * full onset latency before the wall reaches the legs — a warning has to lead.
 * The confirmation rides the *model clear*, which is also when the release
 * write reaches the legs — a confirmation has to coincide.
 */
export function useGateAudio({ wallWrite, gateHeld }: GateAudioInput): void {
  const alert = useAudioPlayer(GATE_ARM);
  const confirm = useAudioPlayer(GATE_CLEAR);
  const wasWriting = useRef(false);
  const wasHeld = useRef(false);

  // A rider on a trainer has their phone muted; a gate cue they cannot hear is
  // the whole mechanic gone.
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true });
  }, []);

  useEffect(() => {
    if (wallWrite && !wasWriting.current) {
      alert.seekTo(0);
      alert.play();
    }
    wasWriting.current = wallWrite;
  }, [wallWrite, alert]);

  useEffect(() => {
    if (!gateHeld && wasHeld.current) {
      confirm.seekTo(0);
      confirm.play();
    }
    wasHeld.current = gateHeld;
  }, [gateHeld, confirm]);
}
```

- [ ] **Step 6: Run the tests and watch them pass**

Run: `npx jest hooks/__tests__/useGateAudio.test.ts --watchman=false && npm run typecheck`
Expected: PASS, 4 tests.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json assets/sounds hooks/useGateAudio.ts hooks/__tests__/useGateAudio.test.ts && git commit -m "feat(race): sound the gate alert and confirmation through expo-audio"
```

---

### Task 7: The gate cue on the HUD

**Files:**
- Create: `components/race/GateCue.tsx`
- Modify: `app/raceRide.tsx`
- Test: `components/race/__tests__/GateCue.test.tsx`

**Interfaces:**
- Consumes: `RaceSession.wallWrite`, `.gateHeld`, `.gateTargetKph` from Task 5; `useGateAudio` from Task 6.
- Produces: `GateCue({ targetKph, speedKph }: { targetKph: number; speedKph: number })`

- [ ] **Step 1: Write the failing test**

Create `components/race/__tests__/GateCue.test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { GateCue } from "@/components/race/GateCue";
import { HUD } from "@/constants/hud";

const colourOf = (node: { props: { style: unknown } }): string | undefined =>
  ([] as { color?: string }[])
    .concat(node.props.style as { color?: string }[])
    .reduce<string | undefined>((found, s) => s?.color ?? found, undefined);

describe("GateCue", () => {
  it("shows the gate and the current speed, both whole kph", () => {
    const { getByText } = render(<GateCue targetKph={18} speedKph={31.4} />);
    expect(getByText("18")).toBeTruthy();
    expect(getByText("31")).toBeTruthy();
  });

  it("burns the current speed while the rider is over the gate", () => {
    const { getByText } = render(<GateCue targetKph={18} speedKph={31.4} />);
    expect(colourOf(getByText("31"))).toBe(HUD.over);
  });

  it("turns it to the accent once the gate is met", () => {
    // 17 against an 18 gate, so the two figures stay distinguishable by text.
    const { getByText } = render(<GateCue targetKph={18} speedKph={17} />);
    expect(colourOf(getByText("17"))).toBe(HUD.accent);
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest components/race/__tests__/GateCue.test.tsx --watchman=false`
Expected: FAIL — `Cannot find module '@/components/race/GateCue'`.

- [ ] **Step 3: Write the component**

Create `components/race/GateCue.tsx`:

```tsx
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

/**
 * The gate readout, on screen only while the wall is written — so it arrives
 * with the alert tone rather than with the wall it is warning about.
 *
 * The target is fixed; the colour lives on the current speed, because that is
 * the number the rider is steering. Over the gate it burns; at or under it, it
 * goes to the accent and the rider knows the tone is coming.
 */
export function GateCue({
  targetKph,
  speedKph,
}: {
  targetKph: number;
  speedKph: number;
}) {
  const met = speedKph <= targetKph;

  return (
    <View
      style={styles.wrap}
      pointerEvents="none"
      accessibilityLabel={`speed gate ${Math.round(targetKph)} kph`}
    >
      <Text style={styles.label}>GATE</Text>
      <Text style={styles.target}>{Math.round(targetKph)}</Text>
      <Text style={[styles.speed, { color: met ? HUD.accent : HUD.over }]}>
        {Math.round(speedKph)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    alignSelf: "center",
    top: "34%",
    alignItems: "center",
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: HUD.sunken,
    borderWidth: 1,
    borderColor: HUD.pillAccent.border,
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.4,
    color: HUD.muted,
  },
  target: {
    fontFamily: HUD_MONO,
    fontSize: 48,
    lineHeight: 54,
    color: HUD.accent,
  },
  speed: {
    fontFamily: HUD_MONO,
    fontSize: 22,
    letterSpacing: 1.2,
  },
});
```

- [ ] **Step 4: Run the test and watch it pass**

Run: `npx jest components/race/__tests__/GateCue.test.tsx --watchman=false`
Expected: PASS, 3 tests.

- [ ] **Step 5: Wire it into the race screen**

In `app/raceRide.tsx`, add the imports:

```ts
import { GateCue } from "@/components/race/GateCue";
import { useGateAudio } from "@/hooks/useGateAudio";
```

Extend the session destructure:

```ts
  const { state, shelter, wallWrite, gateHeld, gateTargetKph, pause, resume } = session;
```

Add the audio hook immediately after it:

```ts
  useGateAudio({ wallWrite, gateHeld });
```

Inside the `<View style={styles.hud} pointerEvents="none">` block, directly after `<RaceHud ... />`:

```tsx
          {gateTargetKph !== null ? (
            <GateCue targetKph={gateTargetKph} speedKph={mpsToKph(player.speedMps)} />
          ) : null}
```

- [ ] **Step 6: Run the whole suite**

Run: `npm test && npm run typecheck`
Expected: PASS. `app/__tests__/raceRide.test.tsx` must still pass — if it fails on a missing `expo-audio` native module, add `jest.mock("expo-audio", () => ({ useAudioPlayer: () => ({ play: jest.fn(), seekTo: jest.fn() }), setAudioModeAsync: jest.fn() }));` at the top of that test file, above its other imports.

- [ ] **Step 7: Commit**

```bash
git add components/race/GateCue.tsx components/race/__tests__/GateCue.test.tsx app/raceRide.tsx app/__tests__/raceRide.test.tsx && git commit -m "feat(race): show the gate target and current speed while the wall is written"
```

---

### Task 8: Retire cornering

Nothing has read `game/cornering.ts` since Task 5. This deletes it and the two rider traits that only it consumed.

**Files:**
- Delete: `game/cornering.ts`, `game/__tests__/cornering-test.ts`
- Modify: `game/racingSkills.ts` — drop `lateralGrip`, `maxDecel` and their four endpoint constants
- Modify: `game/__tests__/racingSkills-test.ts` — drop the cases for them
- Modify: `CLAUDE.md` — the glossary block

**Interfaces:**
- Consumes: nothing. This task only removes.
- Produces: `game/racingSkills.ts` exports `BASELINE_SKILLS`, `SKILL_LEVEL_MIN`, `SKILL_LEVEL_MAX`, `SHELTER_CAPTURE_AT_ZERO`, `SHELTER_CAPTURE_AT_ONE`, `REACTION_LATENCY_AT_ZERO_SEC`, `REACTION_LATENCY_AT_ONE_SEC`, `shelterCapture`, `reactionLatency`.

- [ ] **Step 1: Delete the module and its test**

```bash
git rm game/cornering.ts game/__tests__/cornering-test.ts
```

- [ ] **Step 2: Run the suite to confirm nothing depended on it**

Run: `npm test -- --watchman=false && npm run typecheck`
Expected: `racingSkills-test.ts` still passes (it imports from `racingSkills`, not `cornering`). Nothing else fails. If anything does, a Task 4–5 call site was missed — fix it before continuing.

- [ ] **Step 3: Remove the two dead trait functions**

In `game/racingSkills.ts`, delete `CORNER_GRIP_AT_ZERO_MPS2`, `CORNER_GRIP_AT_ONE_MPS2`, `BRAKE_DECEL_AT_ZERO_MPS2`, `BRAKE_DECEL_AT_ONE_MPS2`, `lateralGrip` and `maxDecel`. Replace the comment block above the surviving endpoints with:

```ts
// Endpoints are anchored to measured riders, never reverse-engineered from what
// baseline should feel like. If a baseline value comes out wrong, the endpoints
// were wrong — moving them to fix a baseline breaks the whole scale.
//
// `braking` and `cornering` have no endpoints any more: speed gates are
// authored per corner and the wall is the only brake, so nothing reads them.
// They stay on `RacingSkills` because reverting this prototype should not also
// have to rebuild field generation. If gates stay, either give the two traits a
// role in the gate model or drop them from the type.
```

In `game/__tests__/racingSkills-test.ts`, delete every assertion naming `lateralGrip`, `maxDecel`, `CORNER_GRIP_*` or `BRAKE_DECEL_*`, and the now-unused imports. Keep the `shelterCapture`, `reactionLatency`, clamping and `BASELINE_SKILLS` cases. Where a case asserted "one trait, one quantity" by pairing a cornering-only reader with a braking-only one, rewrite it against the two surviving readers:

```ts
  it("reads one trait each — a drafting specialist gains no reaction latency", () => {
    const draftOnly = { braking: 0, cornering: 0, drafting: 100, attacking: 0 };
    expect(shelterCapture(draftOnly)).toBe(SHELTER_CAPTURE_AT_ONE);
    expect(reactionLatency(draftOnly)).toBe(REACTION_LATENCY_AT_ZERO_SEC);
  });
```

- [ ] **Step 4: Update the glossary**

In `CLAUDE.md`, inside the `<!-- glossary:start -->` block, delete the **braking zone** entry entirely and add these two, keeping the block's alphabetical-by-topic grouping near the other racing terms:

```markdown
- **speed gate** — a per-corner speed a rider must reach before the resistance wall
  releases. Nothing clamps speed; the wall is the only brake.
  `game/speedGates.ts#GATE_WALL_GRADE_PCT`
- **gate lead** — authored road before a corner over which the wall is held; the knob
  that decides whether a gate is passable. `tracks/types.ts#TrackElement`
```

Also update the **corner** entry, which still describes radius as driving speed:

```markdown
- **corner** — a turn of fixed radius and signed angle. Radius drives the geometry;
  the speed a rider must reach through it is authored, not derived.
  `tracks/geometry.ts#trackPolyline`
```

- [ ] **Step 5: Run everything**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all PASS, including `scripts/__tests__/glossary.test.ts` — it resolves every glossary citation, so a typo in Step 4 fails there.

- [ ] **Step 6: Commit**

```bash
git add -A game/racingSkills.ts game/__tests__/racingSkills-test.ts CLAUDE.md && git commit -m "refactor(game): retire cornering physics and its two dead traits"
```

---

## Verification

After Task 8, before calling this done:

- [ ] `npm test` — full suite green
- [ ] `npm run typecheck` — clean
- [ ] `npm run lint` — clean
- [ ] `grep -rn "cornering\.ts\|speedCeilingMps\|brakeArmed\|BRAKE_GRADE_OFFSET_PCT" app components game hooks tracks utilities` returns nothing outside `docs/`
- [ ] Replace the placeholder WAVs in `assets/sounds/` with real audio
- [ ] `npx expo run:ios` — a native rebuild is required for `expo-audio`; a Metro reload is not enough
- [ ] Ride a race on the simulated trainer (Settings → Devices, `__DEV__` only) and confirm by hand: the cue and alert arrive before the wall on the run to T1, the confirmation lands as the resistance drops, T2 is the same shape but shorter, and T3 and T4 are silent — two gates a lap, not four

## Known looseness, accepted for the prototype

Do not "fix" these without saying so — each is a deliberate call recorded in the spec:

- A surge after the release write has latched buys up to ~2.9 s of early relief. The model clears late while the legs are already free.
- `wallWritePending` free-checks against the speed one onset latency before the arm point, so the write can open for a gate that then arms free — an alert tone with a short wall and no confirmation.
- T3 and T4 never wall, at any realistic power. Two live gates per lap is the design; four accelerations per 1200 m lap is unrideable.
- At ~550 W both live gates overrun their lead and the wall carries into the corner. That is the punishment for attacking into a braking zone.
