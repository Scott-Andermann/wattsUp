# Racing Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A rideable 6-lap criterium race on The Block — the player against seven bots — with corner braking enforced by the model and felt through a grade spike, and drafting modelled as reduced `cw` and felt as a speed-scaled negative grade offset.

**Architecture:** A fourth reducer beside `rideReducer` / `courseReducer` / `freeRideReducer`. Pure rules in `game/`, authored track domain in `tracks/`, one React hook binding the 1 Hz clock to the reducer and the composed grade to the trainer, two screens. `advanceVirtualSpeed` is the single physics kernel for player and bots alike. `raceReducer` sub-steps internally at 0.1 s; randomness is a seeded `mulberry32` cursor carried in reducer state and consumed only on the 1 Hz tactical phase.

**Tech Stack:** TypeScript, Jest, Expo / React Native, expo-router, `react-native-svg`, `react-native-reanimated`, FTMS over `react-native-ble-plx`.

**Spec:** `docs/superpowers/specs/2026-08-04-racing-mode-design.md` — **read it first.** Research anchors: `docs/research/ftms-trainer-response.md`, `docs/research/software-simulated-draft.md`, `docs/research/draft-grade-perceptibility.md`. Map issue [#5](https://github.com/Scott-Andermann/wattsUp/issues/5).

---

## Global Constraints

Every task's requirements implicitly include this section.

- **`game/` purity is non-negotiable** (`game/CLAUDE.md`): no React, no `services/` import, no `Date.now()`, no `new Date()`, no `Math.random()`. Time arrives as `dtSec`; randomness is `mulberry32` from `game/storySignature.ts`, seeded off a number passed in.
- **Every tuning number is an exported constant.** Never inline one at a call site. Tests pin the constant a rule depends on, not just its current output.
- **Tests are exact.** No tolerances, no snapshots, no ranges — there is no clock and no randomness in `game/`. A test that needs a tolerance means a rule leaked out of the layer. Floating-point comparisons use `toBeCloseTo` with an explicit precision, which is a formatting concession, not a tolerance on the rule.
- **Test layout:** `game/__tests__/<module>-test.ts` and `tracks/__tests__/<module>-test.ts` (hyphen, matching the existing files). Component and hook tests are `<dir>/__tests__/<Name>.test.tsx`.
- **TDD, no exceptions** (root `CLAUDE.md`): failing test → run it and see it fail → minimal implementation → green → commit. One logical commit per task, conventional prefix.
- **Never claim a change works without running `npm test` and `npm run typecheck`.** Both must pass before a task is done. `npm run lint` before the phase checkpoints.
- **Fixtures come from `game/testing/helpers.ts`.** Add race factories there rather than hand-rolling state in test files.
- **Glossary is load-bearing.** A term lands in the root `CLAUDE.md` glossary in the **same commit** as the code its citation resolves against, or `scripts/__tests__/glossary-test.ts` fails. The per-task glossary rows are listed in each task.
- **No new BLE write-safety work.** Indication gating, the 800 ms timeout and desired→applied simulation reconciliation landed in [#26](https://github.com/Scott-Andermann/wattsUp/pull/26). Racing writes through `trainer.setDesiredSim` and inherits all of it. There is no `SIM_WRITE_MIN_INTERVAL_MS` any more — do not reintroduce one.
- **No rubber-banding, at any seam.** Nothing in `botTactics` or difficulty generation may read the player's current position, gap or power. Bot FTP scales off player FTP **at race start only**.
- **No lateral dimension.** Riders are a 1-D string. Drawing them apart is the screen's business and must never feed back into physics.
- **κ (draft gain) is wire-only.** The model half always runs at κ = 1. If κ ever reaches `advanceVirtualSpeed`, the single-kernel invariant is broken.
- **Do not move a `racingSkills` endpoint to make a baseline value feel right.** If baseline feels wrong, the endpoints were wrong.
- **Out of scope, do not build:** avatar progression, `aero`/`breakaway` traits, crashes, primes, team tactics, multiple tracks, a braking-zone indicator, a race-specific history card, a home-screen race card, effort-set / capacity-bracket / course-record integration.

---

## File structure

| File | Responsibility |
|---|---|
| `tracks/derive.ts` | **NEW** `deriveTrack(authored) → Track`: 1-D segment list, corner table, lap distance |
| `tracks/types.ts` | landed — authoring format only |
| `tracks/geometry.ts` | landed — polyline, validation, projection |
| `tracks/theBlock.ts` | landed — `THE_BLOCK` |
| `game/racingSkills.ts` | **NEW** the whole trait → physics boundary; nothing else reads a trait's meaning |
| `game/raceFormat.ts` | **NEW** laps, field size, grid, substep, difficulty ladder, field generation |
| `game/lapPosition.ts` | **NEW** wrapped position lookup — the `courseTracker` analogue |
| `game/cornering.ts` | **NEW** corner target speed, braking zone, ceiling, spike/release scheduling |
| `game/drafting.ts` | **NEW** gap curve, shelter, model `cw`, wire Δg with κ, dead-band |
| `game/botTactics.ts` | **NEW** state machine, overlays, attack detection, chase roll |
| `game/raceReducer.ts` | **NEW** the race: sub-stepped fold over eight riders |
| `game/raceCommit.ts` | **NEW** `buildRaceCommit`, `raceSignature` |
| `game/raceHarness.ts` | **NEW** headless seeded difficulty harness |
| `game/coursePhysics.ts` | **MODIFY** `advanceVirtualSpeed` gains optional `cwKgPerM` |
| `game/testing/helpers.ts` | **MODIFY** race fixtures |
| `utilities/types.ts` | **MODIFY** `Track`, `TrackCorner`, `RacingSkills`, `RaceState`, `RaceAction`, `RaceRider`, `RaceResult`, `RaceRiderResult`, `RaceDifficulty`, `raceResult` on commit types |
| `game/types.ts` | **MODIFY** `BotState`, tactical internals |
| `hooks/useRaceSession.ts` | **NEW** 1 Hz clock → reducer → composed grade write |
| `app/race.tsx` | **NEW** setup: track, laps, field, difficulty, seed, Start |
| `app/raceRide.tsx` | **NEW** the race screen |
| `app/(tabs)/rideHub.tsx` | **MODIFY** fourth `RideCard`, replacing the `__DEV__` prototype card |
| `app/(tabs)/settings.tsx` or the Devices panel | **MODIFY** `__DEV__` κ control |
| `components/race/*` | **MODIFY** promote from `components/race/prototype/`, delete the canned feed |
| `components/history/RideRow` | **MODIFY** one clause: `3rd of 8` when `raceResult` is present |
| `app/raceProto.tsx` | **DELETE** at task 12 |

---

## Sequencing, and the checkpoint that matters

Tasks 1–7 are pure modules with no rideable output. Tasks 8–12 assemble a **rideable race** — a full eight-rider field on The Block, with braking and drafting written to the trainer — using bots that ride a constant pace. **Task 12 is the checkpoint the whole slice exists for:** ride it and answer whether the braking spike and the draft offset feel good. Tasks 13–15 make the field tactical. Task 16 settles up.

Do not reorder tactics ahead of the checkpoint. A pack of constant-pace bots is enough to feel a draft and a corner; tactics are not.

---

## Task 1: `tracks/derive.ts` — the corner table

Turns `AuthoredTrack` into the derived `Track` the physics reads: cumulative distances, a flat grade profile and the corner table. `tracks/geometry.ts` already derives the *drawing*; this derives the *riding*.

**Files:**
- Create: `tracks/derive.ts`
- Modify: `utilities/types.ts`
- Test: `tracks/__tests__/derive-test.ts`

**Interfaces:**
- Consumes: `AuthoredTrack`, `TrackElement` from `tracks/types.ts`; `elementLengthM`, `validateTrack`, `trackPolyline` from `tracks/geometry.ts`.
- Produces:
  - `TrackCorner { index, entryDistanceM, exitDistanceM, radiusM, turnDeg, arcLengthM, gradePct }` in `utilities/types.ts`
  - `TrackSegment { startM, lengthM, gradePct }` in `utilities/types.ts`
  - `Track { slug, name, description, lapDistanceM, segments, corners, elevationGainM }` in `utilities/types.ts`
  - `deriveTrack(authored: AuthoredTrack): Track` in `tracks/derive.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tracks/__tests__/derive-test.ts
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { AuthoredTrack } from "@/tracks/types";

const TWO_CORNERS: AuthoredTrack = {
  slug: "t",
  name: "T",
  description: "",
  elements: [
    { kind: "straight", m: 100, pct: 2 },
    { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
    { kind: "straight", m: 50, pct: -2 },
  ],
};

describe("deriveTrack", () => {
  it("lays segments end to end from the start/finish line", () => {
    const track = deriveTrack(TWO_CORNERS);
    expect(track.segments.map((s) => s.startM)).toEqual([0, 100, 100 + 10 * (Math.PI / 2)]);
    expect(track.segments[0]).toEqual({ startM: 0, lengthM: 100, gradePct: 2 });
  });

  it("sums element lengths into lapDistanceM", () => {
    const track = deriveTrack(TWO_CORNERS);
    expect(track.lapDistanceM).toBeCloseTo(100 + 10 * (Math.PI / 2) + 50, 6);
  });

  it("numbers corners from 1 and records entry, exit and arc", () => {
    const [t1] = deriveTrack(TWO_CORNERS).corners;
    expect(t1.index).toBe(1);
    expect(t1.entryDistanceM).toBe(100);
    expect(t1.arcLengthM).toBeCloseTo(10 * (Math.PI / 2), 6);
    expect(t1.exitDistanceM).toBeCloseTo(100 + 10 * (Math.PI / 2), 6);
    expect(t1.radiusM).toBe(10);
    expect(t1.turnDeg).toBe(90);
    expect(t1.gradePct).toBe(0);
  });

  it("derives The Block's four corners with their authored radii", () => {
    const track = deriveTrack(THE_BLOCK);
    expect(track.corners.map((c) => c.radiusM)).toEqual([8, 18, 40, 12]);
    expect(track.lapDistanceM).toBeCloseTo(1200.5, 1);
  });

  it("counts elevation gain from positive-grade segments only", () => {
    // The Block: 150 m at 8% = 12.0 m. Nothing else climbs.
    expect(deriveTrack(THE_BLOCK).elevationGainM).toBeCloseTo(12, 6);
  });

  it("throws on a track that does not close", () => {
    const open: AuthoredTrack = {
      ...TWO_CORNERS,
      elements: [{ kind: "straight", m: 100, pct: 0 }],
    };
    expect(() => deriveTrack(open)).toThrow(/does not close/i);
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest tracks/__tests__/derive-test.ts`
Expected: FAIL — `Cannot find module '@/tracks/derive'`.

- [ ] **Step 3: Add the derived types**

In `utilities/types.ts`, in a new section beside the course types:

```ts
// ---------------------------------------------------------------------------
// Tracks: the derived side. `tracks/types.ts` owns the authored side.
// ---------------------------------------------------------------------------

/** One authored element flattened onto the lap's distance axis. */
export interface TrackSegment {
  startM: number;
  lengthM: number;
  gradePct: number;
}

/**
 * A corner as the physics reads it. `radiusM` is the physical primitive —
 * there is no severity dial anywhere in the model.
 */
export interface TrackCorner {
  /** 1-based — "T1". */
  index: number;
  /** Where braking must be finished. */
  entryDistanceM: number;
  exitDistanceM: number;
  radiusM: number;
  /** Signed: positive right, negative left. */
  turnDeg: number;
  /** How long the speed ceiling holds. */
  arcLengthM: number;
  gradePct: number;
}

/** One lap. Laps wrap rather than expand, so there is only ever one of these. */
export interface Track {
  slug: string;
  name: string;
  description: string;
  lapDistanceM: number;
  segments: TrackSegment[];
  corners: TrackCorner[];
  elevationGainM: number;
}
```

- [ ] **Step 4: Implement `deriveTrack`**

```ts
// tracks/derive.ts
import type { Track, TrackCorner, TrackSegment } from "@/utilities/types";
import { elementLengthM, trackPolyline, validateTrack } from "@/tracks/geometry";
import type { AuthoredTrack } from "@/tracks/types";

/**
 * Flattens authored elements onto the lap's distance axis and pulls out the
 * corner table. Drawing is `trackPolyline`'s job and never enters these types.
 *
 * A lap that does not close throws. The polyline is drawing; the 1-D distances
 * here are what the physics rides, so auto-closing would make the map lie about
 * the distance the rider actually covers, by an amount nobody can see.
 */
export function deriveTrack(authored: AuthoredTrack): Track {
  const geometry = trackPolyline(authored);
  const validation = validateTrack(authored, geometry);
  if (!validation.ok) {
    throw new Error(
      `Track "${authored.slug}" does not close: ${validation.errors.join("; ")}`
    );
  }

  const segments: TrackSegment[] = [];
  const corners: TrackCorner[] = [];
  let startM = 0;

  for (const el of authored.elements) {
    const lengthM = elementLengthM(el);
    segments.push({ startM, lengthM, gradePct: el.pct });

    if (el.kind === "corner") {
      corners.push({
        index: corners.length + 1,
        entryDistanceM: startM,
        exitDistanceM: startM + lengthM,
        radiusM: el.r,
        turnDeg: el.turnDeg,
        arcLengthM: lengthM,
        gradePct: el.pct,
      });
    }

    startM += lengthM;
  }

  const elevationGainM = segments.reduce(
    (sum, s) => (s.gradePct > 0 ? sum + (s.lengthM * s.gradePct) / 100 : sum),
    0
  );

  return {
    slug: authored.slug,
    name: authored.name,
    description: authored.description,
    lapDistanceM: startM,
    segments,
    corners,
    elevationGainM,
  };
}
```

If `validateTrack`'s current signature differs from `(authored, geometry)`, call it as it is actually declared in `tracks/geometry.ts` — do not change that function.

- [ ] **Step 5: Run the test and watch it pass**

Run: `npx jest tracks/__tests__/derive-test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Full suite and typecheck**

```bash
npm test && npm run typecheck
```

- [ ] **Step 7: Commit**

```bash
git add tracks/derive.ts tracks/__tests__/derive-test.ts utilities/types.ts
git commit -m "feat: derive the track corner table and distance profile"
```

---

## Task 2: `game/racingSkills.ts` — the trait boundary

Four traits, integer levels 0–100, linear between endpoints anchored to real riders. This module owns the entire trait → physics boundary; every later task takes a `RacingSkills` and calls these four functions rather than re-deriving what a trait means.

**Files:**
- Create: `game/racingSkills.ts`
- Modify: `utilities/types.ts`, `CLAUDE.md` (glossary)
- Test: `game/__tests__/racingSkills-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `RacingSkills { braking: number; cornering: number; drafting: number; attacking: number }` in `utilities/types.ts`
  - `SKILL_LEVEL_MIN = 0`, `SKILL_LEVEL_MAX = 100`, `BASELINE_SKILLS`
  - `CORNER_GRIP_AT_ZERO_MPS2 = 3.4`, `CORNER_GRIP_AT_ONE_MPS2 = 7.8`
  - `BRAKE_DECEL_AT_ZERO_MPS2 = 2.0`, `BRAKE_DECEL_AT_ONE_MPS2 = 4.5`
  - `SHELTER_CAPTURE_AT_ZERO = 0.55`, `SHELTER_CAPTURE_AT_ONE = 1.0`
  - `REACTION_LATENCY_AT_ZERO_SEC = 1.0`, `REACTION_LATENCY_AT_ONE_SEC = 6.0`
  - `lateralGrip(s): number`, `maxDecel(s): number`, `shelterCapture(s): number`, `reactionLatency(s): number`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/racingSkills-test.ts
import {
  BASELINE_SKILLS,
  BRAKE_DECEL_AT_ONE_MPS2,
  BRAKE_DECEL_AT_ZERO_MPS2,
  CORNER_GRIP_AT_ONE_MPS2,
  CORNER_GRIP_AT_ZERO_MPS2,
  REACTION_LATENCY_AT_ONE_SEC,
  REACTION_LATENCY_AT_ZERO_SEC,
  SHELTER_CAPTURE_AT_ONE,
  SHELTER_CAPTURE_AT_ZERO,
  lateralGrip,
  maxDecel,
  reactionLatency,
  shelterCapture,
} from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const at = (level: number): RacingSkills => ({
  braking: level,
  cornering: level,
  drafting: level,
  attacking: level,
});

describe("racingSkills", () => {
  it("baseline is a green club racer at 30 across the board", () => {
    expect(BASELINE_SKILLS).toEqual({
      braking: 30,
      cornering: 30,
      drafting: 30,
      attacking: 30,
    });
  });

  it("returns the endpoints at level 0 and 100", () => {
    expect(lateralGrip(at(0))).toBe(CORNER_GRIP_AT_ZERO_MPS2);
    expect(lateralGrip(at(100))).toBe(CORNER_GRIP_AT_ONE_MPS2);
    expect(maxDecel(at(0))).toBe(BRAKE_DECEL_AT_ZERO_MPS2);
    expect(maxDecel(at(100))).toBe(BRAKE_DECEL_AT_ONE_MPS2);
    expect(shelterCapture(at(0))).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(shelterCapture(at(100))).toBe(SHELTER_CAPTURE_AT_ONE);
    expect(reactionLatency(at(0))).toBe(REACTION_LATENCY_AT_ZERO_SEC);
    expect(reactionLatency(at(100))).toBe(REACTION_LATENCY_AT_ONE_SEC);
  });

  it("interpolates linearly, pinned to the constants", () => {
    const t = 0.3;
    expect(lateralGrip(BASELINE_SKILLS)).toBeCloseTo(
      CORNER_GRIP_AT_ZERO_MPS2 + (CORNER_GRIP_AT_ONE_MPS2 - CORNER_GRIP_AT_ZERO_MPS2) * t,
      10
    );
    expect(maxDecel(BASELINE_SKILLS)).toBeCloseTo(2.75, 10);
    expect(shelterCapture(BASELINE_SKILLS)).toBeCloseTo(0.685, 10);
    expect(reactionLatency(BASELINE_SKILLS)).toBeCloseTo(2.5, 10);
  });

  it("clamps levels outside 0..100", () => {
    expect(lateralGrip(at(-40))).toBe(CORNER_GRIP_AT_ZERO_MPS2);
    expect(maxDecel(at(9000))).toBe(BRAKE_DECEL_AT_ONE_MPS2);
  });

  it("reads exactly one trait per function", () => {
    const cornerOnly: RacingSkills = {
      braking: 0,
      cornering: 100,
      drafting: 0,
      attacking: 0,
    };
    expect(lateralGrip(cornerOnly)).toBe(CORNER_GRIP_AT_ONE_MPS2);
    expect(maxDecel(cornerOnly)).toBe(BRAKE_DECEL_AT_ZERO_MPS2);
    expect(shelterCapture(cornerOnly)).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(reactionLatency(cornerOnly)).toBe(REACTION_LATENCY_AT_ZERO_SEC);
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/racingSkills-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Add `RacingSkills` to `utilities/types.ts`**

```ts
/**
 * Four independent traits, integer levels 0..100. One trait, one physical
 * quantity, no cross-terms — the interaction between them is emergent through
 * the physics. `game/racingSkills.ts` owns what a level means; nothing else
 * may re-derive it.
 *
 * Lives here rather than in `game/types.ts` because `RaceRider` carries it and
 * the HUD reads `RaceRider`.
 */
export interface RacingSkills {
  braking: number;
  cornering: number;
  drafting: number;
  attacking: number;
}
```

- [ ] **Step 4: Implement the module**

```ts
// game/racingSkills.ts
import type { RacingSkills } from "@/utilities/types";

export const SKILL_LEVEL_MIN = 0;
export const SKILL_LEVEL_MAX = 100;

/** A green club racer. The whole slice is calibrated here. */
export const BASELINE_SKILLS: RacingSkills = {
  braking: 30,
  cornering: 30,
  drafting: 30,
  attacking: 30,
};

// Endpoints are anchored to measured riders, never reverse-engineered from what
// baseline should feel like. If a baseline value comes out wrong, the endpoints
// were wrong — moving them to fix a baseline breaks the whole scale.
export const CORNER_GRIP_AT_ZERO_MPS2 = 3.4; // ~0.35 g, nervous novice
export const CORNER_GRIP_AT_ONE_MPS2 = 7.8; // ~0.80 g, crit specialist
export const BRAKE_DECEL_AT_ZERO_MPS2 = 2.0;
export const BRAKE_DECEL_AT_ONE_MPS2 = 4.5; // pitch-over limited
export const SHELTER_CAPTURE_AT_ZERO = 0.55;
export const SHELTER_CAPTURE_AT_ONE = 1.0; // all the shelter the gap curve says exists
export const REACTION_LATENCY_AT_ZERO_SEC = 1.0;
export const REACTION_LATENCY_AT_ONE_SEC = 6.0;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The one place a level becomes a fraction. No call site divides by 100. */
const traitFraction = (level: number): number =>
  clamp(level, SKILL_LEVEL_MIN, SKILL_LEVEL_MAX) /
  (SKILL_LEVEL_MAX - SKILL_LEVEL_MIN);

/** Lateral acceleration the rider will hold through an arc. `cornering` only. */
export function lateralGrip(skills: RacingSkills): number {
  return lerp(
    CORNER_GRIP_AT_ZERO_MPS2,
    CORNER_GRIP_AT_ONE_MPS2,
    traitFraction(skills.cornering)
  );
}

/** Deceleration available in a braking zone. `braking` only. */
export function maxDecel(skills: RacingSkills): number {
  return lerp(
    BRAKE_DECEL_AT_ZERO_MPS2,
    BRAKE_DECEL_AT_ONE_MPS2,
    traitFraction(skills.braking)
  );
}

/** Share of the available shelter the rider captures. `drafting` only. */
export function shelterCapture(skills: RacingSkills): number {
  return lerp(
    SHELTER_CAPTURE_AT_ZERO,
    SHELTER_CAPTURE_AT_ONE,
    traitFraction(skills.drafting)
  );
}

/**
 * Seconds the pack takes to respond to this rider's attack. A property of the
 * attacker applied to the responders, which is what makes attacks symmetric
 * without a second constant. `attacking` only.
 */
export function reactionLatency(skills: RacingSkills): number {
  return lerp(
    REACTION_LATENCY_AT_ZERO_SEC,
    REACTION_LATENCY_AT_ONE_SEC,
    traitFraction(skills.attacking)
  );
}
```

- [ ] **Step 5: Run the test and watch it pass**

Run: `npx jest game/__tests__/racingSkills-test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 6: Add the glossary entries**

In the root `CLAUDE.md` glossary block, after **crack**:

```markdown
- **racing skill** (**trait**) — one of four independent rider attributes — braking,
  cornering, drafting, attacking — as an integer level 0–100. A bot is a rider with a
  different set. `game/racingSkills.ts#BASELINE_SKILLS`
```

- [ ] **Step 7: Full suite and typecheck**

```bash
npm test && npm run typecheck
```

The glossary test must pass — it resolves the citation above.

- [ ] **Step 8: Commit**

```bash
git add game/racingSkills.ts game/__tests__/racingSkills-test.ts utilities/types.ts CLAUDE.md
git commit -m "feat: add RacingSkills traits and the trait-to-physics boundary"
```

---

## Task 3: `game/coursePhysics.ts` — `cwKgPerM` on the kernel

One parameter, defaulting to `SIM_CW_KG_PER_M`, so drafting can reduce effective drag without a second integrator. Course rides must be byte-identical afterwards.

**Files:**
- Modify: `game/coursePhysics.ts`
- Test: `game/__tests__/coursePhysics-test.ts` (existing — add cases)

**Interfaces:**
- Consumes: nothing new.
- Produces: `AdvanceSpeedInput` gains `cwKgPerM?: number`.

- [ ] **Step 1: Write the failing tests**

Append to `game/__tests__/coursePhysics-test.ts`:

```ts
import { SIM_CW_KG_PER_M, advanceVirtualSpeed } from "@/game/coursePhysics";

describe("advanceVirtualSpeed cwKgPerM", () => {
  const base = { watts: 250, gradePct: 0, massKg: 93, speedMps: 11, dt: 1 };

  it("defaults to SIM_CW_KG_PER_M", () => {
    expect(advanceVirtualSpeed(base)).toBe(
      advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M })
    );
  });

  it("accelerates harder in the draft than in the wind", () => {
    const sheltered = advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M * 0.6 });
    expect(sheltered).toBeGreaterThan(advanceVirtualSpeed(base));
  });

  it("removes exactly the drag the halved coefficient accounts for", () => {
    // drag = 0.5 * cw * v^2, so halving cw returns half the drag force to the rider.
    const halved = advanceVirtualSpeed({ ...base, cwKgPerM: SIM_CW_KG_PER_M / 2 });
    const recovered = (0.5 * (SIM_CW_KG_PER_M / 2) * 11 * 11) / 93;
    expect(halved - advanceVirtualSpeed(base)).toBeCloseTo(recovered, 12);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/coursePhysics-test.ts`
Expected: FAIL — `cwKgPerM` is not a known property of `AdvanceSpeedInput`, and the third case's arithmetic does not hold.

- [ ] **Step 3: Add the parameter**

In `game/coursePhysics.ts`, extend the input interface:

```ts
export interface AdvanceSpeedInput {
  watts: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
  /** Rider plus bike. */
  massKg: number;
  speedMps: number;
  dt: number;
  /**
   * Effective wind resistance coefficient. Defaults to `SIM_CW_KG_PER_M`, so
   * course and free rides are untouched. Racing passes a reduced value for a
   * rider in the draft — the model half of shelter. The *written* draft is a
   * grade offset and never arrives here.
   */
  cwKgPerM?: number;
}
```

and in the body:

```ts
  const { watts, gradePct, massKg, speedMps, dt, cwKgPerM } = input;
  if (dt <= 0 || massKg <= 0) return speedMps;

  const cw = cwKgPerM ?? SIM_CW_KG_PER_M;
  const theta = Math.atan(gradePct / 100);
  const gravity = massKg * GRAVITY_MPS2 * Math.sin(theta);
  const rolling = massKg * GRAVITY_MPS2 * SIM_CRR * Math.cos(theta);
  const drag = 0.5 * cw * speedMps * speedMps;
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest game/__tests__/coursePhysics-test.ts`
Expected: PASS, including every pre-existing case unchanged.

- [ ] **Step 5: Full suite and typecheck**

```bash
npm test && npm run typecheck
```

Course ride tests must be untouched — if any moved, the default is wrong.

- [ ] **Step 6: Commit**

```bash
git add game/coursePhysics.ts game/__tests__/coursePhysics-test.ts
git commit -m "feat: let advanceVirtualSpeed take an effective cw for drafting"
```

---

## Task 4: `game/lapPosition.ts` — the wrapped lookup

The `courseTracker` analogue for a lap that wraps. Named `lapPosition` because `courseTracker.trackPosition` already uses "track" as a verb and `Track` as a noun would make that ambiguous. `courseTracker` is untouched.

**Files:**
- Create: `game/lapPosition.ts`
- Modify: `CLAUDE.md` (glossary)
- Test: `game/__tests__/lapPosition-test.ts`

**Interfaces:**
- Consumes: `Track`, `TrackSegment`, `TrackCorner` from `utilities/types.ts`.
- Produces:
  - `LapPosition { lap: number; lapLocalM: number; gradePct: number }`
  - `lapPosition(track: Track, distanceM: number): LapPosition`
  - `nextCorner(track: Track, distanceM: number): { corner: TrackCorner; distanceToEntryM: number }`
  - `gapBetween(aheadM: number, behindM: number): number`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/lapPosition-test.ts
import { gapBetween, lapPosition, nextCorner } from "@/game/lapPosition";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

const track = deriveTrack(THE_BLOCK);

describe("lapPosition", () => {
  it("is lap 0 at the line", () => {
    expect(lapPosition(track, 0)).toEqual({ lap: 0, lapLocalM: 0, gradePct: -5 });
  });

  it("wraps rather than expanding", () => {
    const p = lapPosition(track, track.lapDistanceM + 10);
    expect(p.lap).toBe(1);
    expect(p.lapLocalM).toBeCloseTo(10, 6);
    expect(p.gradePct).toBe(-5);
  });

  it("reads the 8% wall on any lap", () => {
    const onTheWall = 900; // inside element 9: 866.7 .. 1016.7
    expect(lapPosition(track, onTheWall).gradePct).toBe(8);
    expect(lapPosition(track, track.lapDistanceM * 4 + onTheWall).gradePct).toBe(8);
  });
});

describe("nextCorner", () => {
  it("looks ahead to T1 from the line", () => {
    const { corner, distanceToEntryM } = nextCorner(track, 0);
    expect(corner.index).toBe(1);
    expect(distanceToEntryM).toBeCloseTo(150, 6);
  });

  it("wraps past the last corner to T1 on the next lap", () => {
    const afterT4 = track.corners[3].exitDistanceM + 1;
    const { corner, distanceToEntryM } = nextCorner(track, afterT4);
    expect(corner.index).toBe(1);
    expect(distanceToEntryM).toBeCloseTo(
      track.lapDistanceM - afterT4 + track.corners[0].entryDistanceM,
      6
    );
  });

  it("returns the corner it is inside, with a zero distance to entry", () => {
    const insideT2 = track.corners[1].entryDistanceM + 1;
    const { corner, distanceToEntryM } = nextCorner(track, insideT2);
    expect(corner.index).toBe(2);
    expect(distanceToEntryM).toBe(0);
  });
});

describe("gapBetween", () => {
  it("measures along the road, not around the lap", () => {
    expect(gapBetween(120, 100)).toBe(20);
  });

  it("clamps overlap to zero — riders may cross", () => {
    expect(gapBetween(100, 105)).toBe(0);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/lapPosition-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// game/lapPosition.ts
import type { Track, TrackCorner } from "@/utilities/types";

export interface LapPosition {
  /** 0-based: the first lap is lap 0. */
  lap: number;
  lapLocalM: number;
  gradePct: number;
}

/**
 * Where a rider is, from a distance that keeps counting up across laps.
 * Laps wrap rather than expand: one lap of geometry, `distance mod lapDistance`
 * for position, `floor` for the lap number. Bots on different laps therefore
 * share one corner table and one polyline.
 */
export function lapPosition(track: Track, distanceM: number): LapPosition {
  const lap = Math.floor(distanceM / track.lapDistanceM);
  const lapLocalM = distanceM - lap * track.lapDistanceM;

  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }

  return { lap, lapLocalM, gradePct };
}

/**
 * The corner a rider is approaching, and how far to its entry. Inside a corner
 * the distance is zero and the corner is the one being ridden — braking for it
 * is already over.
 */
export function nextCorner(
  track: Track,
  distanceM: number
): { corner: TrackCorner; distanceToEntryM: number } {
  const { lapLocalM } = lapPosition(track, distanceM);

  for (const corner of track.corners) {
    if (lapLocalM < corner.entryDistanceM) {
      return { corner, distanceToEntryM: corner.entryDistanceM - lapLocalM };
    }
    if (lapLocalM < corner.exitDistanceM) {
      return { corner, distanceToEntryM: 0 };
    }
  }

  const first = track.corners[0];
  return {
    corner: first,
    distanceToEntryM: track.lapDistanceM - lapLocalM + first.entryDistanceM,
  };
}

/**
 * Gap along the road between a rider ahead and one behind, in metres. Clamped
 * at zero: there is no lateral dimension, so riders may cross and an overlap is
 * simply a zero gap.
 */
export function gapBetween(aheadM: number, behindM: number): number {
  return Math.max(0, aheadM - behindM);
}
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest game/__tests__/lapPosition-test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Add the glossary entry**

```markdown
- **lap** — one circuit of a track. Laps wrap rather than expand: one lap of geometry,
  `distance mod lapDistanceM` for position. `game/lapPosition.ts#lapPosition`
```

- [ ] **Step 6: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/lapPosition.ts game/__tests__/lapPosition-test.ts CLAUDE.md
git commit -m "feat: add wrapped lap position lookup"
```

---

## Task 5: `game/cornering.ts` — the speed ceiling and the write schedule

The decision the slice is built to test. The model enforces a speed ceiling and is always correct; the grade spike exists only so the wall is felt, and is allowed to be late.

Two lengths live here and must not be conflated: the **physical** distance needed to shed the speed, and the **scheduling lead** needed for the write to land in time. They are close at crit speed and diverge below it.

**Files:**
- Create: `game/cornering.ts`
- Modify: `CLAUDE.md` (glossary)
- Test: `game/__tests__/cornering-test.ts`

**Interfaces:**
- Consumes: `lateralGrip`, `maxDecel` from `game/racingSkills.ts`; `nextCorner`, `lapPosition` from `game/lapPosition.ts`.
- Produces:
  - `MIN_BRAKE_ZONE_SEC = 3.0`, `BRAKE_GRADE_OFFSET_PCT = 9`, `BRAKE_WRITE_LEAD_SEC = 1.7`, `BRAKE_RELEASE_LEAD_SEC = 2.5`
  - `cornerTargetSpeedMps(skills, radiusM): number`
  - `brakingZoneM(approachSpeedMps, targetSpeedMps, skills): number`
  - `speedCeilingMps(track, skills, distanceM, approachSpeedMps): number` — `Infinity` when not braking
  - `brakeArmed(track, skills, distanceM, speedMps): boolean` — is the *write* window open

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/cornering-test.ts
import {
  BRAKE_RELEASE_LEAD_SEC,
  BRAKE_WRITE_LEAD_SEC,
  MIN_BRAKE_ZONE_SEC,
  brakeArmed,
  brakingZoneM,
  cornerTargetSpeedMps,
  speedCeilingMps,
} from "@/game/cornering";
import { BASELINE_SKILLS, lateralGrip, maxDecel } from "@/game/racingSkills";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

const track = deriveTrack(THE_BLOCK);
const T1 = track.corners[0]; // r 8
const T3 = track.corners[2]; // r 40 — the sweeper

describe("cornerTargetSpeedMps", () => {
  it("is sqrt(lateral grip * radius) and reads cornering only", () => {
    expect(cornerTargetSpeedMps(BASELINE_SKILLS, 8)).toBeCloseTo(
      Math.sqrt(lateralGrip(BASELINE_SKILLS) * 8),
      10
    );
  });

  it("sorts The Block's corners by radius alone", () => {
    const speeds = track.corners.map((c) =>
      cornerTargetSpeedMps(BASELINE_SKILLS, c.radiusM)
    );
    expect(speeds[0]).toBeLessThan(speeds[3]); // T1 (r8) slower than T4 (r12)
    expect(speeds[3]).toBeLessThan(speeds[1]); // T4 slower than T2 (r18)
    expect(speeds[1]).toBeLessThan(speeds[2]); // T2 slower than T3 (r40)
  });
});

describe("brakingZoneM", () => {
  it("is the physical distance when it exceeds the time floor", () => {
    const v = 20; // deliberately fast, so physics wins
    const vt = 8;
    const physical = (v * v - vt * vt) / (2 * maxDecel(BASELINE_SKILLS));
    expect(physical).toBeGreaterThan(v * MIN_BRAKE_ZONE_SEC);
    expect(brakingZoneM(v, vt, BASELINE_SKILLS)).toBeCloseTo(physical, 10);
  });

  it("stretches to the time floor when the physical zone is shorter", () => {
    const v = 12.5; // 45 km/h
    const vt = cornerTargetSpeedMps(BASELINE_SKILLS, 15);
    const physical = (v * v - vt * vt) / (2 * maxDecel(BASELINE_SKILLS));
    expect(physical).toBeLessThan(v * MIN_BRAKE_ZONE_SEC);
    expect(brakingZoneM(v, vt, BASELINE_SKILLS)).toBeCloseTo(v * MIN_BRAKE_ZONE_SEC, 10);
  });

  it("is zero for a free corner", () => {
    const vt = cornerTargetSpeedMps(BASELINE_SKILLS, 40);
    expect(brakingZoneM(vt - 1, vt, BASELINE_SKILLS)).toBe(0);
  });
});

describe("speedCeilingMps", () => {
  const approach = 12.5;

  it("is unbounded well before the zone", () => {
    expect(speedCeilingMps(track, BASELINE_SKILLS, 10, approach)).toBe(Infinity);
  });

  it("falls to the target by the corner entry", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    expect(speedCeilingMps(track, BASELINE_SKILLS, T1.entryDistanceM, approach)).toBeCloseTo(
      target,
      6
    );
  });

  it("holds the target through the whole arc", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const mid = (T1.entryDistanceM + T1.exitDistanceM) / 2;
    expect(speedCeilingMps(track, BASELINE_SKILLS, mid, approach)).toBeCloseTo(target, 6);
  });

  it("drops sharply at the exit — the sprint out is the reward", () => {
    expect(speedCeilingMps(track, BASELINE_SKILLS, T1.exitDistanceM + 0.01, approach)).toBe(
      Infinity
    );
  });

  it("leaves a free corner unbounded — no baked radius threshold", () => {
    const slow = cornerTargetSpeedMps(BASELINE_SKILLS, T3.radiusM) - 1;
    expect(speedCeilingMps(track, BASELINE_SKILLS, T3.entryDistanceM - 5, slow)).toBe(Infinity);
  });
});

describe("brakeArmed", () => {
  const v = 12.5;

  it("arms BRAKE_WRITE_LEAD_SEC of travel before the zone opens", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const zone = brakingZoneM(v, target, BASELINE_SKILLS);
    const armAt = T1.entryDistanceM - zone - v * BRAKE_WRITE_LEAD_SEC;
    expect(brakeArmed(track, BASELINE_SKILLS, armAt - 1, v)).toBe(false);
    expect(brakeArmed(track, BASELINE_SKILLS, armAt + 1, v)).toBe(true);
  });

  it("releases BRAKE_RELEASE_LEAD_SEC of travel before the exit", () => {
    const target = cornerTargetSpeedMps(BASELINE_SKILLS, T1.radiusM);
    const releaseAt = T1.exitDistanceM - target * BRAKE_RELEASE_LEAD_SEC;
    expect(brakeArmed(track, BASELINE_SKILLS, releaseAt - 1, target)).toBe(true);
    expect(brakeArmed(track, BASELINE_SKILLS, releaseAt + 1, target)).toBe(false);
  });

  it("never arms for a free corner", () => {
    const slow = cornerTargetSpeedMps(BASELINE_SKILLS, T3.radiusM) - 1;
    expect(brakeArmed(track, BASELINE_SKILLS, T3.entryDistanceM - 5, slow)).toBe(false);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/cornering-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// game/cornering.ts
import { lapPosition, nextCorner } from "@/game/lapPosition";
import { lateralGrip, maxDecel } from "@/game/racingSkills";
import type { RacingSkills, Track } from "@/utilities/types";

/**
 * Floor on how long a braking zone lasts, in seconds of travel.
 *
 * A baseline braking zone from 45 km/h is genuinely only ~1.25 s, and real crit
 * braking zones are that short — so the model is right and the actuator is the
 * constraint. This inflates the *model ceiling* so there is a window worth
 * writing into. It does not inflate the deceleration, which would be bending
 * the physics to suit the hardware.
 */
export const MIN_BRAKE_ZONE_SEC = 3.0;

/**
 * Additive on the authored grade — the hill and the brake sum. 8–10% keeps the
 * write inside the linear region; hardware maxima cluster at 16–25% and
 * clamping is silent and unreportable.
 */
export const BRAKE_GRADE_OFFSET_PCT = 9;

/**
 * Measured on a KICKR CORE: grade onset is 1.66 s to watts and 2.25 s to the
 * legs, and at 40 km/h an 8 m corner is over in ~1.1 s. The spike can only ever
 * be a braking-zone cue, fired against the upcoming corner.
 */
export const BRAKE_WRITE_LEAD_SEC = 1.7;

/**
 * More aggressive than the onset lead, deliberately. Release spread measured
 * 2.9 s, and a late release leaves the wall standing into the exit sprint —
 * punishing exactly the line this design rewards. Under-feel at the end beats a
 * stuck wall.
 */
export const BRAKE_RELEASE_LEAD_SEC = 2.5;

/** `v = sqrt(a_lat · r)`. Radius is the physical primitive. `cornering` only. */
export function cornerTargetSpeedMps(
  skills: RacingSkills,
  radiusM: number
): number {
  return Math.sqrt(lateralGrip(skills) * radiusM);
}

/**
 * How much road the ceiling occupies before the corner entry. Zero for a free
 * corner — free is emergent (`v_target >= v_approach`), never a radius
 * threshold.
 */
export function brakingZoneM(
  approachSpeedMps: number,
  targetSpeedMps: number,
  skills: RacingSkills
): number {
  if (targetSpeedMps >= approachSpeedMps) return 0;
  const physicalM =
    (approachSpeedMps * approachSpeedMps - targetSpeedMps * targetSpeedMps) /
    (2 * maxDecel(skills));
  return Math.max(physicalM, approachSpeedMps * MIN_BRAKE_ZONE_SEC);
}

/**
 * The ceiling watts cannot buy through. Scrub at full `maxDecel`, reach the
 * target early if the time floor stretched the zone, hold it through the
 * leftover approach and the full arc, then drop sharply at the exit.
 *
 * `Infinity` means the rider is not in a braking zone.
 */
export function speedCeilingMps(
  track: Track,
  skills: RacingSkills,
  distanceM: number,
  approachSpeedMps: number
): number {
  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const target = cornerTargetSpeedMps(skills, corner.radiusM);
  const { lapLocalM } = lapPosition(track, distanceM);

  const insideArc =
    lapLocalM >= corner.entryDistanceM && lapLocalM <= corner.exitDistanceM;
  if (insideArc) return target >= approachSpeedMps ? Infinity : target;

  const zoneM = brakingZoneM(approachSpeedMps, target, skills);
  if (zoneM === 0 || distanceToEntryM > zoneM) return Infinity;

  // Scrub at full decel from wherever the zone opened; clamp at the target so
  // the leftover approach holds rather than continuing to slow.
  const scrubbed = Math.sqrt(
    Math.max(
      target * target,
      target * target + 2 * maxDecel(skills) * distanceToEntryM
    )
  );
  return Math.max(target, Math.min(approachSpeedMps, scrubbed));
}

/**
 * Is the *write* window open — a separate question from whether the model is
 * braking. The spike is scheduled a lead ahead of the zone and released a
 * larger lead ahead of the exit, so the model may still be holding the ceiling
 * while the resistance is already down. That asymmetry is the whole point.
 */
export function brakeArmed(
  track: Track,
  skills: RacingSkills,
  distanceM: number,
  speedMps: number
): boolean {
  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const target = cornerTargetSpeedMps(skills, corner.radiusM);
  if (target >= speedMps) return false;

  const { lapLocalM } = lapPosition(track, distanceM);
  const zoneM = brakingZoneM(speedMps, target, skills);

  const armFromM = zoneM + speedMps * BRAKE_WRITE_LEAD_SEC;
  const releaseBeforeExitM = speedMps * BRAKE_RELEASE_LEAD_SEC;

  const insideArc =
    lapLocalM >= corner.entryDistanceM && lapLocalM <= corner.exitDistanceM;
  if (insideArc) {
    return corner.exitDistanceM - lapLocalM > releaseBeforeExitM;
  }

  return distanceToEntryM <= armFromM;
}
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest game/__tests__/cornering-test.ts`
Expected: PASS, 11 tests. If the ceiling-shape cases fail on the boundary, fix the implementation — do not loosen the assertions.

- [ ] **Step 5: Add the glossary entry**

```markdown
- **braking zone** — the stretch before a corner where the model caps speed, stretched
  to a time floor so the trainer has a window to write into.
  `game/cornering.ts#MIN_BRAKE_ZONE_SEC`
```

- [ ] **Step 6: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/cornering.ts game/__tests__/cornering-test.ts CLAUDE.md
git commit -m "feat: add the corner speed ceiling and brake write scheduling"
```

---

## Task 6: `game/drafting.ts` — shelter in the model, grade on the wire

Two halves that must not be confused. The **model** reduces effective `cw` and owns gaps, the HUD, bot behaviour and virtual speed. The **wire** writes a speed-scaled negative grade offset with a gain κ, and owns nothing but feel.

**Files:**
- Create: `game/drafting.ts`
- Modify: `CLAUDE.md` (glossary)
- Test: `game/__tests__/drafting-test.ts`

**Interfaces:**
- Consumes: `shelterCapture` from `game/racingSkills.ts`; `SIM_CW_KG_PER_M` from `game/coursePhysics.ts`.
- Produces:
  - `MAX_SHELTER = 0.4`, `DRAFT_FULL_GAP_M = 1`, `DRAFT_ZERO_GAP_M = 10`
  - `DRAFT_DEAD_BAND_PCT = 0.5`, `DRAFT_QUANTUM_PCT = 0.25`, `DRAFT_MAX_OFFSET_PCT = 2.0`, `DEFAULT_DRAFT_GAIN_KAPPA = 1.5`
  - `shelterAtGap(gapM): number`
  - `effectiveShelter(gapM, skills): number` — the 0…MAX_SHELTER the rider actually gets
  - `draftedCwKgPerM(gapM, skills): number`
  - `hudShelter(gapM, skills): number` — 0…1 for the chevrons
  - `draftGradeOffsetPct(shelter, speedMps, massKg, kappa): number` — signed, ≤ 0
  - `quantiseDraftOffsetPct(desiredPct, lastWrittenPct): number`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/drafting-test.ts
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import {
  DEFAULT_DRAFT_GAIN_KAPPA,
  DRAFT_DEAD_BAND_PCT,
  DRAFT_FULL_GAP_M,
  DRAFT_MAX_OFFSET_PCT,
  DRAFT_QUANTUM_PCT,
  DRAFT_ZERO_GAP_M,
  MAX_SHELTER,
  draftGradeOffsetPct,
  draftedCwKgPerM,
  effectiveShelter,
  hudShelter,
  quantiseDraftOffsetPct,
  shelterAtGap,
} from "@/game/drafting";
import { BASELINE_SKILLS, shelterCapture } from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const maxed: RacingSkills = { ...BASELINE_SKILLS, drafting: 100 };

describe("shelterAtGap", () => {
  it("plateaus at MAX_SHELTER on the wheel and through an overlap", () => {
    expect(shelterAtGap(0)).toBe(MAX_SHELTER);
    expect(shelterAtGap(DRAFT_FULL_GAP_M)).toBe(MAX_SHELTER);
  });

  it("is zero at and beyond the boundary attacks are calibrated against", () => {
    expect(shelterAtGap(DRAFT_ZERO_GAP_M)).toBe(0);
    expect(shelterAtGap(40)).toBe(0);
  });

  it("is linear between full and zero", () => {
    const mid = (DRAFT_FULL_GAP_M + DRAFT_ZERO_GAP_M) / 2;
    expect(shelterAtGap(mid)).toBeCloseTo(MAX_SHELTER / 2, 10);
  });
});

describe("effectiveShelter", () => {
  it("is availability times capture, and capture reads drafting only", () => {
    expect(effectiveShelter(0, BASELINE_SKILLS)).toBeCloseTo(
      MAX_SHELTER * shelterCapture(BASELINE_SKILLS),
      10
    );
    expect(effectiveShelter(0, maxed)).toBeCloseTo(MAX_SHELTER, 10);
  });
});

describe("draftedCwKgPerM", () => {
  it("is the full coefficient in clean air", () => {
    expect(draftedCwKgPerM(DRAFT_ZERO_GAP_M, BASELINE_SKILLS)).toBe(SIM_CW_KG_PER_M);
  });

  it("cannot go negative even at maximum capture", () => {
    expect(draftedCwKgPerM(0, maxed)).toBeCloseTo(SIM_CW_KG_PER_M * (1 - MAX_SHELTER), 10);
    expect(draftedCwKgPerM(0, maxed)).toBeGreaterThan(0);
  });
});

describe("hudShelter", () => {
  it("is 0..1 across the capture range", () => {
    expect(hudShelter(DRAFT_ZERO_GAP_M, BASELINE_SKILLS)).toBe(0);
    expect(hudShelter(0, maxed)).toBeCloseTo(1, 10);
  });
});

describe("draftGradeOffsetPct", () => {
  const m = 93;

  it("is the aero saving expressed as grade — ~0.95% at 40 km/h and 35% shelter", () => {
    expect(draftGradeOffsetPct(0.35, 40 / 3.6, m, 1)).toBeCloseTo(-0.947, 2);
  });

  it("scales as v squared, so a climb keeps the draft small", () => {
    const fast = draftGradeOffsetPct(0.35, 40 / 3.6, m, 1);
    const slow = draftGradeOffsetPct(0.35, 20 / 3.6, m, 1);
    expect(slow / fast).toBeCloseTo(0.25, 6);
  });

  it("applies the gain, which is what buys perceptible dynamic range", () => {
    expect(draftGradeOffsetPct(0.35, 40 / 3.6, m, 2)).toBeCloseTo(
      2 * draftGradeOffsetPct(0.35, 40 / 3.6, m, 1),
      10
    );
  });

  it("clamps so the draft stays a quarter of the corner spike", () => {
    expect(draftGradeOffsetPct(MAX_SHELTER, 50 / 3.6, m, 2)).toBe(-DRAFT_MAX_OFFSET_PCT);
  });

  it("is zero with no shelter", () => {
    expect(draftGradeOffsetPct(0, 40 / 3.6, m, DEFAULT_DRAFT_GAIN_KAPPA)).toBe(0);
  });
});

describe("quantiseDraftOffsetPct", () => {
  it("holds the last written value inside the dead band", () => {
    expect(quantiseDraftOffsetPct(-1.2, -1.0)).toBe(-1.0);
  });

  it("moves and quantises once the dead band is cleared", () => {
    expect(quantiseDraftOffsetPct(-1.6, -1.0)).toBe(-1.5);
    expect(Math.abs(-1.6 - -1.0)).toBeGreaterThanOrEqual(DRAFT_DEAD_BAND_PCT);
  });

  it("quantises to DRAFT_QUANTUM_PCT", () => {
    expect(quantiseDraftOffsetPct(-1.87, 0)).toBe(-1.75);
    expect(DRAFT_QUANTUM_PCT).toBe(0.25);
  });

  it("returns to zero when shelter is lost", () => {
    expect(quantiseDraftOffsetPct(0, -1.0)).toBe(0);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/drafting-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// game/drafting.ts
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import { shelterCapture } from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const GRAVITY_MPS2 = 9.80665;

/** Top of the real-world single-wheel band. Tunable, but never raised to buy feel. */
export const MAX_SHELTER = 0.4;

/** Plateau at or below this gap — includes overlap, which clamps to zero. */
export const DRAFT_FULL_GAP_M = 1;

/**
 * Zero at or beyond. Load-bearing: a level-100 attacker buys ~8.3 m of road on
 * reaction latency alone and a baseline one ~3.5 m, so this boundary is what
 * decides that skill alone just escapes and baseline does not. Moving it moves
 * attacking.
 */
export const DRAFT_ZERO_GAP_M = 10;

/**
 * Measured on a KICKR CORE: 0.75% grade steps are clearly felt, 0.5% is at
 * threshold, and nothing below resolves. Writing smaller changes spends write
 * budget on something the rider provably cannot perceive.
 */
export const DRAFT_DEAD_BAND_PCT = 0.5;
export const DRAFT_QUANTUM_PCT = 0.25;

/**
 * At the default gain and full shelter the raw term reaches 2.74% by 45 km/h.
 * Clamping here keeps the draft at a quarter of the 9% corner spike, so
 * additive composition on the one grade field stays spike-dominated.
 */
export const DRAFT_MAX_OFFSET_PCT = 2.0;

/**
 * Wire-only gain. Physics-faithful draft has almost no dynamic range: even at
 * maximum shelter the term clears the perceptible 0.75% only above ~33 km/h,
 * and at crit speed the whole shelter range is about one perceptible step wide.
 *
 * The trade, deliberately: at kappa > 1 the legs feel more relief than the
 * model grants in speed. The rider gets the race outcome physics says they get,
 * with the sensation of a stronger tow. Safe because this number never reaches
 * `advanceVirtualSpeed` — it touches the resistance write and nothing else.
 */
export const DEFAULT_DRAFT_GAIN_KAPPA = 1.5;

/** Shelter available at a gap, before the rider's ability to capture it. */
export function shelterAtGap(gapM: number): number {
  if (gapM <= DRAFT_FULL_GAP_M) return MAX_SHELTER;
  if (gapM >= DRAFT_ZERO_GAP_M) return 0;
  const t = (gapM - DRAFT_FULL_GAP_M) / (DRAFT_ZERO_GAP_M - DRAFT_FULL_GAP_M);
  return MAX_SHELTER * (1 - t);
}

/**
 * How much shelter this rider actually gets. The gap curve owns how much exists;
 * `shelterCapture` owns what share of it is captured. Nearest rider ahead only —
 * no pack accumulation.
 */
export function effectiveShelter(gapM: number, skills: RacingSkills): number {
  return shelterAtGap(gapM) * shelterCapture(skills);
}

/** The model half: reduced drag into `advanceVirtualSpeed`. Always at kappa = 1. */
export function draftedCwKgPerM(gapM: number, skills: RacingSkills): number {
  return SIM_CW_KG_PER_M * (1 - effectiveShelter(gapM, skills));
}

/** 0..1 for the three-chevron indicator. Shelter without a number. */
export function hudShelter(gapM: number, skills: RacingSkills): number {
  return effectiveShelter(gapM, skills) / MAX_SHELTER;
}

/**
 * The wire half: aero saving re-expressed as a negative grade, because `cw` is
 * not honoured on this hardware.
 *
 * `dg = -shelter * 50 * cw * v^2 / (m * g)` — the 50 is 100 * 0.5, converting a
 * force fraction to a percentage under the `F = 0.5 * cw * v^2` convention.
 *
 * The v^2 shape is what keeps a climb honest: on an 8% wall the draft is a small
 * trim, because real aero saving genuinely vanishes there. A fixed offset would
 * hand the rider free watts uphill.
 */
export function draftGradeOffsetPct(
  shelter: number,
  speedMps: number,
  massKg: number,
  kappa: number
): number {
  if (shelter <= 0 || speedMps <= 0 || massKg <= 0) return 0;
  const raw =
    (50 * SIM_CW_KG_PER_M * speedMps * speedMps * shelter) /
    (massKg * GRAVITY_MPS2);
  return -Math.min(DRAFT_MAX_OFFSET_PCT, kappa * raw);
}

/**
 * What to actually write. Hold the last value inside the dead band, and quantise
 * outside it.
 *
 * Recognition of a sub-percent step is flat at ~3 s regardless of magnitude — it
 * registers as the load having changed, seconds later, never as an event. So the
 * draft offset must be hysteretic and must never try to render a gap event. The
 * lead-term machinery belongs to the corner spike alone.
 */
export function quantiseDraftOffsetPct(
  desiredPct: number,
  lastWrittenPct: number
): number {
  if (desiredPct === 0) return 0;
  if (Math.abs(desiredPct - lastWrittenPct) < DRAFT_DEAD_BAND_PCT) {
    return lastWrittenPct;
  }
  const steps = Math.round(desiredPct / DRAFT_QUANTUM_PCT);
  return steps * DRAFT_QUANTUM_PCT;
}
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest game/__tests__/drafting-test.ts`
Expected: PASS, 16 tests.

- [ ] **Step 5: Add the glossary entries**

```markdown
- **shelter** — the fraction of aero drag a rider ahead removes, on a linear gap curve.
  Modelled as reduced `cw`; felt as a grade offset. `game/drafting.ts#MAX_SHELTER`
- **draft gain** — wire-only multiplier on the felt draft offset, because physics-faithful
  shelter is barely perceptible. Never reaches the physics.
  `game/drafting.ts#DEFAULT_DRAFT_GAIN_KAPPA`
```

- [ ] **Step 6: Land the research note this task cites**

`docs/research/draft-grade-perceptibility.md` currently exists only on branch
`claude/draft-scaling-factor-a1f0cc`. Cherry-pick it onto this branch so the
constants above cite a document that is actually present:

```bash
git checkout claude/draft-scaling-factor-a1f0cc -- docs/research/draft-grade-perceptibility.md docs/research/software-simulated-draft.md
```

If either path does not exist on that branch, take only the one that does and note the gap in the commit body.

- [ ] **Step 7: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/drafting.ts game/__tests__/drafting-test.ts CLAUDE.md docs/research
git commit -m "feat: add the draft gap curve, model shelter and wire grade offset"
```

---

## Task 7: `game/raceFormat.ts` — format, grid and the difficulty ladder

Constants in their own module so the setup screen can render "6 laps · 8 riders" without importing a reducer. Field generation lives here too, because it is difficulty's job and runs before `initRaceState`.

**Files:**
- Create: `game/raceFormat.ts`
- Modify: `utilities/types.ts`, `CLAUDE.md` (glossary)
- Test: `game/__tests__/raceFormat-test.ts`

**Interfaces:**
- Consumes: `mulberry32` from `game/storySignature.ts`; `RacingSkills` from `utilities/types.ts`.
- Produces:
  - `RaceDifficulty = "easy" | "standard" | "hard"` in `utilities/types.ts`
  - `RACE_LAPS`, `RACE_FIELD_SIZE`, `RACE_SUBSTEP_SEC`, `ROLLING_START_SPEED_MPS`, `START_GRID_SPACING_M`, `PLAYER_GRID_SLOT`, `RACE_SIGNATURE_PREFIX`
  - `DIFFICULTY_TABLE: Record<RaceDifficulty, { ftpMultiplier, skillMean, skillSpread, matchCeiling }>`
  - `FIELD_LADDER` — captain / midfield / weak
  - `ATTACK_ROLL_MIN = 0.008`, `ATTACK_ROLL_MAX = 0.055`
  - `gridStartDistanceM(slot: number): number`
  - `generateField(playerFtp, difficulty, seed): BotSpec[]` where `BotSpec = { riderId, name, ftp, skills, matchCeiling, gridSlot }`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/raceFormat-test.ts
import {
  ATTACK_ROLL_MAX,
  ATTACK_ROLL_MIN,
  DIFFICULTY_TABLE,
  PLAYER_GRID_SLOT,
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_SUBSTEP_SEC,
  ROLLING_START_SPEED_MPS,
  START_GRID_SPACING_M,
  generateField,
  gridStartDistanceM,
} from "@/game/raceFormat";

describe("format constants", () => {
  it("locks the format the setup screen renders", () => {
    expect(RACE_LAPS).toBe(6);
    expect(RACE_FIELD_SIZE).toBe(8);
    expect(RACE_SUBSTEP_SEC).toBe(0.1);
    expect(ROLLING_START_SPEED_MPS).toBe(10);
    expect(START_GRID_SPACING_M).toBe(2);
    expect(PLAYER_GRID_SLOT).toBe(4);
    expect(ATTACK_ROLL_MIN).toBe(0.008);
    expect(ATTACK_ROLL_MAX).toBe(0.055);
  });
});

describe("gridStartDistanceM", () => {
  it("puts slot 1 on the line and staggers the rest backwards", () => {
    expect(gridStartDistanceM(1)).toBe(0);
    expect(gridStartDistanceM(4)).toBe(-6);
    expect(gridStartDistanceM(RACE_FIELD_SIZE)).toBe(-14);
  });

  it("keeps the whole field inside one draft envelope", () => {
    // 14 m of string against a 10 m shelter boundary: every rider is on a wheel
    // at tick 0, so drafting is live rather than degenerate.
    expect(Math.abs(gridStartDistanceM(RACE_FIELD_SIZE))).toBe(
      (RACE_FIELD_SIZE - 1) * START_GRID_SPACING_M
    );
  });
});

describe("generateField", () => {
  it("fills every slot except the player's", () => {
    const field = generateField(250, "standard", 42);
    expect(field).toHaveLength(RACE_FIELD_SIZE - 1);
    expect(field.map((b) => b.gridSlot)).not.toContain(PLAYER_GRID_SLOT);
    expect(new Set(field.map((b) => b.gridSlot)).size).toBe(RACE_FIELD_SIZE - 1);
  });

  it("is deterministic for a seed", () => {
    expect(generateField(250, "hard", 7)).toEqual(generateField(250, "hard", 7));
  });

  it("scales bot FTP off the player's, so the field tracks fitness", () => {
    const a = generateField(200, "standard", 1);
    const b = generateField(400, "standard", 1);
    a.forEach((bot, i) => expect(b[i].ftp).toBeCloseTo(bot.ftp * 2, 6));
  });

  it("stratifies into one captain, four midfield and two weak", () => {
    const field = generateField(250, "standard", 3);
    const ftps = field.map((b) => b.ftp).sort((x, y) => y - x);
    const mean = 250 * DIFFICULTY_TABLE.standard.ftpMultiplier;
    expect(ftps[0]).toBeCloseTo(mean * 1.1, 6);
    expect(ftps[6]).toBeCloseTo(mean * 0.9, 6);
  });

  it("gives the captain the deepest match ceiling", () => {
    const field = generateField(250, "standard", 3);
    const ceilings = field.map((b) => b.matchCeiling).sort((x, y) => y - x);
    expect(ceilings[0]).toBe(DIFFICULTY_TABLE.standard.matchCeiling + 2);
    expect(ceilings[6]).toBe(DIFFICULTY_TABLE.standard.matchCeiling - 1);
  });

  it("moves means, never bands, across difficulty", () => {
    expect(DIFFICULTY_TABLE.easy.ftpMultiplier).toBe(0.88);
    expect(DIFFICULTY_TABLE.standard.ftpMultiplier).toBe(0.98);
    expect(DIFFICULTY_TABLE.hard.ftpMultiplier).toBe(1.08);
    expect(DIFFICULTY_TABLE.easy.skillMean).toBe(18);
    expect(DIFFICULTY_TABLE.hard.skillMean).toBe(50);
  });

  it("clamps drawn skills into 0..100", () => {
    const field = generateField(250, "easy", 99);
    for (const bot of field) {
      for (const level of Object.values(bot.skills)) {
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(100);
      }
    }
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/raceFormat-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Add `RaceDifficulty` to `utilities/types.ts`**

```ts
/** Moves bot means and ceilings only. Never the %FTP bands, never the player. */
export type RaceDifficulty = "easy" | "standard" | "hard";
```

- [ ] **Step 4: Implement**

```ts
// game/raceFormat.ts
import { mulberry32 } from "@/game/storySignature";
import type { RaceDifficulty, RacingSkills } from "@/utilities/types";

export const RACE_LAPS = 6;

/**
 * Field size is primary; bot count is derived. "3rd of 8" is what the rider is
 * told and what the result reports, so the seven is the incidental number.
 */
export const RACE_FIELD_SIZE = 8;

/**
 * The reducer sub-steps at this resolution so corner entry, exit and draft gaps
 * resolve to a tenth of a second. The clock stays at 1 Hz: the trainer
 * broadcasts Indoor Bike Data at ~1 Hz, and a faster clock would interpolate
 * the same watts while pretending to a fidelity the sensor does not have.
 */
export const RACE_SUBSTEP_SEC = 0.1;

/**
 * 36 km/h, deliberately above T1's ceiling. The line sits at the top of the
 * -5% drop, 150 m from the tightest corner and the most braking room on the
 * lap — so the first ten seconds of every race teach braking with the widest
 * margin available. Low-stakes either way: any start speed is scrubbed to T1's
 * ceiling within 150 m.
 */
export const ROLLING_START_SPEED_MPS = 10;

export const START_GRID_SPACING_M = 2;

/** 1-based, mid-pack. */
export const PLAYER_GRID_SLOT = 4;

export const RACE_SIGNATURE_PREFIX = "race:";

/** Per eligible 1 Hz tick, late-biased. Same curve at every difficulty. */
export const ATTACK_ROLL_MIN = 0.008;
export const ATTACK_ROLL_MAX = 0.055;

export interface DifficultyProfile {
  ftpMultiplier: number;
  skillMean: number;
  skillSpread: number;
  matchCeiling: number;
}

/**
 * The dial moves means and ceilings. It never touches the %FTP bands, and
 * nothing here reads the player's state during a race — scaling is off player
 * FTP at generation time only.
 *
 * The 0..100 skill scale is asymmetric on purpose: 0-30 builds weak fields,
 * 30-100 is the progression runway. So easy pulls below BASELINE_SKILLS and
 * hard lands at 50 — halfway to specialist, without making the player's fixed
 * baseline uncompetitive on skill alone.
 */
export const DIFFICULTY_TABLE: Record<RaceDifficulty, DifficultyProfile> = {
  easy: { ftpMultiplier: 0.88, skillMean: 18, skillSpread: 8, matchCeiling: 4 },
  standard: { ftpMultiplier: 0.98, skillMean: 30, skillSpread: 10, matchCeiling: 6 },
  hard: { ftpMultiplier: 1.08, skillMean: 50, skillSpread: 12, matchCeiling: 8 },
};

interface LadderRung {
  role: "captain" | "midfield" | "weak";
  count: number;
  ftpDelta: number;
  ceilingDelta: number;
}

/** A uniform pack is a time trial. The captain is someone to mark. */
export const FIELD_LADDER: LadderRung[] = [
  { role: "captain", count: 1, ftpDelta: 0.1, ceilingDelta: 2 },
  { role: "midfield", count: 4, ftpDelta: 0, ceilingDelta: 0 },
  { role: "weak", count: 2, ftpDelta: -0.1, ceilingDelta: -1 },
];

export interface BotSpec {
  riderId: string;
  name: string;
  ftp: number;
  skills: RacingSkills;
  matchCeiling: number;
  gridSlot: number;
}

/**
 * Slot i starts at -(i-1) * spacing, every rider at the same speed, and the
 * finish is absolute — so the grid is a real 14 m handicap, exactly as a real
 * grid is. The string keeps every rider inside the draft envelope of the one
 * ahead, which is the substantive reason to stagger at all.
 */
export function gridStartDistanceM(slot: number): number {
  return -(slot - 1) * START_GRID_SPACING_M;
}

const clampLevel = (v: number): number =>
  Math.max(0, Math.min(100, Math.round(v)));

export function generateField(
  playerFtp: number,
  difficulty: RaceDifficulty,
  seed: number
): BotSpec[] {
  const profile = DIFFICULTY_TABLE[difficulty];
  const rng = mulberry32(seed);
  const meanFtp = playerFtp * profile.ftpMultiplier;

  const slots = Array.from({ length: RACE_FIELD_SIZE }, (_, i) => i + 1).filter(
    (slot) => slot !== PLAYER_GRID_SLOT
  );

  const rungs = FIELD_LADDER.flatMap((rung) =>
    Array.from({ length: rung.count }, () => rung)
  );

  // Roles are assigned in seed order, so a replay of the same seed produces the
  // same captain in the same grid slot.
  return rungs.map((rung, i) => {
    const jitter = rung.role === "midfield" ? (rng() - 0.5) * 0.04 : 0;
    const drawLevel = () =>
      clampLevel(profile.skillMean + (rng() * 2 - 1) * profile.skillSpread);

    return {
      riderId: `bot-${i + 1}`,
      name: `Rider ${i + 1}`,
      ftp: meanFtp * (1 + rung.ftpDelta + jitter),
      skills: {
        braking: drawLevel(),
        cornering: drawLevel(),
        drafting: drawLevel(),
        attacking: drawLevel(),
      },
      matchCeiling: profile.matchCeiling + rung.ceilingDelta,
      gridSlot: slots[i],
    };
  });
}
```

- [ ] **Step 5: Run and watch it pass**

Run: `npx jest game/__tests__/raceFormat-test.ts`
Expected: PASS, 11 tests. The stratification cases assume midfield jitter is zero-mean and small enough not to overtake the captain or undercut the weak riders — if a seed breaks that, the jitter is too wide, not the test.

- [ ] **Step 6: Add the glossary entries**

```markdown
- **field** — every rider in a race, the player included. Bot count is derived from it.
  `game/raceFormat.ts#RACE_FIELD_SIZE`
- **rolling start** — the field crosses the line already at speed, staggered single-file
  so drafting is live from the first tick. `game/raceFormat.ts#ROLLING_START_SPEED_MPS`
- **grid slot** — a rider's 1-based place in that stagger; the player's is fixed mid-pack.
  `game/raceFormat.ts#PLAYER_GRID_SLOT`
```

- [ ] **Step 7: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/raceFormat.ts game/__tests__/raceFormat-test.ts utilities/types.ts CLAUDE.md
git commit -m "feat: add race format constants, the grid and difficulty field generation"
```

---

## Task 8: Race state types, and constant-pace bots

The state shape, plus a deliberately dumb `botTactics` so the reducer in Task 9 has something to call. Task 13 replaces the body of this module; the seam does not change.

**Files:**
- Create: `game/botTactics.ts`, `game/types.ts` additions
- Modify: `utilities/types.ts`, `game/testing/helpers.ts`
- Test: `game/__tests__/botTactics-test.ts`

**Interfaces:**
- Consumes: `RacingSkills`, `EffortBudgetState`, `EffortBudgetConfig` from `utilities/types.ts`.
- Produces:
  - `RaceRider`, `RaceState`, `RaceAction` in `utilities/types.ts`
  - `BotTacticalState = "sitting in" | "covering" | "attacking" | "chasing" | "cracked"` in `game/types.ts`
  - `SIT_IN_PCT_FTP = 90` and the other band constants in `game/botTactics.ts`
  - `botTargetWatts(rider: RaceRider, state: RaceState): number`
  - `makeRaceRider(overrides)` factory in `game/testing/helpers.ts`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/botTactics-test.ts
import { SIT_IN_PCT_FTP, botTargetWatts } from "@/game/botTactics";
import { makeRaceRider, makeRaceState } from "@/game/testing/helpers";

describe("botTargetWatts (constant pace)", () => {
  it("rides the sitting-in band off its own FTP", () => {
    const rider = makeRaceRider({ ftp: 300, isPlayer: false });
    const state = makeRaceState({ riders: [rider] });
    expect(botTargetWatts(rider, state)).toBeCloseTo(300 * (SIT_IN_PCT_FTP / 100), 10);
  });

  it("reads the bot's own FTP, never the player's", () => {
    const strong = makeRaceRider({ riderId: "b1", ftp: 400, isPlayer: false });
    const weak = makeRaceRider({ riderId: "b2", ftp: 200, isPlayer: false });
    const state = makeRaceState({ riders: [strong, weak] });
    expect(botTargetWatts(strong, state)).toBeGreaterThan(botTargetWatts(weak, state));
  });

  it("returns zero for the player — their watts come from the trainer", () => {
    const player = makeRaceRider({ isPlayer: true });
    expect(botTargetWatts(player, makeRaceState({ riders: [player] }))).toBe(0);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/botTactics-test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Add the race state types to `utilities/types.ts`**

```ts
// ---------------------------------------------------------------------------
// Racing: ride-time state. The HUD reads these.
// ---------------------------------------------------------------------------

/**
 * One rider. The player and every bot carry the same fields and run the same
 * physics kernel — a bot is a rider with different numbers, which is what makes
 * bot difficulty and player progression the same dial.
 */
export interface RaceRider {
  riderId: string;
  name: string;
  isPlayer: boolean;
  ftp: number;
  skills: RacingSkills;
  matchCeiling: number;
  /** Counts up across laps; the finish is absolute. */
  distanceM: number;
  speedMps: number;
  watts: number;
  effort: EffortBudgetState;
  budget: EffortBudgetConfig;
  /** Latched for the whole race once crossed. No mid-race recovery. */
  cracked: boolean;
  attacking: boolean;
  finishTimeSec: number | null;
  lapTimesSec: number[];
}

export interface RaceState {
  trackSlug: string;
  lapDistanceM: number;
  laps: number;
  difficulty: RaceDifficulty;
  seed: number;
  /** Advances only on the 1 Hz tactical phase. Sub-steps are sterile. */
  rngCursor: number;
  /** Wire-only draft gain, carried here so `buildRaceCommit` can record it. */
  draftGainKappa: number;
  massKg: number;
  elapsedSec: number;
  pausedSec: number;
  paused: boolean;
  riders: RaceRider[];
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type RaceAction =
  | { type: "tick"; watts: number; dtSec: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end"; reason: "completed" | "abandoned" };
```

Place `RacingSkills` above `RaceRider` in the file so the reference resolves without a forward declaration concern.

- [ ] **Step 4: Add the tactical state type to `game/types.ts`**

```ts
/**
 * Bot tactical states. `corner exit` is deliberately not one of them — it is an
 * overlay on whatever the bot was already doing, not a mode it enters.
 */
export type BotTacticalState =
  | "sitting in"
  | "covering"
  | "attacking"
  | "chasing"
  | "cracked";
```

- [ ] **Step 5: Implement the constant-pace stub**

```ts
// game/botTactics.ts
import type { RaceRider, RaceState } from "@/utilities/types";

/**
 * Target bands as a percentage of the bot's *own* FTP. Traits never scale these
 * — `cornering` already shapes a corner exit through the speed ceiling, so a
 * tactical cross-term would double-count it. Difficulty never scales them
 * either; that would be rubber-banding through the back door.
 */
export const SIT_IN_PCT_FTP = 90;

/**
 * Constant pace, for now. Task 13 replaces this body with the state machine;
 * the seam — one target in watts per rider per tick — does not change.
 *
 * A pack riding a fixed band is enough to feel a draft and a corner, which is
 * the question the slice exists to answer. Tactics are not.
 */
export function botTargetWatts(rider: RaceRider, _state: RaceState): number {
  if (rider.isPlayer) return 0;
  return rider.ftp * (SIT_IN_PCT_FTP / 100);
}
```

- [ ] **Step 6: Add the fixtures**

In `game/testing/helpers.ts`:

```ts
import { defaultBudgetConfig, initBudget } from "@/game/effortBudget";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { RACE_LAPS } from "@/game/raceFormat";
import type { RaceRider, RaceState } from "@/utilities/types";

export function makeRaceRider(overrides: Partial<RaceRider> = {}): RaceRider {
  const ftp = overrides.ftp ?? 250;
  return {
    riderId: "r1",
    name: "Rider",
    isPlayer: false,
    ftp,
    skills: BASELINE_SKILLS,
    matchCeiling: 6,
    distanceM: 0,
    speedMps: 10,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(ftp),
    cracked: false,
    attacking: false,
    finishTimeSec: null,
    lapTimesSec: [],
    ...overrides,
  };
}

export function makeRaceState(overrides: Partial<RaceState> = {}): RaceState {
  return {
    trackSlug: "block-crit",
    lapDistanceM: 1200.5,
    laps: RACE_LAPS,
    difficulty: "standard",
    seed: 1,
    rngCursor: 0,
    draftGainKappa: 1,
    massKg: 93,
    elapsedSec: 0,
    pausedSec: 0,
    paused: false,
    riders: [],
    status: "active",
    endReason: null,
    ...overrides,
  };
}
```

- [ ] **Step 7: Run and watch it pass**

Run: `npx jest game/__tests__/botTactics-test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 8: Add the glossary entry**

```markdown
- **bot** — a computer-controlled rider. Same physics kernel, same effort budget, same
  crack rule as the player; only the numbers differ. `game/botTactics.ts#botTargetWatts`
```

- [ ] **Step 9: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/botTactics.ts game/types.ts game/testing/helpers.ts game/__tests__/botTactics-test.ts utilities/types.ts CLAUDE.md
git commit -m "feat: add race state types and constant-pace bot targets"
```

---

## Task 9: `game/raceReducer.ts` — the race

Eight riders, one physics kernel, sub-stepped at 0.1 s. This is the biggest task in the plan and it is not splittable: the sub-step loop, the ceiling and the draft only make sense together.

**Files:**
- Create: `game/raceReducer.ts`
- Modify: `CLAUDE.md` (glossary)
- Test: `game/__tests__/raceReducer-test.ts`

**Interfaces:**
- Consumes: everything from tasks 1–8.
- Produces:
  - `initRaceState(opts): RaceState` where `opts = { track: Track; playerFtp: number; massKg: number; difficulty: RaceDifficulty; seed: number; draftGainKappa: number }`
  - `raceReducer(state: RaceState, action: RaceAction): RaceState`
  - `playerRider(state): RaceRider`
  - `standings(state): RaceRider[]` — ordered by distance covered, finishers first
  - `gapAheadM(state, riderId): number`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/raceReducer-test.ts
import { RACE_FIELD_SIZE, RACE_LAPS, ROLLING_START_SPEED_MPS, PLAYER_GRID_SLOT, gridStartDistanceM } from "@/game/raceFormat";
import { gapAheadM, initRaceState, playerRider, raceReducer, standings } from "@/game/raceReducer";
import { cornerTargetSpeedMps } from "@/game/cornering";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceState } from "@/utilities/types";

const track = deriveTrack(THE_BLOCK);

const init = (): RaceState =>
  initRaceState({
    track,
    playerFtp: 250,
    massKg: 93,
    difficulty: "standard",
    seed: 42,
    draftGainKappa: 1.5,
  });

const run = (state: RaceState, seconds: number, watts: number): RaceState =>
  Array.from({ length: seconds }).reduce<RaceState>(
    (s) => raceReducer(s, { type: "tick", watts, dtSec: 1 }),
    state
  );

describe("initRaceState", () => {
  it("puts a full field on a staggered rolling grid", () => {
    const state = init();
    expect(state.riders).toHaveLength(RACE_FIELD_SIZE);
    expect(state.riders.every((r) => r.speedMps === ROLLING_START_SPEED_MPS)).toBe(true);
    expect(playerRider(state).distanceM).toBe(gridStartDistanceM(PLAYER_GRID_SLOT));
  });

  it("gives the player baseline skills for the whole slice", () => {
    expect(playerRider(init()).skills).toEqual(BASELINE_SKILLS);
  });

  it("is deterministic for a seed", () => {
    expect(init()).toEqual(init());
  });
});

describe("tick", () => {
  it("advances every rider through the one physics kernel", () => {
    const after = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    for (const rider of after.riders) {
      expect(rider.distanceM).toBeGreaterThan(gridStartDistanceM(RACE_FIELD_SIZE));
    }
    expect(after.elapsedSec).toBe(1);
  });

  it("bills the player's measured watts against their budget", () => {
    const after = run(init(), 10, 400);
    expect(playerRider(after).effort.burnedJ).toBeGreaterThan(0);
  });

  it("holds the corner ceiling regardless of watts", () => {
    // Ride the opening 150 m descent into T1 flat out; the ceiling still binds.
    const after = run(init(), 20, 600);
    const player = playerRider(after);
    const ceiling = cornerTargetSpeedMps(BASELINE_SKILLS, track.corners[0].radiusM);
    const lapLocal = player.distanceM % track.lapDistanceM;
    const inT1 =
      lapLocal >= track.corners[0].entryDistanceM &&
      lapLocal <= track.corners[0].exitDistanceM;
    if (inT1) expect(player.speedMps).toBeLessThanOrEqual(ceiling + 1e-9);
  });

  it("sub-steps without consuming the PRNG — the roll stream is sterile", () => {
    const a = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    const b = raceReducer(init(), { type: "tick", watts: 250, dtSec: 1 });
    expect(a.rngCursor).toBe(b.rngCursor);
    expect(a).toEqual(b);
  });

  it("shelters a rider on a wheel — the draft is live from tick 0", () => {
    const state = init();
    const player = playerRider(state);
    const ahead = state.riders.find((r) => r.distanceM > player.distanceM);
    expect(ahead).toBeDefined();
    expect(gapAheadM(state, player.riderId)).toBeLessThan(10);
  });

  it("does nothing while paused", () => {
    const paused = raceReducer(init(), { type: "pause" });
    const after = raceReducer(paused, { type: "tick", watts: 250, dtSec: 1 });
    expect(after.riders).toEqual(paused.riders);
    expect(after.pausedSec).toBe(1);
  });
});

describe("finishing", () => {
  it("ends when the player crosses, and places riders still on the road", () => {
    let state = init();
    const player = state.riders.findIndex((r) => r.isPlayer);
    state = {
      ...state,
      riders: state.riders.map((r, i) =>
        i === player ? { ...r, distanceM: track.lapDistanceM * RACE_LAPS - 1 } : r
      ),
    };
    const after = run(state, 3, 300);
    expect(after.status).toBe("ended");
    expect(after.endReason).toBe("completed");
    expect(playerRider(after).finishTimeSec).not.toBeNull();
    const placed = standings(after);
    expect(placed).toHaveLength(RACE_FIELD_SIZE);
    expect(placed.some((r) => r.finishTimeSec === null)).toBe(true);
  });

  it("records a lap time each time a rider crosses the line", () => {
    let state = init();
    state = {
      ...state,
      riders: state.riders.map((r) =>
        r.isPlayer ? { ...r, distanceM: track.lapDistanceM - 2 } : r
      ),
    };
    const after = run(state, 2, 300);
    expect(playerRider(after).lapTimesSec).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/raceReducer-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// game/raceReducer.ts
import { botTargetWatts } from "@/game/botTactics";
import { brakeArmed, speedCeilingMps } from "@/game/cornering";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import { draftedCwKgPerM } from "@/game/drafting";
import { defaultBudgetConfig, initBudget, updateBudget } from "@/game/effortBudget";
import { gapBetween } from "@/game/lapPosition";
import {
  PLAYER_GRID_SLOT,
  RACE_LAPS,
  RACE_SUBSTEP_SEC,
  ROLLING_START_SPEED_MPS,
  generateField,
  gridStartDistanceM,
} from "@/game/raceFormat";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import type {
  RaceAction,
  RaceDifficulty,
  RaceRider,
  RaceState,
  Track,
} from "@/utilities/types";

export interface InitRaceOptions {
  track: Track;
  playerFtp: number;
  massKg: number;
  difficulty: RaceDifficulty;
  /** Minted at the impure edge — the setup screen — and never generated here. */
  seed: number;
  draftGainKappa: number;
}

export function initRaceState(opts: InitRaceOptions): RaceState {
  const { track, playerFtp, massKg, difficulty, seed, draftGainKappa } = opts;

  const player: RaceRider = {
    riderId: "player",
    name: "You",
    isPlayer: true,
    ftp: playerFtp,
    skills: BASELINE_SKILLS,
    matchCeiling: Number.POSITIVE_INFINITY,
    distanceM: gridStartDistanceM(PLAYER_GRID_SLOT),
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(playerFtp),
    cracked: false,
    attacking: false,
    finishTimeSec: null,
    lapTimesSec: [],
  };

  const bots = generateField(playerFtp, difficulty, seed).map<RaceRider>((spec) => ({
    riderId: spec.riderId,
    name: spec.name,
    isPlayer: false,
    ftp: spec.ftp,
    skills: spec.skills,
    matchCeiling: spec.matchCeiling,
    distanceM: gridStartDistanceM(spec.gridSlot),
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(spec.ftp),
    cracked: false,
    attacking: false,
    finishTimeSec: null,
    lapTimesSec: [],
  }));

  return {
    trackSlug: track.slug,
    lapDistanceM: track.lapDistanceM,
    laps: RACE_LAPS,
    difficulty,
    seed,
    rngCursor: 0,
    draftGainKappa,
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    paused: false,
    riders: [player, ...bots],
    status: "active",
    endReason: null,
  };
}

/** The rider immediately ahead, or `null` at the front of the race. */
function nearestAhead(state: RaceState, rider: RaceRider): RaceRider | null {
  let best: RaceRider | null = null;
  for (const other of state.riders) {
    if (other.riderId === rider.riderId) continue;
    if (other.distanceM <= rider.distanceM) continue;
    if (best === null || other.distanceM < best.distanceM) best = other;
  }
  return best;
}

export function gapAheadM(state: RaceState, riderId: string): number {
  const rider = state.riders.find((r) => r.riderId === riderId);
  if (!rider) return Number.POSITIVE_INFINITY;
  const ahead = nearestAhead(state, rider);
  return ahead ? gapBetween(ahead.distanceM, rider.distanceM) : Number.POSITIVE_INFINITY;
}

export function playerRider(state: RaceState): RaceRider {
  const player = state.riders.find((r) => r.isPlayer);
  if (!player) throw new Error("race has no player");
  return player;
}

/** Finishers by time, then everyone still on the road by distance covered. */
export function standings(state: RaceState): RaceRider[] {
  return [...state.riders].sort((a, b) => {
    if (a.finishTimeSec !== null && b.finishTimeSec !== null) {
      return a.finishTimeSec - b.finishTimeSec;
    }
    if (a.finishTimeSec !== null) return -1;
    if (b.finishTimeSec !== null) return 1;
    return b.distanceM - a.distanceM;
  });
}

/**
 * The track is not carried in state — it is derived from an authored constant
 * and would bloat every snapshot. The reducer is called through a closure that
 * binds it, so `game/` still takes all its input as parameters.
 */
export function makeRaceReducer(track: Track) {
  return function raceReducer(state: RaceState, action: RaceAction): RaceState {
    switch (action.type) {
      case "pause":
        return { ...state, paused: true };
      case "resume":
        return { ...state, paused: false };
      case "end":
        return { ...state, status: "ended", endReason: action.reason };
      case "tick":
        return tick(track, state, action.watts, action.dtSec);
    }
  };
}

function tick(
  track: Track,
  state: RaceState,
  playerWatts: number,
  dtSec: number
): RaceState {
  if (state.status === "ended") return state;
  if (state.paused) return { ...state, pausedSec: state.pausedSec + dtSec };

  const finishM = state.lapDistanceM * state.laps;
  const steps = Math.max(1, Math.round(dtSec / RACE_SUBSTEP_SEC));
  const stepSec = dtSec / steps;

  // Watts are held constant across the sub-steps of a tick: the trainer reports
  // at ~1 Hz, and interpolating would be inventing data. The fidelity we do want
  // — corner entry, exit, draft gaps to a tenth of a second — lives in the
  // integrator, not in the sample rate.
  let riders = state.riders.map((rider) => ({
    ...rider,
    watts: rider.isPlayer ? playerWatts : botTargetWatts(rider, state),
  }));

  let elapsedSec = state.elapsedSec;

  for (let step = 0; step < steps; step += 1) {
    const snapshot: RaceState = { ...state, riders };
    elapsedSec += stepSec;

    riders = riders.map((rider) => {
      if (rider.finishTimeSec !== null) return rider;

      const ahead = nearestAhead(snapshot, rider);
      const gapM = ahead
        ? gapBetween(ahead.distanceM, rider.distanceM)
        : Number.POSITIVE_INFINITY;

      const gradePct = gradeFor(track, rider.distanceM);
      const nextSpeed = advanceVirtualSpeed({
        watts: rider.watts,
        gradePct,
        massKg: state.massKg,
        speedMps: rider.speedMps,
        dt: stepSec,
        cwKgPerM: draftedCwKgPerM(gapM, rider.skills),
      });

      // The ceiling is the model's, and watts cannot buy through it. The grade
      // spike written to the trainer only makes the wall felt; if the write is
      // late or lost, the race is still correct.
      const ceiling = speedCeilingMps(track, rider.skills, rider.distanceM, rider.speedMps);
      const speedMps = Math.min(nextSpeed, ceiling);
      const distanceM = rider.distanceM + speedMps * stepSec;

      const lapsBefore = Math.floor(Math.max(0, rider.distanceM) / state.lapDistanceM);
      const lapsAfter = Math.floor(Math.max(0, distanceM) / state.lapDistanceM);
      const lapTimesSec =
        lapsAfter > lapsBefore && rider.distanceM >= 0
          ? [...rider.lapTimesSec, elapsedSec]
          : rider.lapTimesSec;

      const effort = updateBudget(rider.effort, rider.watts, stepSec, rider.budget);
      const finishTimeSec = distanceM >= finishM ? elapsedSec : null;

      return { ...rider, speedMps, distanceM, effort, lapTimesSec, finishTimeSec };
    });
  }

  const player = riders.find((r) => r.isPlayer);
  const finished = player?.finishTimeSec !== null && player?.finishTimeSec !== undefined;

  return {
    ...state,
    riders,
    elapsedSec,
    // Consume no randomness here. The tactical phase in Task 13 owns the cursor,
    // and it runs once per 1 Hz tick after the sub-steps — so changing
    // RACE_SUBSTEP_SEC must never change the roll stream.
    status: finished ? "ended" : state.status,
    endReason: finished ? "completed" : state.endReason,
  };
}

function gradeFor(track: Track, distanceM: number): number {
  const lapLocalM =
    distanceM - Math.floor(distanceM / track.lapDistanceM) * track.lapDistanceM;
  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }
  return gradePct;
}
```

The test file imports `raceReducer` directly. Export a bound convenience reducer alongside the factory — The Block is the only track in the slice, and a second track means a second binding, not a field on state:

```ts
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

/** The Block is the only track in the slice. */
export const raceReducer = makeRaceReducer(deriveTrack(THE_BLOCK));
```

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest game/__tests__/raceReducer-test.ts`
Expected: PASS, 11 tests.

- [ ] **Step 5: Add the glossary entry**

```markdown
- **race** — a ride against a field of bots over laps of a track, graded by finish
  position rather than by power held. `game/raceReducer.ts#initRaceState`
```

- [ ] **Step 6: Full suite, typecheck, lint, commit**

```bash
npm test && npm run typecheck && npm run lint
git add game/raceReducer.ts game/__tests__/raceReducer-test.ts CLAUDE.md
git commit -m "feat: add the race reducer with sub-stepped field physics"
```

---

## Task 10: `hooks/useRaceSession.ts` — the composed grade write

The one place terrain, brake spike and draft offset are summed into a single grade and handed to the trainer. Everything upstream is pure; everything downstream is the write-safety layer that already landed.

**Files:**
- Create: `hooks/useRaceSession.ts`
- Test: `hooks/__tests__/useRaceSession.test.ts`

**Interfaces:**
- Consumes: `raceReducer`, `initRaceState`, `playerRider` from `game/raceReducer.ts`; `brakeArmed`, `BRAKE_GRADE_OFFSET_PCT` from `game/cornering.ts`; `draftGradeOffsetPct`, `quantiseDraftOffsetPct`, `effectiveShelter` from `game/drafting.ts`; `useRideClock`.
- Produces:
  - `composeRaceGradePct(input): number` — exported pure, so it is testable without React
  - `useRaceSession(opts): { state, gradePct, shelter, pause, resume, end }`

- [ ] **Step 1: Write the failing test for the pure composer**

```ts
// hooks/__tests__/useRaceSession.test.ts
import { BRAKE_GRADE_OFFSET_PCT } from "@/game/cornering";
import { DRAFT_MAX_OFFSET_PCT } from "@/game/drafting";
import { composeRaceGradePct } from "@/hooks/useRaceSession";

describe("composeRaceGradePct", () => {
  const base = {
    terrainPct: 0,
    braking: false,
    shelter: 0,
    speedMps: 11.1,
    massKg: 93,
    kappa: 1.5,
    lastDraftPct: 0,
  };

  it("writes the terrain when nothing else applies", () => {
    expect(composeRaceGradePct({ ...base, terrainPct: 8 }).gradePct).toBe(8);
  });

  it("adds the spike on top of the authored grade, never instead of it", () => {
    const { gradePct } = composeRaceGradePct({ ...base, terrainPct: 8, braking: true });
    expect(gradePct).toBe(8 + BRAKE_GRADE_OFFSET_PCT);
  });

  it("zeroes the draft offset for the whole armed brake window", () => {
    const { gradePct, draftPct } = composeRaceGradePct({
      ...base,
      braking: true,
      shelter: 0.4,
      lastDraftPct: -1.5,
    });
    expect(draftPct).toBe(0);
    expect(gradePct).toBe(BRAKE_GRADE_OFFSET_PCT);
  });

  it("subtracts a quantised draft offset when sheltered and not braking", () => {
    const { gradePct, draftPct } = composeRaceGradePct({ ...base, shelter: 0.4 });
    expect(draftPct).toBeLessThan(0);
    expect(draftPct % 0.25).toBeCloseTo(0, 10);
    expect(gradePct).toBeCloseTo(draftPct, 10);
  });

  it("keeps the draft at a fraction of the spike", () => {
    const { draftPct } = composeRaceGradePct({ ...base, shelter: 0.4, speedMps: 14, kappa: 2 });
    expect(Math.abs(draftPct)).toBeLessThanOrEqual(DRAFT_MAX_OFFSET_PCT);
    expect(Math.abs(draftPct)).toBeLessThan(BRAKE_GRADE_OFFSET_PCT / 4 + 0.01);
  });

  it("holds the last written draft inside the dead band", () => {
    const first = composeRaceGradePct({ ...base, shelter: 0.4 });
    const nudged = composeRaceGradePct({
      ...base,
      shelter: 0.39,
      lastDraftPct: first.draftPct,
    });
    expect(nudged.draftPct).toBe(first.draftPct);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest hooks/__tests__/useRaceSession.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the composer and the hook**

```ts
// hooks/useRaceSession.ts
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { BRAKE_GRADE_OFFSET_PCT, brakeArmed } from "@/game/cornering";
import {
  DEFAULT_DRAFT_GAIN_KAPPA,
  draftGradeOffsetPct,
  effectiveShelter,
  quantiseDraftOffsetPct,
} from "@/game/drafting";
import { gapAheadM, initRaceState, makeRaceReducer, playerRider } from "@/game/raceReducer";
import { SIM_CRR, SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import { useRideClock } from "@/hooks/useRideClock";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty, RaceState } from "@/utilities/types";

export interface ComposeGradeInput {
  terrainPct: number;
  /** Is the *write* window open — not whether the model is braking. */
  braking: boolean;
  shelter: number;
  speedMps: number;
  massKg: number;
  kappa: number;
  lastDraftPct: number;
}

/**
 * The one grade field carries three things at once, in priority order:
 * terrain, the corner spike, and the draft offset.
 *
 * The spike has priority because it is 8-10% and unmistakable, where the draft
 * is sub-percent and never resolves as an event. Zeroing the draft for the whole
 * armed window keeps the wall clean; the model and the HUD stay sheltered
 * throughout, so only the feel changes.
 */
export function composeRaceGradePct(input: ComposeGradeInput): {
  gradePct: number;
  draftPct: number;
} {
  const { terrainPct, braking, shelter, speedMps, massKg, kappa, lastDraftPct } = input;

  if (braking) {
    return { gradePct: terrainPct + BRAKE_GRADE_OFFSET_PCT, draftPct: 0 };
  }

  const desired = draftGradeOffsetPct(shelter, speedMps, massKg, kappa);
  const draftPct = quantiseDraftOffsetPct(desired, lastDraftPct);
  return { gradePct: terrainPct + draftPct, draftPct };
}

export interface UseRaceSessionOptions {
  playerFtp: number;
  massKg: number;
  difficulty: RaceDifficulty;
  seed: number;
  draftGainKappa?: number;
  /** Absent in tests and on a dumb trainer. */
  onSimParameters?: (params: {
    gradePct: number;
    crr: number;
    cwKgPerM: number;
    windSpeedMps: number;
  }) => void;
  watts: number;
}

const track = deriveTrack(THE_BLOCK);
const raceReducer = makeRaceReducer(track);

export function useRaceSession(opts: UseRaceSessionOptions) {
  const { playerFtp, massKg, difficulty, seed, watts, onSimParameters } = opts;
  const kappa = opts.draftGainKappa ?? DEFAULT_DRAFT_GAIN_KAPPA;

  const [state, dispatch] = useReducer(
    raceReducer,
    { track, playerFtp, massKg, difficulty, seed, draftGainKappa: kappa },
    initRaceState
  );

  const lastDraftPct = useRef(0);
  const [gradePct, setGradePct] = useState(0);
  const [shelter, setShelter] = useState(0);

  const { elapsedSec } = useRideClock({ paused: state.paused });

  useEffect(() => {
    if (state.status === "ended") return;
    dispatch({ type: "tick", watts, dtSec: 1 });
    // The clock is the only driver; watts are read at the moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsedSec]);

  const player = playerRider(state);

  useEffect(() => {
    const gapM = gapAheadM(state, player.riderId);
    const nextShelter = effectiveShelter(gapM, player.skills);
    const terrainPct = trackGradeAt(player.distanceM);
    const braking = brakeArmed(track, player.skills, player.distanceM, player.speedMps);

    const { gradePct: next, draftPct } = composeRaceGradePct({
      terrainPct,
      braking,
      shelter: nextShelter,
      speedMps: player.speedMps,
      massKg: state.massKg,
      kappa: state.draftGainKappa,
      lastDraftPct: lastDraftPct.current,
    });

    lastDraftPct.current = draftPct;
    setShelter(nextShelter);
    setGradePct(next);

    // Dedup, indication gating and desired-to-applied reconciliation all live in
    // the BLE layer (#26). This hook writes what it wants and does not rate-limit.
    onSimParameters?.({
      gradePct: next,
      crr: SIM_CRR,
      cwKgPerM: SIM_CW_KG_PER_M, // pinned — `cw` is not honoured, the grade carries the draft
      windSpeedMps: 0,
    });
  }, [state, player, onSimParameters]);

  const pause = useCallback(() => dispatch({ type: "pause" }), []);
  const resume = useCallback(() => dispatch({ type: "resume" }), []);
  const end = useCallback(
    () => dispatch({ type: "end", reason: "abandoned" }),
    []
  );

  return useMemo(
    () => ({ state, gradePct, shelter, pause, resume, end }),
    [state, gradePct, shelter, pause, resume, end]
  );
}

function trackGradeAt(distanceM: number): number {
  const lapLocalM =
    distanceM - Math.floor(distanceM / track.lapDistanceM) * track.lapDistanceM;
  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }
  return gradePct;
}
```

Match `useRideClock`'s actual signature and `useCourseSession`'s existing shape rather than the sketch above where they differ — the hook layer's job is to look like its neighbours.

- [ ] **Step 4: Run and watch it pass**

Run: `npx jest hooks/__tests__/useRaceSession.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add hooks/useRaceSession.ts hooks/__tests__/useRaceSession.test.ts
git commit -m "feat: compose terrain, brake spike and draft offset into one grade write"
```

---

## Task 11: `app/race.tsx` — the way in

Setup screen mirroring `/course/[id]`: track name, 6 laps, 8 riders, a three-level difficulty selector, and a Start that mints the seed and pushes to `/raceRide`.

**Files:**
- Create: `app/race.tsx`
- Modify: `app/(tabs)/rideHub.tsx`
- Test: `app/__tests__/race.test.tsx`

**Interfaces:**
- Consumes: `RACE_LAPS`, `RACE_FIELD_SIZE`, `DIFFICULTY_TABLE` from `game/raceFormat.ts`; `deriveTrack`, `THE_BLOCK`; `useStartRideGate`.
- Produces: a route push to `/raceRide` with `{ trackId, difficulty, seed }`.

- [ ] **Step 1: Write the failing test**

```tsx
// app/__tests__/race.test.tsx
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import RaceSetupScreen from "@/app/race";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

describe("race setup", () => {
  it("renders the format without importing a reducer", () => {
    render(<RaceSetupScreen />);
    expect(screen.getByText("The Block")).toBeTruthy();
    expect(screen.getByText(`${RACE_LAPS} laps · ${RACE_FIELD_SIZE} riders`)).toBeTruthy();
  });

  it("offers all three difficulties", () => {
    render(<RaceSetupScreen />);
    expect(screen.getByText("Easy")).toBeTruthy();
    expect(screen.getByText("Standard")).toBeTruthy();
    expect(screen.getByText("Hard")).toBeTruthy();
  });

  it("mints a seed at Start and carries it as a route param", () => {
    render(<RaceSetupScreen />);
    fireEvent.press(screen.getByText("Hard"));
    fireEvent.press(screen.getByText("Start"));
    expect(router.push).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/raceRide",
        params: expect.objectContaining({ trackId: "block-crit", difficulty: "hard" }),
      })
    );
    const call = (router.push as jest.Mock).mock.calls[0][0];
    expect(Number.isFinite(Number(call.params.seed))).toBe(true);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest app/__tests__/race.test.tsx`
Expected: FAIL — `@/app/race` not found.

- [ ] **Step 3: Implement the screen**

Model it on `app/course/[id].tsx`. Requirements, all load-bearing:

- Reads `RACE_LAPS`, `RACE_FIELD_SIZE` and `THE_BLOCK` directly. **It must not import `raceReducer`** — a screen importing a reducer to read a lap count is the wrong dependency, and it is the reason `raceFormat.ts` exists.
- The difficulty selector persists the last choice through the same AsyncStorage helper the app already uses for remembered preferences, and defaults to `standard`.
- **Start mints the seed** — `Math.floor(Math.random() * 2 ** 31)` — because the screen is the impure edge, the same place `rideId` and `endedAtMs` already come from. `game/` never sees a source of randomness, only a number.
- Start passes through `useStartRideGate`, exactly as the course setup screen does, so the trainer-connection gate is not bypassed.
- Push `{ pathname: "/raceRide", params: { trackId, difficulty, seed } }`. Replay is then a route push with three params; no replay UI ships.

- [ ] **Step 4: Add the hub card**

In `app/(tabs)/rideHub.tsx`, replace the `__DEV__`-gated "Race (prototype)" card with a real fourth card:

```tsx
<RideCard
  title="Race"
  subtitle="Six laps of The Block against seven riders"
  href="/race"
/>
```

Match the existing `RideCard` prop names. **No home-screen card** — `rideHub.tsx` documents itself as the one way into every ride type.

- [ ] **Step 5: Run and watch it pass**

Run: `npx jest app/__tests__/race.test.tsx`
Expected: PASS, 3 tests.

- [ ] **Step 6: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add app/race.tsx app/__tests__/race.test.tsx "app/(tabs)/rideHub.tsx"
git commit -m "feat: add the race setup screen and hub card"
```

---

## Task 12: `app/raceRide.tsx` — the rideable checkpoint

Promote the prototype components to real ones fed by the reducer, delete the canned feed, and ride it.

**Files:**
- Create: `app/raceRide.tsx`
- Modify: move `components/race/prototype/{RaceMap,RaceDots,RaceHud,glide,gap}.tsx?` up to `components/race/`
- Delete: `components/race/prototype/{cannedRace.ts,useCannedRace.ts,RaceDevControls.tsx}`, `app/raceProto.tsx`
- Test: `components/race/__tests__/*` (move the existing prototype tests up with the components)

**Interfaces:**
- Consumes: `useRaceSession`, `standings`, `gapAheadM`, `playerRider`; `screenPointTable`, `fitTrack` from `tracks/geometry.ts`.
- Produces: the ridden screen. No new pure exports.

- [ ] **Step 1: Move the components and keep the tests green**

```bash
git mv components/race/prototype/RaceMap.tsx components/race/RaceMap.tsx
git mv components/race/prototype/RaceDots.tsx components/race/RaceDots.tsx
git mv components/race/prototype/RaceHud.tsx components/race/RaceHud.tsx
git mv components/race/prototype/glide.ts components/race/glide.ts
git mv components/race/prototype/gap.ts components/race/gap.ts
git mv components/race/prototype/__tests__ components/race/__tests__
```

Update the import paths inside the moved files and their tests. Run `npm test` — the existing prototype tests must stay green through the move. Commit the move on its own so the diff is readable:

```bash
npm test && npm run typecheck
git commit -am "refactor: promote the race screen components out of prototype/"
```

- [ ] **Step 2: Write the failing test for the real screen**

```tsx
// app/__tests__/raceRide.test.tsx
import { render, screen } from "@testing-library/react-native";

import RaceRideScreen from "@/app/raceRide";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";

jest.mock("expo-router", () => ({
  router: { back: jest.fn() },
  useLocalSearchParams: () => ({
    trackId: "block-crit",
    difficulty: "standard",
    seed: "42",
  }),
}));

describe("race ride screen", () => {
  it("shows the lap and field readouts from the reducer's own state", () => {
    render(<RaceRideScreen />);
    expect(screen.getByText(`LAP 1/${RACE_LAPS}`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`P \\d/${RACE_FIELD_SIZE}`))).toBeTruthy();
  });

  it("draws a dot for every rider in the field", () => {
    render(<RaceRideScreen />);
    expect(screen.getAllByTestId(/race-dot-/)).toHaveLength(RACE_FIELD_SIZE);
  });
});
```

- [ ] **Step 3: Run and watch it fail**

Run: `npx jest app/__tests__/raceRide.test.tsx`
Expected: FAIL — `@/app/raceRide` not found.

- [ ] **Step 4: Implement the screen**

Wire `useRaceSession` into the promoted components. Everything below was settled by riding the prototype — do not redesign it:

- **The map** is one polyline for one lap, stroked per grade so the 8 % wall is visible before it is reached, with the whole lap fixed in view. `screenPointTable` pre-projects it because a Reanimated worklet cannot call into `tracks/`.
- **Dots chase rather than catch.** Aim one tick of travel ahead, overrun the replacing tick by 200 ms, linear easing, a late tick has its lateness subtracted with a 250 ms floor, and a background or deliberate jump **snaps**. Costs a constant ~0.2 s of lag. This is `glide.ts`, already written and tested — reuse it, do not reimplement.
- **Player r6.5 with a contrasting stroke, drawn last; bots r5.** Attacking gets a halo ring, cracked drops to 45 % opacity. Wire both flags from `RaceRider`.
- **Both gaps are stationary in the HUD**, in seconds at the player's own speed: rider ahead and leader. 2 s EMA framed in time; the rider-ahead figure gets 1 m / 2-tick hysteresis, the leader gets none. This is `gap.ts` — reuse it.
- **HUD:** `LAP n/6` top left, `P n/8` top right with the two gaps beneath, bottom bar of watts, km/h, grade and the three-chevron draft indicator fed by `shelter`.
- **Overlapping riders read as one dot, and that is accepted.** Do not add zoom, exaggeration or a pack-count badge. Map legibility is a future workflow.
- **No braking prompt and no braking-zone indicator.**
- Commit on exit through `buildRaceCommit` is Task 16; for now, ending returns to the hub.

- [ ] **Step 5: Delete the scaffolding**

```bash
git rm components/race/prototype/cannedRace.ts \
       components/race/prototype/useCannedRace.ts \
       components/race/prototype/RaceDevControls.tsx \
       app/raceProto.tsx
```

The `__DEV__` ×1/×2/×4 exaggeration control goes with `RaceDevControls`. It existed to confirm that the honest map really is the unreadable one; that question is answered and the control is not a feature.

- [ ] **Step 6: Run everything**

```bash
npm test && npm run typecheck && npm run lint
```

- [ ] **Step 7: Commit**

```bash
git add app/raceRide.tsx app/__tests__/raceRide.test.tsx components/race
git commit -m "feat: add the race ride screen fed by the race reducer"
```

- [ ] **Step 8: RIDE IT — this is the checkpoint the slice exists for**

```bash
npx expo run:ios
```

Bluetooth does not exist on the simulator, and the whole point is the trainer. Ride it on hardware, on a real KICKR, and answer:

1. **Does the corner brake feel like a corner?** The spike is written 1.7 s early and released 2.5 s before the exit. Does the wall land where a corner is, or somewhere arbitrary? Does it release in time to sprint out, or does it stand into the straight?
2. **Can you tell when you lose the wheel, without looking at the HUD?** Expect ~3 s of lag in the answer — losing the wheel does not register as an event at any gain. Ride κ = 1 as the control, then 1.5, then 2.0, preset per ride and ranked afterwards. **Do not turn a labelled knob mid-ride** — a dial you can see is a dial you will rationalise.
3. Does T4's 30 m of crest give enough braking room after the wall, or is the approach faster than assumed?
4. Does a 9 % spike stacked on the 8 % wall clamp?

Record the answers on the map issue before starting Task 13. If braking or drafting do not feel right, **tuning those constants is the next work**, not bot tactics.

---

## Task 13: `game/botTactics.ts` — the state machine

Replace the constant-pace stub. The seam does not change: one target in watts per rider per tick.

**Files:**
- Modify: `game/botTactics.ts`, `game/types.ts`
- Test: `game/__tests__/botTactics-test.ts` (extend)

**Interfaces:**
- Consumes: `mulberry32`; `toMatches` from `game/effortBudget.ts`; `gapBetween`.
- Produces:
  - `BotMemory { state: BotTacticalState; kickUntilSec: number | null; pullUntilSec: number | null; chaseCommitted: boolean | null }` in `game/types.ts`
  - Band constants: `SIT_IN_PCT_FTP = 90`, `COVER_PCT_FTP = 110`, `ATTACK_PCT_FTP = 150`, `CHASE_PCT_FTP = 132`, `CRACKED_PCT_FTP = 65`
  - `COVER_GAP_M = 6`, `SETTLE_GAP_M = 3`, `EXIT_KICK_PP = 30`, `EXIT_KICK_SEC = 4`, `EXIT_KICK_CAP_PCT = 150`, `TOKEN_PULL_PCT = 105`, `TOKEN_PULL_SEC = 10`, `HANDOFF_PCT = 85`
  - `tacticalPhase(state: RaceState, memories: Record<string, BotMemory>): { memories; rngCursor }`
  - `botTargetWatts(rider, state, memory): number`

- [ ] **Step 1: Write the failing tests**

```ts
// appended to game/__tests__/botTactics-test.ts
import {
  ATTACK_PCT_FTP,
  CHASE_PCT_FTP,
  COVER_GAP_M,
  COVER_PCT_FTP,
  CRACKED_PCT_FTP,
  SETTLE_GAP_M,
  SIT_IN_PCT_FTP,
  TOKEN_PULL_PCT,
  botTargetWatts,
  tacticalPhase,
} from "@/game/botTactics";
import { makeBotMemory, makeRaceRider, makeRaceState } from "@/game/testing/helpers";

describe("tactical states", () => {
  it("covers a gap over 6 m and settles back at 3 m", () => {
    const bot = makeRaceRider({ riderId: "b", isPlayer: false, distanceM: 0 });
    const ahead = makeRaceRider({ riderId: "a", isPlayer: false, distanceM: COVER_GAP_M + 1 });
    const opened = tacticalPhase(makeRaceState({ riders: [ahead, bot] }), {
      b: makeBotMemory(),
    });
    expect(opened.memories.b.state).toBe("covering");

    const closed = tacticalPhase(
      makeRaceState({
        riders: [{ ...ahead, distanceM: SETTLE_GAP_M - 0.5 }, bot],
      }),
      opened.memories
    );
    expect(closed.memories.b.state).toBe("sitting in");
  });

  it("emits the band for its state, off its own FTP", () => {
    const bot = makeRaceRider({ ftp: 300, isPlayer: false });
    const state = makeRaceState({ riders: [bot] });
    expect(botTargetWatts(bot, state, makeBotMemory({ state: "sitting in" }))).toBeCloseTo(
      300 * (SIT_IN_PCT_FTP / 100),
      10
    );
    expect(botTargetWatts(bot, state, makeBotMemory({ state: "covering" }))).toBeCloseTo(
      300 * (COVER_PCT_FTP / 100),
      10
    );
    expect(botTargetWatts(bot, state, makeBotMemory({ state: "attacking" }))).toBeCloseTo(
      300 * (ATTACK_PCT_FTP / 100),
      10
    );
    expect(botTargetWatts(bot, state, makeBotMemory({ state: "chasing" }))).toBeCloseTo(
      300 * (CHASE_PCT_FTP / 100),
      10
    );
    expect(botTargetWatts(bot, state, makeBotMemory({ state: "cracked" }))).toBeCloseTo(
      300 * (CRACKED_PCT_FTP / 100),
      10
    );
  });

  it("does not scale a band by any trait", () => {
    const weak = makeRaceRider({ riderId: "w", ftp: 300, isPlayer: false });
    const strong = makeRaceRider({
      riderId: "s",
      ftp: 300,
      isPlayer: false,
      skills: { braking: 100, cornering: 100, drafting: 100, attacking: 100 },
    });
    const state = makeRaceState({ riders: [weak, strong] });
    const memory = makeBotMemory({ state: "sitting in" });
    expect(botTargetWatts(weak, state, memory)).toBe(botTargetWatts(strong, state, memory));
  });

  it("latches cracked for the whole race once the match ceiling is crossed", () => {
    const spent = makeRaceRider({
      riderId: "b",
      isPlayer: false,
      matchCeiling: 2,
      effort: { burnedJ: 1e9, peakBurnedJ: 1e9 },
    });
    const first = tacticalPhase(makeRaceState({ riders: [spent] }), { b: makeBotMemory() });
    expect(first.memories.b.state).toBe("cracked");

    const recovered = { ...spent, effort: { burnedJ: 0, peakBurnedJ: 1e9 } };
    const later = tacticalPhase(makeRaceState({ riders: [recovered] }), first.memories);
    expect(later.memories.b.state).toBe("cracked");
  });

  it("pulls on the front, then hands off", () => {
    const front = makeRaceRider({ riderId: "f", isPlayer: false, distanceM: 100 });
    const behind = makeRaceRider({ riderId: "x", isPlayer: false, distanceM: 90 });
    const state = makeRaceState({ riders: [front, behind] });
    const pulling = makeBotMemory({ state: "sitting in", pullUntilSec: 5 });
    expect(botTargetWatts(front, { ...state, elapsedSec: 1 }, pulling)).toBeCloseTo(
      front.ftp * (TOKEN_PULL_PCT / 100),
      10
    );
  });
});

describe("determinism", () => {
  it("consumes the PRNG only on the tactical phase", () => {
    const state = makeRaceState({
      riders: [makeRaceRider({ riderId: "b", isPlayer: false })],
      rngCursor: 5,
    });
    const a = tacticalPhase(state, { b: makeBotMemory() });
    const b = tacticalPhase(state, { b: makeBotMemory() });
    expect(a).toEqual(b);
    expect(a.rngCursor).toBeGreaterThanOrEqual(state.rngCursor);
  });
});
```

Add `makeBotMemory` to `game/testing/helpers.ts` alongside the other race factories.

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/botTactics-test.ts`
Expected: FAIL — the new exports do not exist.

- [ ] **Step 3: Implement**

Replace the module body. The bands, the dispatch and the crack latch in full:

```ts
// game/botTactics.ts
import { toMatches } from "@/game/effortBudget";
import { gapBetween } from "@/game/lapPosition";
import { mulberry32 } from "@/game/storySignature";
import type { BotMemory, BotTacticalState } from "@/game/types";
import type { RaceRider, RaceState } from "@/utilities/types";

/**
 * Targets as a percentage of the bot's *own* FTP.
 *
 * No trait scales these — `cornering` already shapes a corner exit through the
 * speed ceiling, so a tactical cross-term would double-count it and make "what
 * does +10 cornering buy?" unanswerable. No difficulty scales them either; that
 * would be rubber-banding through the back door. Difficulty moves means and
 * ceilings, never bands.
 */
export const SIT_IN_PCT_FTP = 90;
export const COVER_PCT_FTP = 110;
export const ATTACK_PCT_FTP = 150;
export const CHASE_PCT_FTP = 132;
export const CRACKED_PCT_FTP = 65;

export const COVER_GAP_M = 6;
export const SETTLE_GAP_M = 3; // hysteresis, so two riders trading wheels do not oscillate

export const EXIT_KICK_PP = 30;
export const EXIT_KICK_SEC = 4;
export const EXIT_KICK_CAP_PCT = 150;
export const TOKEN_PULL_PCT = 105;
export const TOKEN_PULL_SEC = 10;
export const HANDOFF_PCT = 85;

const BAND: Record<BotTacticalState, number> = {
  "sitting in": SIT_IN_PCT_FTP,
  covering: COVER_PCT_FTP,
  attacking: ATTACK_PCT_FTP,
  chasing: CHASE_PCT_FTP,
  cracked: CRACKED_PCT_FTP,
};

export const INITIAL_BOT_MEMORY: BotMemory = {
  state: "sitting in",
  kickUntilSec: null,
  pullUntilSec: null,
  chaseCommitted: null,
};

export function botTargetWatts(
  rider: RaceRider,
  state: RaceState,
  // The first tick runs before any tactical phase has seeded a memory.
  memory: BotMemory = INITIAL_BOT_MEMORY
): number {
  if (rider.isPlayer) return 0;

  let pct = BAND[memory.state];

  if (memory.state !== "cracked") {
    // Overlays modify whatever the bot was already doing. Neither is a state.
    if (memory.pullUntilSec !== null && state.elapsedSec < memory.pullUntilSec) {
      pct = TOKEN_PULL_PCT;
    } else if (memory.pullUntilSec !== null) {
      pct = HANDOFF_PCT; // soft-pedal so the next rider comes through
    }
    if (
      memory.kickUntilSec !== null &&
      state.elapsedSec < memory.kickUntilSec &&
      memory.state !== "attacking"
    ) {
      pct = Math.min(EXIT_KICK_CAP_PCT, pct + EXIT_KICK_PP);
    }
  }

  return rider.ftp * (pct / 100);
}

/** Nearest rider ahead. Bots do not special-case the player. */
function gapAhead(state: RaceState, rider: RaceRider): number {
  let best = Number.POSITIVE_INFINITY;
  for (const other of state.riders) {
    if (other.riderId === rider.riderId) continue;
    if (other.distanceM <= rider.distanceM) continue;
    best = Math.min(best, gapBetween(other.distanceM, rider.distanceM));
  }
  return best;
}

function nextState(
  rider: RaceRider,
  memory: BotMemory,
  state: RaceState
): BotTacticalState {
  // Cracked is a latch for the whole race — no mid-race recovery, so a bot that
  // spent its matches covering three attacks has genuinely paid for them.
  if (memory.state === "cracked") return "cracked";
  if (toMatches(rider.effort.burnedJ, rider.budget) >= rider.matchCeiling) {
    return "cracked";
  }

  if (memory.state === "attacking" || memory.state === "chasing") {
    return memory.state; // Task 14 owns leaving these
  }

  const gapM = gapAhead(state, rider);
  if (memory.state === "covering") {
    return gapM <= SETTLE_GAP_M ? "sitting in" : "covering";
  }
  return gapM > COVER_GAP_M ? "covering" : "sitting in";
}

/**
 * Runs once per 1 Hz tick, after the sub-steps. This is the only place the PRNG
 * is consumed: sub-steps are sterile, so changing `RACE_SUBSTEP_SEC` must never
 * change the roll stream. The cursor is carried in state rather than a closure,
 * so a race is replayable from its seed alone.
 */
export function tacticalPhase(
  state: RaceState,
  memories: Record<string, BotMemory>
): { memories: Record<string, BotMemory>; rngCursor: number } {
  const rng = mulberry32(state.seed);
  for (let i = 0; i < state.rngCursor; i += 1) rng();
  let rngCursor = state.rngCursor;

  const next: Record<string, BotMemory> = {};

  for (const rider of state.riders) {
    if (rider.isPlayer) continue;
    const memory = memories[rider.riderId] ?? INITIAL_BOT_MEMORY;

    const tacticalState = nextState(rider, memory, state);

    // Token pull: on the front, sitting in, no live attack, matches to spare.
    const onFront = gapAhead(state, rider) === Number.POSITIVE_INFINITY;
    const canPull =
      tacticalState === "sitting in" &&
      onFront &&
      memory.pullUntilSec === null &&
      toMatches(rider.effort.burnedJ, rider.budget) < rider.matchCeiling - 1;

    let pullUntilSec = memory.pullUntilSec;
    if (canPull) {
      rngCursor += 1;
      if (rng() < 0.5) pullUntilSec = state.elapsedSec + TOKEN_PULL_SEC;
    }

    next[rider.riderId] = { ...memory, state: tacticalState, pullUntilSec };
  }

  return { memories: next, rngCursor };
}
```

The exit kick is set by the reducer, which is what knows a corner just released:
`kickUntilSec = elapsedSec + EXIT_KICK_SEC` at model release, skipped if the bot
is cracked or already in the attacking band. It reads budget and position only,
**never `cornering`** — the physics already supplies that advantage.

Remaining requirements not shown above:

- **Five states** — `sitting in`, `covering`, `attacking`, `chasing`, `cracked`. There is no `corner exit` state.
- **Two overlays, not states.** *Exit kick*: at model release after a corner, +`EXIT_KICK_PP` on the current target for `EXIT_KICK_SEC`, capped at `EXIT_KICK_CAP_PCT`; skipped if cracked or already in the attacking band; **does not enter `attacking`**, though Task 14's detector may promote a kick that opens a gap. It reads budget and position only, **never `cornering`**. *Token pull*: on the front in `sitting in` with no live attack, `TOKEN_PULL_PCT` for `TOKEN_PULL_SEC`, then a soft-pedal handoff at `HANDOFF_PCT`; still `sitting in`; cracked or low-match bots skip it.
- **`sitting in` is a gap controller** to the nearest rider ahead, ~`SIT_IN_PCT_FTP` on the front and not pulling.
- **Transitions** at `COVER_GAP_M` out and `SETTLE_GAP_M` back. Bots do not special-case the player — nearest-ahead and front-of-race only.
- **Cracked latches** when `toMatches(rider.effort.burnedJ, rider.budget)` crosses `rider.matchCeiling`, and stays latched for the whole race. A cracked bot skips every overlay and soft-pedals low enough to lose the draft within one or two laps.
- **The PRNG cursor advances only here**, once per 1 Hz tactical phase, after the sub-steps. Re-derive the generator from `mulberry32(state.seed)` advanced `state.rngCursor` times, consume what this phase needs, and return the new cursor. **Sub-steps must stay sterile** — the test above pins it.
- **No trait scales a band, and no difficulty scales a band.**

- [ ] **Step 4: Wire it into the reducer**

`RaceState` gains `botMemories: Record<string, BotMemory>`, and `makeRaceState` in `game/testing/helpers.ts` gains a `botMemories: {}` default.

In `tick`, after the sub-step loop:

```ts
  const phase = tacticalPhase({ ...state, riders, elapsedSec }, state.botMemories);

  return {
    ...state,
    riders,
    elapsedSec,
    botMemories: phase.memories,
    rngCursor: phase.rngCursor,
    status: finished ? "ended" : state.status,
    endReason: finished ? "completed" : state.endReason,
  };
```

and the watts line at the top of `tick` becomes:

```ts
  let riders = state.riders.map((rider) => ({
    ...rider,
    watts: rider.isPlayer
      ? playerWatts
      : botTargetWatts(rider, state, state.botMemories[rider.riderId]),
  }));
```

`botTargetWatts` now takes three arguments. Update **both** the Task 8 tests (which call it with two) and the Task 9 test asserting `rngCursor` stability — sub-steps still must not move the cursor, but a 1 Hz tick now may.

- [ ] **Step 5: Run, full suite, typecheck**

```bash
npx jest game/__tests__/botTactics-test.ts game/__tests__/raceReducer-test.ts
npm test && npm run typecheck
```

- [ ] **Step 6: Commit**

```bash
git add game/botTactics.ts game/types.ts game/raceReducer.ts game/testing/helpers.ts game/__tests__ utilities/types.ts
git commit -m "feat: add the bot tactical state machine"
```

---

## Task 14: Attack detection and the pack response

One live attack, a shared detector, a uniform latency and a sticky seeded chase roll.

**Files:**
- Modify: `game/botTactics.ts`, `game/raceReducer.ts`, `utilities/types.ts`
- Test: `game/__tests__/attackDetection-test.ts`

**Interfaces:**
- Consumes: `reactionLatency` from `game/racingSkills.ts`.
- Produces:
  - `ATTACK_DETECT_PCT_FTP = 140`, `ATTACK_DETECT_SEC = 3`, `ATTACK_DETECT_PROXIMITY_M = 10`, `ATTACK_END_PCT_FTP = 120`, `ATTACK_END_SEC = 2`, `ATTACK_CAUGHT_GAP_M = 3`
  - `LiveAttack { riderId: string; latchedAtSec: number; latencySec: number }` on `RaceState`
  - `detectAttack(state, memories): LiveAttack | null`
  - `chaseProbability(remainingMatches, matchCeiling, lapsDone, laps): number`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/attackDetection-test.ts
import {
  ATTACK_CAUGHT_GAP_M,
  ATTACK_DETECT_PCT_FTP,
  ATTACK_DETECT_PROXIMITY_M,
  ATTACK_DETECT_SEC,
  ATTACK_END_PCT_FTP,
  ATTACK_END_SEC,
  chaseProbability,
  detectAttack,
} from "@/game/botTactics";
import { RACE_LAPS } from "@/game/raceFormat";
import { REACTION_LATENCY_AT_ONE_SEC, reactionLatency } from "@/game/racingSkills";
import { makeBotMemory, makeRaceRider, makeRaceState } from "@/game/testing/helpers";

describe("detectAttack", () => {
  const attacker = makeRaceRider({
    riderId: "a",
    isPlayer: true,
    ftp: 250,
    watts: 250 * 1.5,
    distanceM: 100,
  });
  const behind = makeRaceRider({ riderId: "b", isPlayer: false, distanceM: 95 });

  it("needs all three conditions held for the full window", () => {
    const state = makeRaceState({ riders: [attacker, behind] });
    let memories = { a: makeBotMemory(), b: makeBotMemory() };
    expect(detectAttack({ ...state, elapsedSec: ATTACK_DETECT_SEC - 1 }, memories)).toBeNull();
  });

  it("does not latch below the power threshold", () => {
    const soft = { ...attacker, watts: attacker.ftp * (ATTACK_DETECT_PCT_FTP / 100) - 1 };
    const state = makeRaceState({ riders: [soft, behind], elapsedSec: 10 });
    expect(detectAttack(state, { a: makeBotMemory(), b: makeBotMemory() })).toBeNull();
  });

  it("does not latch from a rider already off the front", () => {
    const gone = { ...attacker, distanceM: 95 + ATTACK_DETECT_PROXIMITY_M + 1 };
    const state = makeRaceState({ riders: [gone, behind], elapsedSec: 10 });
    expect(detectAttack(state, { a: makeBotMemory(), b: makeBotMemory() })).toBeNull();
  });

  it("carries the attacker's own reaction latency, uniform across responders", () => {
    const maxed = {
      ...attacker,
      skills: { braking: 0, cornering: 0, drafting: 0, attacking: 100 },
    };
    const state = makeRaceState({ riders: [maxed, behind], elapsedSec: 10 });
    const live = detectAttack(state, { a: makeBotMemory(), b: makeBotMemory() });
    expect(live?.latencySec).toBe(REACTION_LATENCY_AT_ONE_SEC);
    expect(live?.latencySec).toBe(reactionLatency(maxed.skills));
  });

  it("uses the same detector for a bot as for the player", () => {
    const botAttacker = { ...attacker, riderId: "c", isPlayer: false };
    const state = makeRaceState({ riders: [botAttacker, behind], elapsedSec: 10 });
    expect(detectAttack(state, { c: makeBotMemory(), b: makeBotMemory() })?.riderId).toBe("c");
  });
});

describe("chaseProbability", () => {
  it("is chase-weighted with a full tank", () => {
    expect(chaseProbability(6, 6, 0, RACE_LAPS)).toBeCloseTo(0.95, 10);
  });

  it("rarely goes on an empty tank early", () => {
    expect(chaseProbability(0, 6, 0, RACE_LAPS)).toBeCloseTo(0.15, 10);
  });

  it("pulls almost everyone in on the last lap — finish gravity", () => {
    expect(chaseProbability(0, 6, RACE_LAPS, RACE_LAPS)).toBeCloseTo(1, 10);
  });

  it("has no term reading the player", () => {
    // Same inputs, same answer, regardless of who is up the road.
    expect(chaseProbability(3, 6, 3, RACE_LAPS)).toBe(chaseProbability(3, 6, 3, RACE_LAPS));
  });
});

describe("thresholds", () => {
  it("pins the constants the bands depend on", () => {
    expect(ATTACK_DETECT_PCT_FTP).toBe(140);
    expect(ATTACK_DETECT_SEC).toBe(3);
    expect(ATTACK_DETECT_PROXIMITY_M).toBe(10);
    expect(ATTACK_END_PCT_FTP).toBe(120);
    expect(ATTACK_END_SEC).toBe(2);
    expect(ATTACK_CAUGHT_GAP_M).toBe(3);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/attackDetection-test.ts`
Expected: FAIL — exports missing.

- [ ] **Step 3: Implement**

```ts
// added to game/botTactics.ts

/** All three, continuously, for the full window. */
export const ATTACK_DETECT_PCT_FTP = 140;
export const ATTACK_DETECT_SEC = 3;
/** The shelter boundary — an attack from outside the draft is already away. */
export const ATTACK_DETECT_PROXIMITY_M = 10;

export const ATTACK_END_PCT_FTP = 120; // hysteresis under the 140 latch
export const ATTACK_END_SEC = 2;
export const ATTACK_CAUGHT_GAP_M = 3;

/**
 * Willingness to chase, rolled once and stuck. Budget times finish gravity, and
 * nothing else — there is deliberately no term reading how strong the player is,
 * because that is rubber-banding wearing a different hat.
 */
export function chaseProbability(
  remainingMatches: number,
  matchCeiling: number,
  lapsDone: number,
  laps: number
): number {
  const m = Math.max(0, Math.min(1, remainingMatches / matchCeiling));
  const p = lapsDone / laps;
  const base = 0.15 + (0.95 - 0.15) * m;
  return base + (1 - base) * p * p;
}
```

`detectAttack` needs per-rider dwell counters — hold them in `BotMemory` as `overThresholdSec` and `underThresholdSec`, incremented on the tactical phase.

Also implement, per the spec:

- **End conditions**, any of: power below `ATTACK_END_PCT_FTP` for `ATTACK_END_SEC`; caught within `ATTACK_CAUGHT_GAP_M`; the attacker cracks. **No timeout** — an open gap stays a live attack.
- **Attack-crack** clears the live attack immediately and snaps to the cracked soft-pedal with no blend.
- **Hard skips** at latency elapse, no roll: already ahead of the attacker, or cracked. Everyone else rolls once, stickily.
- **Bot attack entry**: gates are no live attack, remaining matches ≥ 2, front half of the field, not in corner or exit-kick machinery, and the late-biased roll `lerp(ATTACK_ROLL_MIN, ATTACK_ROLL_MAX, p²)` passes. The detector then marks it live for the field.
- `RaceState` gains `liveAttack: LiveAttack | null`. Set `rider.attacking` from it so the dot flag lights.

- [ ] **Step 4: Add the banner**

In `components/race/RaceHud.tsx`, on the edge where `liveAttack` latches with a non-player attacker, show **"Attack! Shut it down"** for ~3 s, **no button**. Re-show only on a new latch after the previous one ended. This is the single exception to no new HUD chrome; the ongoing tell is the attacking dot and the gap seconds.

- [ ] **Step 5: Run, full suite, typecheck, commit**

```bash
npx jest game/__tests__/attackDetection-test.ts
npm test && npm run typecheck
git add game/botTactics.ts game/raceReducer.ts components/race/RaceHud.tsx game/__tests__ utilities/types.ts
git commit -m "feat: add attack detection, chase rolls and the attack banner"
```

- [ ] **Step 6: Add the glossary entry**

```markdown
- **attack** — a sustained effort off the front, detected rather than declared: threshold
  watts, held, while still in contact and the gap behind opens.
  `game/botTactics.ts#ATTACK_DETECT_PCT_FTP`
```

Commit the glossary line with the code above, or the glossary test fails.

---

## Task 15: `game/raceHarness.ts` — proving the difficulty bands

Without this, "challenged but able to win" is an opinion.

**Files:**
- Create: `game/raceHarness.ts`
- Test: `game/__tests__/raceHarness-test.ts`

**Interfaces:**
- Consumes: `initRaceState`, `makeRaceReducer`, `standings`; `deriveTrack`, `THE_BLOCK`.
- Produces:
  - `competentPlayerWatts(state): number` — the scripted policy
  - `simulateRace(difficulty, seed): { finishPosition: number; fieldSize: number }`
  - `finishHistogram(difficulty, seeds): number[]` — count by 1-based position

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/raceHarness-test.ts
import { RACE_FIELD_SIZE } from "@/game/raceFormat";
import { finishHistogram, simulateRace } from "@/game/raceHarness";

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

const winRate = (histogram: number[]): number =>
  histogram[0] / histogram.reduce((a, b) => a + b, 0);

describe("difficulty bands", () => {
  it("is deterministic per seed", () => {
    expect(simulateRace("standard", 11)).toEqual(simulateRace("standard", 11));
  });

  it("places the player somewhere in the field, always", () => {
    const { finishPosition, fieldSize } = simulateRace("hard", 3);
    expect(fieldSize).toBe(RACE_FIELD_SIZE);
    expect(finishPosition).toBeGreaterThanOrEqual(1);
    expect(finishPosition).toBeLessThanOrEqual(RACE_FIELD_SIZE);
  });

  it("wins most often on easy", () => {
    const rate = winRate(finishHistogram("easy", SEEDS));
    expect(rate).toBeGreaterThanOrEqual(0.55);
    expect(rate).toBeLessThanOrEqual(0.7);
  });

  it("wins sometimes on standard", () => {
    const rate = winRate(finishHistogram("standard", SEEDS));
    expect(rate).toBeGreaterThanOrEqual(0.25);
    expect(rate).toBeLessThanOrEqual(0.35);
  });

  it("wins rarely on hard, but not never", () => {
    const rate = winRate(finishHistogram("hard", SEEDS));
    expect(rate).toBeGreaterThanOrEqual(0.08);
    expect(rate).toBeLessThanOrEqual(0.15);
  });

  it("keeps the podium reachable on hard", () => {
    const h = finishHistogram("hard", SEEDS);
    const podium = (h[0] + h[1] + h[2]) / h.reduce((a, b) => a + b, 0);
    expect(podium).toBeGreaterThan(0.2);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/raceHarness-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the harness**

```ts
// game/raceHarness.ts
import { COVER_GAP_M, COVER_PCT_FTP, SIT_IN_PCT_FTP } from "@/game/botTactics";
import { toMatches } from "@/game/effortBudget";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";
import {
  gapAheadM,
  initRaceState,
  makeRaceReducer,
  playerRider,
  standings,
} from "@/game/raceReducer";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty, RaceState } from "@/utilities/types";

const track = deriveTrack(THE_BLOCK);
const reducer = makeRaceReducer(track);

const HARNESS_PLAYER_FTP = 250;
const HARNESS_MASS_KG = 93;
/** Ample: the race ends when the player crosses, this only stops a runaway. */
const MAX_TICKS = 3600;

/**
 * The policy the difficulty bands are judged against. It does exactly what a
 * competent player does and no more: hold the wheel, cover when the gap opens
 * past the threshold bots use, and spend toward but not through a match budget.
 *
 * It reads only what a player can see — its own gap, lap and burn. It never
 * reads a bot's FTP, skills or state. A harness that cheats proves nothing.
 */
export function competentPlayerWatts(state: RaceState): number {
  const player = playerRider(state);
  const gapM = gapAheadM(state, player.riderId);
  const matchesSpent = toMatches(player.effort.burnedJ, player.budget);
  const lapsDone = Math.max(0, player.distanceM) / state.lapDistanceM;

  // Budget: six matches across the race, saved for the closing lap.
  const budgetSpent = matchesSpent >= 6 * Math.max(0.2, lapsDone / RACE_LAPS);

  if (gapM === Number.POSITIVE_INFINITY) {
    return player.ftp * (SIT_IN_PCT_FTP / 100); // on the front, no one to follow
  }
  if (gapM > COVER_GAP_M && !budgetSpent) {
    return player.ftp * (COVER_PCT_FTP / 100);
  }
  return player.ftp * (SIT_IN_PCT_FTP / 100);
}

export function simulateRace(
  difficulty: RaceDifficulty,
  seed: number
): { finishPosition: number; fieldSize: number } {
  let state = initRaceState({
    track,
    playerFtp: HARNESS_PLAYER_FTP,
    massKg: HARNESS_MASS_KG,
    difficulty,
    seed,
    draftGainKappa: 1, // wire-only; irrelevant headless, pinned so it cannot drift
  });

  for (let tick = 0; tick < MAX_TICKS && state.status === "active"; tick += 1) {
    state = reducer(state, {
      type: "tick",
      watts: competentPlayerWatts(state),
      dtSec: 1,
    });
  }

  const placed = standings(state);
  return {
    finishPosition: placed.findIndex((r) => r.isPlayer) + 1,
    fieldSize: RACE_FIELD_SIZE,
  };
}

/** Count of finishes by 1-based position, across a set of seeds. */
export function finishHistogram(
  difficulty: RaceDifficulty,
  seeds: number[]
): number[] {
  const histogram = new Array<number>(RACE_FIELD_SIZE).fill(0);
  for (const seed of seeds) {
    histogram[simulateRace(difficulty, seed).finishPosition - 1] += 1;
  }
  return histogram;
}
```

- [ ] **Step 4: Tune until the bands hold**

This is the task's real work. The levers, in the order to reach for them:

1. `DIFFICULTY_TABLE` FTP multipliers.
2. Match ceilings.
3. Skill means and spreads.
4. `ATTACK_ROLL_MIN` / `_MAX`, if the attack count is off ~4–5 per race.

**Do not** touch the %FTP bands, the ladder shape, or anything in `racingSkills.ts`. If the bands cannot be hit without moving those, that is a finding worth a comment on the map issue, not a quiet edit.

Run the harness in isolation while tuning:

```bash
npx jest game/__tests__/raceHarness-test.ts --verbose
```

- [ ] **Step 5: Full suite, typecheck, commit**

```bash
npm test && npm run typecheck
git add game/raceHarness.ts game/__tests__/raceHarness-test.ts game/raceFormat.ts
git commit -m "feat: add a headless harness asserting the difficulty finish bands"
```

---

## Task 16: Persistence, and the κ dev control

Settling up: the commit, one clause in `RideRow`, and the runtime draft gain the first tuning rides need.

**Files:**
- Create: `game/raceCommit.ts`
- Modify: `utilities/types.ts`, `app/raceRide.tsx`, the `RideRow` component, the `__DEV__` Devices panel
- Test: `game/__tests__/raceCommit-test.ts`

**Interfaces:**
- Consumes: `RaceState`, `standings`, `BuildRideCommitOptions`.
- Produces:
  - `RaceResult`, `RaceRiderResult` in `utilities/types.ts`; `raceResult?: RaceResult` on `RideCommit` and `StoredRideOutcome`
  - `raceSignature(trackId: string): string`
  - `buildRaceCommit(state: RaceState, options: BuildRaceCommitOptions): RideCommit`

- [ ] **Step 1: Write the failing test**

```ts
// game/__tests__/raceCommit-test.ts
import { RACE_FIELD_SIZE, RACE_SIGNATURE_PREFIX } from "@/game/raceFormat";
import { buildRaceCommit, raceSignature } from "@/game/raceCommit";
import { makeRaceRider, makeRaceState } from "@/game/testing/helpers";

const options = { rideId: "r1", startedAtMs: 0, endedAtMs: 600_000 };

const finished = () =>
  makeRaceState({
    status: "ended",
    endReason: "completed",
    elapsedSec: 600,
    draftGainKappa: 1.5,
    riders: [
      makeRaceRider({ riderId: "player", isPlayer: true, finishTimeSec: 600, distanceM: 7203 }),
      ...Array.from({ length: RACE_FIELD_SIZE - 1 }, (_, i) =>
        makeRaceRider({
          riderId: `bot-${i + 1}`,
          finishTimeSec: i < 3 ? 590 + i : null,
          distanceM: i < 3 ? 7203 : 7000 - i,
        })
      ),
    ],
  });

describe("buildRaceCommit", () => {
  it("signs the ride so it is identifiable as a race", () => {
    expect(raceSignature("block-crit")).toBe(`${RACE_SIGNATURE_PREFIX}block-crit`);
    expect(buildRaceCommit(finished(), options).workoutSignature).toBe(
      raceSignature("block-crit")
    );
  });

  it("stores every rider — a replay is only valid against the code that made it", () => {
    const commit = buildRaceCommit(finished(), options);
    expect(commit.raceResult?.riders).toHaveLength(RACE_FIELD_SIZE);
  });

  it("never stores RacingSkills", () => {
    const [rider] = buildRaceCommit(finished(), options).raceResult!.riders;
    expect(rider).not.toHaveProperty("skills");
    expect(rider.ftp).toBeGreaterThan(0);
  });

  it("records the draft gain, or the sessions are not comparable", () => {
    expect(buildRaceCommit(finished(), options).raceResult?.draftGainKappa).toBe(1.5);
  });

  it("places riders still on the road with a null time", () => {
    const riders = buildRaceCommit(finished(), options).raceResult!.riders;
    expect(riders.some((r) => r.finishTimeSec === null)).toBe(true);
    expect(riders.map((r) => r.position)).toEqual(
      Array.from({ length: RACE_FIELD_SIZE }, (_, i) => i + 1)
    );
  });

  it("takes the conservative defaults courses take", () => {
    const commit = buildRaceCommit(finished(), options);
    expect(commit.freeRide).toBe(true);
    expect(commit.cracked).toBe(false);
    expect(commit.records).toEqual([]);
  });

  it("counts as a completed ride past the 300 s floor", () => {
    expect(buildRaceCommit(finished(), options).countsAsCompletedRide).toBe(true);
    const short = { ...finished(), elapsedSec: 120 };
    expect(buildRaceCommit(short, options).countsAsCompletedRide).toBe(false);
  });
});
```

- [ ] **Step 2: Run and watch it fail**

Run: `npx jest game/__tests__/raceCommit-test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Add the result types**

```ts
// utilities/types.ts

export interface RaceRiderResult {
  riderId: string;
  name: string;
  isPlayer: boolean;
  /** 1-based. */
  position: number;
  /** Null for a rider still on the road when the player finished. */
  finishTimeSec: number | null;
  ftp: number;
  cracked: boolean;
}

/**
 * All eight rows are stored rather than re-derived from the seed: determinism
 * makes a replay valid only against the code that produced it, and the first
 * tuning commit to `botTactics` would make every stored race unreadable.
 *
 * No `RacingSkills` here, deliberately — `ftp` is what makes a result readable a
 * month later, skills are never shown to the rider, and keeping them out is what
 * lets this type stay free of ride-time detail.
 */
export interface RaceResult {
  trackId: string;
  laps: number;
  fieldSize: number;
  difficulty: RaceDifficulty;
  seed: number;
  /** Wire-only draft gain in force for this ride. Without it, races are not comparable. */
  draftGainKappa: number;
  finishPosition: number;
  finishTimeSec: number | null;
  /** The player's. */
  lapTimesSec: number[];
  riders: RaceRiderResult[];
}
```

and add `raceResult?: RaceResult;` to `RideCommit` and `StoredRideOutcome`, beside `courseResult`, with a comment recording that it is optional for the same reason.

- [ ] **Step 4: Implement `buildRaceCommit`**

Mirror `game/courseCommit.ts` line for line. `freeRide: true`, `cracked: false`, `records: []`, `workoutName` the track's name, `countsAsCompletedRide` on the same 300 s floor.

`cracked: false` for `buildCourseCommit`'s reason, unchanged: the shortfall detector measures against an interval's target and a race has none. That the *bots* crack is a different mechanism and does not belong in this field.

- [ ] **Step 5: Wire commit-on-exit**

In `app/raceRide.tsx`, commit through `buildRaceCommit` on exit, following exactly what `courseRide.tsx` does. Screens do wiring; they do not compute.

- [ ] **Step 6: The `RideRow` clause**

Where `raceResult` is present, the secondary line reads `3rd of 8` rather than `Completed`. One clause. There is no race history card and no race detail screen — both are out of scope.

Add a test to the `RideRow` suite covering exactly that clause.

- [ ] **Step 7: The κ dev control**

In the `__DEV__` Devices panel (beside the simulated trainer), add a κ selector offering **1.0 / 1.5 / 2.0**, persisted like the other dev preferences and read by `app/raceRide.tsx` when it calls `useRaceSession`.

**Not user-facing.** A user-facing draft-gain slider is a difficulty setting in disguise, and this one exists solely so the first three tuning rides are comparable. Label it plainly as a dev control.

- [ ] **Step 8: Full suite, typecheck, lint**

```bash
npm test && npm run typecheck && npm run lint
```

- [ ] **Step 9: Commit**

```bash
git add game/raceCommit.ts game/__tests__/raceCommit-test.ts utilities/types.ts app/raceRide.tsx components
git commit -m "feat: persist race results and add the dev draft-gain control"
```

---

## Post-plan verification

Before calling the slice done:

- [ ] `npm test` — green, and the count has grown by roughly 120 cases.
- [ ] `npm run typecheck` — clean.
- [ ] `npm run lint` — 0 errors.
- [ ] `scripts/__tests__/glossary-test.ts` passes: every citation added in tasks 2, 4, 5, 6, 7, 8, 9 and 14 resolves.
- [ ] `game/` purity holds — grep for `Date.now`, `Math.random`, `from "@/services` and `from "react"` inside `game/`. The only randomness is `mulberry32` off a passed-in seed.
- [ ] Two runs of the same seed produce byte-identical `RaceResult`s.
- [ ] Changing `RACE_SUBSTEP_SEC` changes finish times but **not** the roll stream.
- [ ] Course and free rides are unchanged: their test suites should not have moved at all.
- [ ] `components/race/prototype/`, `app/raceProto.tsx` and the canned feed are gone.
- [ ] Ridden on hardware at κ = 1, 1.5 and 2.0, with the answers recorded on the map issue.

## Notes for the implementer

**The checkpoint is the point.** Task 12 exists to answer whether the braking spike and the draft offset feel good on a real trainer. Everything before it is in service of reaching that ride; everything after assumes the answer was yes. If it is no, stop and tune rather than pressing on to bot tactics — a tactical field riding physics that feels wrong is a worse thing to debug.

**The two things most likely to be got wrong:**

1. **Conflating the model ceiling with the write window.** They are separate on purpose and have different lengths, different leads and different failure modes. `speedCeilingMps` is always right; `brakeArmed` is allowed to be late. If a test wants them to agree, the test is wrong.
2. **Letting κ reach the physics.** It belongs to `composeRaceGradePct` and nowhere else. The moment it touches `advanceVirtualSpeed`, the gap the rider is shown stops matching the speed advantage they get, and the single-kernel invariant that makes the whole model explicable is gone.

**When a constant needs to move**, move the constant, not the formula, and say so on the map issue. Every number in this plan came from a grill or a measurement and has a reason recorded; the reason is usually more useful than the value.
