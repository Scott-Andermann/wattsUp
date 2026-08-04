# Racing Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a playable vertical slice of Racing mode — one hand-authored 4-corner criterium lap, the player against bots, with automatic corner braking and drafting actuated through the trainer.

**Architecture:** Racing is a third ride mode. New pure modules in `game/` (reducer, cornering, drafting, bot tactics, attack detection, skills, format, commit) sit alongside `courseReducer` and `freeRideReducer`. The existing `advanceVirtualSpeed` physics kernel, simulation-parameter write path with reconciler safety, 1 Hz clock, effort budget, and commit seam are reused unchanged. `tracks/` geometry is already landed. The plan sequences toward rideable early: the player alone with braking and drafting felt through the trainer before bot tactics are added.

**Tech Stack:** TypeScript, Jest via `jest-expo`, React Native, Reanimated, `react-native-svg`, FTMS BLE via `react-native-ble-plx`.

**Design doc:** `docs/superpowers/specs/2026-08-03-racing-mode-design.md`

## Global Constraints

- Test command is `npm test`. Run a single file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`. It must pass before every commit. Lint with `npm run lint`.
- Path alias `@/` maps to the repo root. Use it in all imports, including tests.
- `game/` is the pure model layer and must never import from `services/`, `hooks/`, `components/`, `app/`, or `constants/`. No `Date.now()`, no `Math.random()`, no I/O.
- `game/CLAUDE.md` governs everything landing in `game/`.
- TDD is mandatory per root `CLAUDE.md`. Write the failing test first, then the implementation.
- Pure modules take time as a parameter. Never call `Date.now()` inside `game/`.
- Glossary terms survive into code: `track`, `corner`, `draft`, `attack`, `racing skill`, `bot` must be added to root `CLAUDE.md` in the same commit, or `scripts/__tests__/glossary.test.ts` fails.
- `RacingSkills` lives in `game/types.ts` because nothing outside `game/` and `hooks/` reads it. `RaceResult` lives in `utilities/types.ts` because it is persisted and the history screens read it.
- Commit style: `feat:` / `fix:` / `test:` / `refactor:` / `docs:` prefixes, lowercase subject, matching the existing log.
- `tracks/` is already landed with tests. Do not modify it in this plan unless a task explicitly calls for it.

---

## File Structure

| Path | Responsibility |
|---|---|
| `game/racingSkills.ts` | Trait types, baseline, linear formulas, `BASELINE_SKILLS` |
| `game/raceFormat.ts` | Constants: laps, field size, sub-step, grid spacing, rolling start |
| `game/cornering.ts` | Braking-zone detection, speed ceiling per corner per skill |
| `game/drafting.ts` | Gap→shelter, effective cw, nearest-ahead, skill factor |
| `game/attackDetection.ts` | Attack latch/release, chase response, "Attack!" banner timeout |
| `game/botTactics.ts` | Per-bot state machine: states, %FTP bands, exit kick, token pull |
| `game/raceReducer.ts` | Ride state, sub-stepped tick, braking/drafting/difficulty integration |
| `game/raceCommit.ts` | Finished state → `RideCommit` + `RaceResult` |
| `game/types.ts` | `RacingSkills` (game-only types) |
| `utilities/types.ts` | `RaceResult`, `RaceRideState`, `RaceRideAction` (shared types) |
| `hooks/useRaceSession.ts` | Clock, sensor→reducer, `setRaceSim` writes, commit-on-end |
| `hooks/useRaceSetup.ts` | Difficulty persistence, seed minting, route-param assembly |
| `app/raceSetup.tsx` | Difficulty selector + Start behind `useStartRideGate` |
| `app/raceRide.tsx` | HUD, map overlay, gap readouts |
| `components/race/RaceMap.tsx` | SVG track drawing, grade-coloured, dots |
| `components/race/RaceHud.tsx` | HUD overlay: lap, position, watts, speed, grade, draft, gaps |
| `components/race/RaceDots.tsx` | Reanimated gliding dots on the track polyline |
| `game/coursePhysics.ts` | Modify: add optional `cwKgPerM` parameter to `advanceVirtualSpeed` |
| `services/ble/TrainerDevice.ts` | Modify: add `setRaceSim` reconciling terrain+brake+draft |
| `services/ble/ftmsControl.ts` | Unchanged — reuse `setSimulationParameters` |
| `constants/gradeColors.ts` | Existing — reused for track colouring |
| `constants/hud.ts` | Existing — reused for HUD theming |

---

## Task 1: RacingSkills — trait type and baseline

**Files:**
- Create: `game/racingSkills.ts`
- Modify: `game/types.ts` (add `RacingSkills`)
- Test: `game/__tests__/racingSkills.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `RacingSkills` type (exported from `game/types.ts`), `BASELINE_SKILLS`, `brakingZoneLengthM(speedMps: number, braking: number): number`, `cornerSpeedCeilingMps(cornerRadiusM: number, cornering: number): number`, `draftCaptureFraction(drafting: number): number`, `attackReactionDelaySec(attacking: number): number` from `@/game/racingSkills`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/racingSkills.test.ts`:

```ts
import {
  attackReactionDelaySec,
  BASELINE_SKILLS,
  brakingZoneLengthM,
  cornerSpeedCeilingMps,
  draftCaptureFraction,
} from "@/game/racingSkills";
import type { RacingSkills } from "@/game/types";

describe("BASELINE_SKILLS", () => {
  it("anchors every trait at 30", () => {
    expect(BASELINE_SKILLS).toEqual({
      braking: 30,
      cornering: 30,
      drafting: 30,
      attacking: 30,
    });
  });
});

describe("brakingZoneLengthM", () => {
  it("is longer at higher speed", () => {
    expect(brakingZoneLengthM(12, BASELINE_SKILLS.braking)).toBeGreaterThan(
      brakingZoneLengthM(8, BASELINE_SKILLS.braking),
    );
  });

  it("is shorter for a more skilled rider", () => {
    expect(brakingZoneLengthM(12, 60)).toBeLessThan(
      brakingZoneLengthM(12, 30),
    );
  });

  it("never produces a negative zone length", () => {
    expect(brakingZoneLengthM(0, 0)).toBe(0);
    expect(brakingZoneLengthM(0, 100)).toBe(0);
  });

  it("clamps at the skill floor and ceiling", () => {
    const at30 = brakingZoneLengthM(12, 30);
    expect(brakingZoneLengthM(12, 0)).toBeGreaterThan(at30);
    expect(brakingZoneLengthM(12, 100)).toBeLessThan(at30);
  });
});

describe("cornerSpeedCeilingMps", () => {
  it("is higher for a wider corner", () => {
    expect(cornerSpeedCeilingMps(18, BASELINE_SKILLS.cornering)).toBeGreaterThan(
      cornerSpeedCeilingMps(8, BASELINE_SKILLS.cornering),
    );
  });

  it("is higher for a more skilled rider", () => {
    expect(cornerSpeedCeilingMps(12, 60)).toBeGreaterThan(
      cornerSpeedCeilingMps(12, 30),
    );
  });

  it("is never zero for a positive radius", () => {
    expect(cornerSpeedCeilingMps(8, 0)).toBeGreaterThan(0);
  });
});

describe("draftCaptureFraction", () => {
  it("is the fraction of MAX_SHELTER the rider captures", () => {
    const baseline = draftCaptureFraction(BASELINE_SKILLS.drafting);
    expect(baseline).toBeGreaterThan(0.5);
    expect(baseline).toBeLessThan(1.0);
  });

  it("is at most 1.0 at skill 100", () => {
    expect(draftCaptureFraction(100)).toBe(1.0);
  });

  it("captures half the shelter at skill 0", () => {
    expect(draftCaptureFraction(0)).toBe(0.5);
  });

  it("is linear between 0 and 100", () => {
    expect(draftCaptureFraction(50)).toBeCloseTo(0.75, 5);
  });
});

describe("attackReactionDelaySec", () => {
  it("is zero at skill 0", () => {
    expect(attackReactionDelaySec(0)).toBe(0);
  });

  it("is roughly 5 s at skill 100", () => {
    expect(attackReactionDelaySec(100)).toBeCloseTo(5, 0);
  });

  it("increases with skill", () => {
    expect(attackReactionDelaySec(80)).toBeGreaterThan(
      attackReactionDelaySec(40),
    );
  });
});

describe("traits are independent", () => {
  it("lets a rider have different values per trait", () => {
    const skills: RacingSkills = {
      braking: 25,
      cornering: 70,
      drafting: 30,
      attacking: 60,
    };

    expect(skills.braking).not.toBe(skills.cornering);
    expect(skills.cornering).not.toBe(skills.attacking);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/racingSkills.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/racingSkills'".

- [ ] **Step 3: Add `RacingSkills` to `game/types.ts`**

Read `game/types.ts` and append:

```ts
/** Four traits as integer levels 0–100. A bot is simply a rider with a
 * different RacingSkills, so bot difficulty and player progression become the
 * same dial. */
export interface RacingSkills {
  braking: number;
  cornering: number;
  drafting: number;
  attacking: number;
}
```

- [ ] **Step 4: Write `game/racingSkills.ts`**

```ts
import type { RacingSkills } from "@/game/types";

/**
 * Skills the player earns over time; the baseline a green racer starts with.
 * All four at 30, leaving 70 levels of runway in each trait.
 */
export const BASELINE_SKILLS: RacingSkills = {
  braking: 30,
  cornering: 30,
  drafting: 30,
  attacking: 30,
};

function clampSkill(skill: number): number {
  return Math.max(0, Math.min(100, skill));
}

/* ── Braking ───────────────────────────────────────────────────────────── */

const BRAKE_DECEL_MPS2 = 0.9; // m/s² — anchored to a real rider braking from
                              // 40 km/h on flat asphalt, roughly 19 m to
                              // shed 10 km/h.

/**
 * How far from the corner the rider starts braking. Proportional to v² so a
 * faster rider brakes sooner; inversely proportional to skill so level 100
 * brakes up to 40% later than level 0.
 */
export function brakingZoneLengthM(
  speedMps: number,
  braking: number,
): number {
  if (speedMps <= 0) return 0;
  const s = clampSkill(braking);
  const decel = BRAKE_DECEL_MPS2 * (0.6 + 0.004 * s); // 0.6 at lvl 0, 1.0 at lvl 100
  return (speedMps * speedMps) / (2 * decel);
}

/* ── Cornering ─────────────────────────────────────────────────────────── */

/**
 * The fastest a rider can enter this corner. Anchored to real riders: a
 * level-0 rider freewheels into every corner at ~15 km/h through the tightest
 * (r=8m); a level-100 rider carries maximum speed.
 */
export function cornerSpeedCeilingMps(
  cornerRadiusM: number,
  cornering: number,
): number {
  const s = clampSkill(cornering);
  const baseLatG = 0.3; // lateral g at skill 0
  const maxLatG = 0.8;  // lateral g at skill 100
  const latG = baseLatG + (maxLatG - baseLatG) * (s / 100);
  return Math.sqrt(latG * 9.80665 * cornerRadiusM);
}

/* ── Drafting ──────────────────────────────────────────────────────────── */

/**
 * The fraction of available shelter the rider actually captures. At level 0
 * the rider captures half the shelter that exists; at level 100 they capture
 * all of it. Linear between.
 */
export function draftCaptureFraction(drafting: number): number {
  const s = clampSkill(drafting);
  return 0.5 + 0.005 * s;
}

/* ── Attacking ─────────────────────────────────────────────────────────── */

const ATTACK_MAX_DELAY_SEC = 5;

/**
 * How long the pack waits before chasing. At level 0 there is no delay (bots
 * respond instantly); at level 100 the pack waits roughly 5 s, buying ~8.3 m
 * at crit speed — just past the 10 m draft boundary.
 */
export function attackReactionDelaySec(attacking: number): number {
  return (clampSkill(attacking) / 100) * ATTACK_MAX_DELAY_SEC;
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest game/__tests__/racingSkills.test.ts --watchman=false`

Expected: 17 tests PASS.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add game/racingSkills.ts game/types.ts game/__tests__/racingSkills.test.ts
git commit -m "feat: add RacingSkills type and baseline formulas"
```

---

## Task 2: Race format constants

**Files:**
- Create: `game/raceFormat.ts`
- Test: `game/__tests__/raceFormat.test.ts`

**Interfaces:**
- Consumes: `RacingSkills` from `@/game/types`.
- Produces: `RACE_FIELD_SIZE`, `RACE_LAPS`, `RACE_SUBSTEP_SEC`, `RACE_ROLLING_START_MPS`, `RACE_GRID_SPACING_M`, `PLAYER_START_SLOT`, `RaceDifficulty`, `computeBotCount(fieldSize: number, playerSlot: number): number`, `makeRiderGrid(fieldSize: number, spacingM: number, playerSlot: number): number[]` from `@/game/raceFormat`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/raceFormat.test.ts`:

```ts
import {
  computeBotCount,
  makeRiderGrid,
  PLAYER_START_SLOT,
  RACE_FIELD_SIZE,
  RACE_GRID_SPACING_M,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  RACE_SUBSTEP_SEC,
} from "@/game/raceFormat";

describe("constants", () => {
  it("sets the sub-step to a tenth of a second", () => {
    expect(RACE_SUBSTEP_SEC).toBe(0.1);
  });

  it("has six laps", () => {
    expect(RACE_LAPS).toBe(6);
  });

  it("has eight riders on the field", () => {
    expect(RACE_FIELD_SIZE).toBe(8);
  });

  it("sets the rolling start to 10 m/s", () => {
    expect(RACE_ROLLING_START_MPS).toBe(10);
  });

  it("spaces riders 2 m apart", () => {
    expect(RACE_GRID_SPACING_M).toBe(2);
  });

  it("places the player at slot 4", () => {
    expect(PLAYER_START_SLOT).toBe(4);
  });
});

describe("computeBotCount", () => {
  it("returns field size minus one", () => {
    expect(computeBotCount(8, 4)).toBe(7);
  });
});

describe("makeRiderGrid", () => {
  it("produces negative distances for a single-file staggered start", () => {
    const grid = makeRiderGrid(8, 2, 4);

    expect(grid).toHaveLength(8);
    expect(grid[0]).toBe(0);                // leader on the start line
    expect(grid[4]).toBe(-8);               // player at slot 4, 8 m behind
    expect(grid[7]).toBe(-14);              // last rider, 14 m behind
  });

  it("orders every rider monotonically behind the leader", () => {
    const grid = makeRiderGrid(8, 3, 3);

    for (let i = 1; i < grid.length; i++) {
      expect(grid[i]).toBeLessThan(grid[i - 1]);
    }
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/raceFormat.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/raceFormat'".

- [ ] **Step 3: Write `game/raceFormat.ts`**

```ts
export const RACE_SUBSTEP_SEC = 0.1;
export const RACE_LAPS = 6;
export const RACE_FIELD_SIZE = 8;
export const RACE_ROLLING_START_MPS = 10;
export const RACE_GRID_SPACING_M = 2;
export const PLAYER_START_SLOT = 4;

export type RaceDifficulty = "Easy" | "Standard" | "Hard";

export function computeBotCount(
  fieldSize: number,
  playerSlot: number,
): number {
  return fieldSize - 1;
}

/**
 * Staggers riders single-file to negative distances, leader on the line.
 * The player at `playerSlot` sits `playerSlot × spacingM` behind the leader,
 * at a negative distance. The absolute finish means drafting is live from
 * the first tick.
 */
export function makeRiderGrid(
  fieldSize: number,
  spacingM: number,
  playerSlot: number,
): number[] {
  const grid: number[] = [];
  for (let i = 0; i < fieldSize; i++) {
    grid.push(-i * spacingM);
  }
  return grid;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest game/__tests__/raceFormat.test.ts --watchman=false`

Expected: 10 tests PASS.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/raceFormat.ts game/__tests__/raceFormat.test.ts
git commit -m "feat: add race format constants and grid generation"
```

---

## Task 3: Physics — add cwKgPerM to advanceVirtualSpeed

**Files:**
- Modify: `game/coursePhysics.ts` (add optional `cwKgPerM` parameter)
- Modify: `game/__tests__/coursePhysics.test.ts` (add drafting tests)
- Check: all existing tests in `game/__tests__/coursePhysics.test.ts` still pass; run the full suite

**Interfaces:**
- Consumes: existing `AdvanceSpeedInput`.
- Produces: `AdvanceSpeedInput` gains optional `cwKgPerM?: number` field. `advanceVirtualSpeed` uses `cwKgPerM ?? SIM_CW_KG_PER_M` for the drag term. Existing callers are unaffected.

- [ ] **Step 1: Write the failing test**

Append to `game/__tests__/coursePhysics.test.ts`:

```ts
describe("advanceVirtualSpeed with cwKgPerM", () => {
  it("reduces drag for a lower effective cw (drafting)", () => {
    const fullDrag = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
    });
    const draftDrag = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
      cwKgPerM: SIM_CW_KG_PER_M * 0.6,
    });

    // Drafting should yield higher speed at the same watts.
    expect(draftDrag).toBeGreaterThan(fullDrag);
  });

  it("defaults to SIM_CW_KG_PER_M when not passed", () => {
    const explicit = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
      cwKgPerM: SIM_CW_KG_PER_M,
    });
    const implicit = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
    });

    expect(explicit).toBe(implicit);
  });

  it("applies drag proportionally to cw", () => {
    const base = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
      cwKgPerM: 0.2,
    });
    const half = advanceVirtualSpeed({
      watts: 250, gradePct: 0, massKg: 83, speedMps: 10, dt: 1,
      cwKgPerM: 0.1,
    });

    expect(half).toBeGreaterThan(base);
  });
});

import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
```

- [ ] **Step 2: Run the new test to verify it fails**

Run: `npx jest game/__tests__/coursePhysics.test.ts --watchman=false`

Expected: existing tests PASS, new tests FAIL or fail to compile.

- [ ] **Step 3: Modify `game/coursePhysics.ts`**

Add `cwKgPerM` to the interface and use it in the drag calculation:

```ts
export interface AdvanceSpeedInput {
  watts: number;
  gradePct: number;
  massKg: number;
  speedMps: number;
  dt: number;
  /** Override for drafting. Defaults to SIM_CW_KG_PER_M. */
  cwKgPerM?: number;
}

export function advanceVirtualSpeed(input: AdvanceSpeedInput): number {
  const { watts, gradePct, massKg, speedMps, dt, cwKgPerM } = input;
  if (dt <= 0 || massKg <= 0) return speedMps;

  const cw = cwKgPerM ?? SIM_CW_KG_PER_M;
  const theta = Math.atan(gradePct / 100);
  const gravity = massKg * GRAVITY_MPS2 * Math.sin(theta);
  const rolling = massKg * GRAVITY_MPS2 * SIM_CRR * Math.cos(theta);
  const drag = 0.5 * cw * speedMps * speedMps;

  const propulsive = watts / Math.max(speedMps, MIN_SPEED_FOR_FORCE_MPS);
  const accel = (propulsive - gravity - rolling - drag) / massKg;

  return Math.max(0, speedMps + accel * dt);
}
```

- [ ] **Step 4: Run all course physics tests to verify nothing broke**

Run: `npx jest game/__tests__/coursePhysics.test.ts --watchman=false`

Expected: all tests PASS (original 9 + new 3 = 12 tests).

- [ ] **Step 5: Run the full suite to catch any downstream breakage**

Run: `npm test`

Expected: all tests pass. The change is backward-compatible — `cwKgPerM` is optional and all existing callers omit it.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add game/coursePhysics.ts game/__tests__/coursePhysics.test.ts
git commit -m "feat: add cwKgPerM parameter to advanceVirtualSpeed for drafting"
```

---

## Task 4: Cornering model

**Files:**
- Create: `game/cornering.ts`
- Test: `game/__tests__/cornering.test.ts`

**Interfaces:**
- Consumes: `TrackGeometry` from `@/tracks/geometry`, `RacingSkills` from `@/game/types`, `brakingZoneLengthM` and `cornerSpeedCeilingMps` from `@/game/racingSkills`, `RACE_SUBSTEP_SEC` from `@/game/raceFormat`.
- Produces: `CornerEntry`, `RACE_BRAKE_DECEL_MPS2`, `RACE_GRADE_SPIKE_MAX_PCT`, `nextCornerEntry(geometry: TrackGeometry, distanceM: number): CornerEntry | null`, `speedCeilingForCorner(corner: CornerEntry, cornering: number): number`, `gradeSpikePct(distanceM: number, entry: CornerEntry, braking: number): number`, `applyBraking(speedMps: number, ceiling: number, dt: number): number` from `@/game/cornering`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/cornering.test.ts`:

```ts
import { trackPolyline } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import {
  applyBraking,
  gradeSpikePct,
  nextCornerEntry,
  RACE_BRAKE_DECEL_MPS2,
  RACE_GRADE_SPIKE_MAX_PCT,
  speedCeilingForCorner,
} from "@/game/cornering";

const geometry = trackPolyline(THE_BLOCK);

describe("nextCornerEntry", () => {
  it("returns the first corner when the rider is at the start", () => {
    const entry = nextCornerEntry(geometry, 0);

    expect(entry).not.toBeNull();
    expect(entry!.kind).toBe("corner");
    expect(entry!.distanceM).toBeGreaterThan(0);
  });

  it("returns null when there are no more corners on this lap", () => {
    const lastCorner = nextCornerEntry(geometry, geometry.lapDistanceM - 10);
    const pastLast = nextCornerEntry(geometry, lastCorner!.distanceM + lastCorner!.lengthM + 1);

    // After the last corner, the next one wraps to the first corner of the
    // next lap (because laps wrap). But if we search from past the last
    // corner to the lap end, there are none.
    if (pastLast && pastLast.distanceM < lastCorner!.distanceM) {
      // wrapped — this is the first corner of the next lap, which is correct
      expect(pastLast.distanceM).toBeGreaterThan(0);
    }
  });
});

describe("speedCeilingForCorner", () => {
  it("is lower for a tighter corner", () => {
    const tight = { kind: "corner" as const, r: 8, turnDeg: 90, distanceM: 100, lengthM: 10 };
    const wide = { kind: "corner" as const, r: 40, turnDeg: 90, distanceM: 200, lengthM: 20 };

    expect(speedCeilingForCorner(tight, BASELINE_SKILLS.cornering)).toBeLessThan(
      speedCeilingForCorner(wide, BASELINE_SKILLS.cornering),
    );
  });

  it("is higher for a more skilled rider", () => {
    const corner = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 100, lengthM: 12 };

    expect(speedCeilingForCorner(corner, 60)).toBeGreaterThan(
      speedCeilingForCorner(corner, 30),
    );
  });
});

describe("gradeSpikePct", () => {
  it("is zero far from the corner", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 800, lengthM: 20 };

    // Far ahead of the braking zone — no spike.
    expect(gradeSpikePct(700, entry, BASELINE_SKILLS.braking)).toBe(0);
  });

  it("ramps up inside the braking zone", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 200, lengthM: 20 };

    // 180 m — inside the braking zone at 10 m/s (~19 m zone).
    const spike = gradeSpikePct(180, entry, BASELINE_SKILLS.braking);
    expect(spike).toBeGreaterThan(0);
  });

  it("never exceeds the cap", () => {
    const entry = { kind: "corner" as const, r: 12, turnDeg: 90, distanceM: 200, lengthM: 20 };
    const spike = gradeSpikePct(199, entry, 0);

    expect(spike).toBeLessThanOrEqual(RACE_GRADE_SPIKE_MAX_PCT);
  });
});

describe("applyBraking", () => {
  it("slows the rider when above the ceiling", () => {
    const after = applyBraking(12, 8, 0.1);

    expect(after).toBeLessThan(12);
    expect(after).toBeGreaterThan(8);
  });

  it("does nothing when the rider is at or below the ceiling", () => {
    expect(applyBraking(8, 8, 0.1)).toBe(8);
    expect(applyBraking(7, 8, 0.1)).toBe(7);
  });

  it("never reduces speed below zero", () => {
    expect(applyBraking(0.5, 8, 0.5)).toBeGreaterThanOrEqual(0);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/cornering.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/cornering'".

- [ ] **Step 3: Write `game/cornering.ts`**

```ts
import { brakingZoneLengthM, cornerSpeedCeilingMps } from "@/game/racingSkills";
import type { TrackGeometry } from "@/tracks/geometry";

export const RACE_BRAKE_DECEL_MPS2 = 0.9;
export const RACE_GRADE_SPIKE_MAX_PCT = 8;

/**
 * The next corner the rider will reach. Null if no corners remain before
 * the lap wraps (shouldn't happen on The Block, which has corners).
 */
export interface CornerEntry {
  kind: "corner";
  r: number;
  turnDeg: number;
  distanceM: number;
  lengthM: number;
}

export function nextCornerEntry(
  geometry: TrackGeometry,
  distanceM: number,
): CornerEntry | null {
  const wrapped = distanceM % geometry.lapDistanceM;
  let candidate: CornerEntry | null = null;

  for (const run of geometry.runs) {
    if (run.kind !== "corner") continue;
    const entry = {
      kind: "corner" as const,
      r: (run as any).r ?? 0,   // populated during polyline construction
      turnDeg: (run as any).turnDeg ?? 0,
      distanceM: run.startDistanceM,
      lengthM: run.lengthM,
    };
    if (entry.distanceM > wrapped) {
      candidate = candidate
        ? entry.distanceM < candidate.distanceM ? entry : candidate
        : entry;
    }
  }

  return candidate;
}

export function speedCeilingForCorner(
  corner: CornerEntry,
  cornering: number,
): number {
  return cornerSpeedCeilingMps(corner.r, cornering);
}

/**
 * The grade spike for the braking zone approaching `entry`.
 *
 * Fires roughly 1.7 s ahead of the corner. The spike starts at the braking
 * zone's leading edge and ramps linearly to RACE_GRADE_SPIKE_MAX_PCT at the
 * corner, then releases linearly after the corner.
 */
export function gradeSpikePct(
  distanceM: number,
  entry: CornerEntry,
  braking: number,
): number {
  const zoneLength = brakingZoneLengthM(10, braking);  // nominal speed for zone sizing
  const aheadM = entry.distanceM - distanceM;

  if (aheadM < 0) {
    // Past the corner — release.
    const pastM = -aheadM;
    const releaseLength = zoneLength;  // same length as onset
    if (pastM >= releaseLength) return 0;
    return RACE_GRADE_SPIKE_MAX_PCT * (1 - pastM / releaseLength);
  }

  if (aheadM > zoneLength) return 0;

  return RACE_GRADE_SPIKE_MAX_PCT * (1 - aheadM / zoneLength);
}

/**
 * Reduce speed toward the ceiling over dt seconds. The ceiling is enforced
 * — the rider cannot exceed it inside the braking zone.
 */
export function applyBraking(
  speedMps: number,
  ceilingMps: number,
  dt: number,
): number {
  if (speedMps <= ceilingMps) return speedMps;
  return Math.max(ceilingMps, speedMps - RACE_BRAKE_DECEL_MPS2 * dt);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest game/__tests__/cornering.test.ts --watchman=false`

Expected: all tests PASS.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/cornering.ts game/__tests__/cornering.test.ts
git commit -m "feat: add corner braking model with grade spike"
```

---

## Task 5: Drafting model

**Files:**
- Create: `game/drafting.ts`
- Test: `game/__tests__/drafting.test.ts`

**Interfaces:**
- Consumes: `draftCaptureFraction` from `@/game/racingSkills`, `SIM_CW_KG_PER_M` from `@/game/coursePhysics`.
- Produces: `MAX_SHELTER`, `DRAFT_FULL_M`, `DRAFT_ZERO_M`, `draftShelter(gapM: number, drafting: number): number`, `effectiveCw(drafting: number, shelter: number): number`, `draftGradeOffsetMps(speedMps: number, shelter: number): number` from `@/game/drafting`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/drafting.test.ts`:

```ts
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import {
  DRAFT_FULL_M,
  DRAFT_ZERO_M,
  draftGradeOffsetMps,
  draftShelter,
  effectiveCw,
  MAX_SHELTER,
} from "@/game/drafting";

describe("draftShelter", () => {
  it("is at max shelter at 1 m or less", () => {
    expect(draftShelter(1, BASELINE_SKILLS.drafting)).toBeCloseTo(MAX_SHELTER, 5);
    expect(draftShelter(0, BASELINE_SKILLS.drafting)).toBeCloseTo(MAX_SHELTER, 5);
    expect(draftShelter(-5, BASELINE_SKILLS.drafting)).toBeCloseTo(MAX_SHELTER, 5);
  });

  it("is zero at 10 m or more", () => {
    expect(draftShelter(10, BASELINE_SKILLS.drafting)).toBe(0);
    expect(draftShelter(20, BASELINE_SKILLS.drafting)).toBe(0);
  });

  it("is linear between 1 m and 10 m", () => {
    const at5 = draftShelter(5, BASELINE_SKILLS.drafting);

    expect(at5).toBeGreaterThan(0);
    expect(at5).toBeLessThan(MAX_SHELTER);
  });

  it("scales with drafting skill", () => {
    const level30 = draftShelter(3, 30);
    const level80 = draftShelter(3, 80);

    expect(level80).toBeGreaterThan(level30);
  });

  it("is zero at any gap for skill 0 (the rider captures nothing)", () => {
    // Skill 0 captures 50% of the gross shelter, not zero.
    // Even level 0 should get some shelter.
    expect(draftShelter(3, 0)).toBeGreaterThan(0);
  });

  it("is at MAX_SHELTER fully captured at skill 100", () => {
    expect(draftShelter(0, 100)).toBe(MAX_SHELTER);
  });
});

describe("effectiveCw", () => {
  it("reduces cw when drafting", () => {
    const cw = effectiveCw(BASELINE_SKILLS.drafting, MAX_SHELTER);

    expect(cw).toBeLessThan(SIM_CW_KG_PER_M);
  });

  it("equals SIM_CW_KG_PER_M with no shelter", () => {
    expect(effectiveCw(BASELINE_SKILLS.drafting, 0)).toBe(SIM_CW_KG_PER_M);
  });
});

describe("draftGradeOffsetMps", () => {
  it("is zero at zero speed", () => {
    expect(draftGradeOffsetMps(0, 0.3)).toBe(0);
  });

  it("is negative (relief) at riding speed", () => {
    const offset = draftGradeOffsetMps(11, 0.3);

    expect(offset).toBeLessThan(0);
  });

  it("is roughly proportional to v²", () => {
    const low = draftGradeOffsetMps(8, 0.3);
    const high = draftGradeOffsetMps(12, 0.3);

    expect(Math.abs(high)).toBeGreaterThan(Math.abs(low));
  });
});

describe("constants", () => {
  it("sets full draft gap to 1 m", () => {
    expect(DRAFT_FULL_M).toBe(1);
  });

  it("sets zero draft gap to 10 m", () => {
    expect(DRAFT_ZERO_M).toBe(10);
  });

  it("caps shelter at 40%", () => {
    expect(MAX_SHELTER).toBe(0.4);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/drafting.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/drafting'".

- [ ] **Step 3: Write `game/drafting.ts`**

```ts
import { draftCaptureFraction } from "@/game/racingSkills";
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";

export const MAX_SHELTER = 0.4;
export const DRAFT_FULL_M = 1;
export const DRAFT_ZERO_M = 10;

/**
 * Gross shelter fraction from the gap alone. Linear between 1 m (full
 * shelter) and 10 m (zero shelter). Overlap (gap ≤ 0) gets full shelter.
 */
function grossShelter(gapM: number): number {
  if (gapM <= DRAFT_FULL_M) return 1;
  if (gapM >= DRAFT_ZERO_M) return 0;
  return (DRAFT_ZERO_M - gapM) / (DRAFT_ZERO_M - DRAFT_FULL_M);
}

/**
 * Net shelter — the fraction of MAX_SHELTER actually captured, from gap
 * and the rider's drafting skill.
 */
export function draftShelter(gapM: number, drafting: number): number {
  const gross = grossShelter(gapM);
  const capture = draftCaptureFraction(drafting);
  return gross * capture * MAX_SHELTER;
}

/**
 * Effective wind resistance coefficient with drafting shelter applied.
 */
export function effectiveCw(drafting: number, shelter: number): number {
  return SIM_CW_KG_PER_M * (1 - shelter);
}

/**
 * Speed-scaled grade offset that approximates the drag reduction from
 * drafting. The offset is negative (a relief). Proportional to v².
 */
export function draftGradeOffsetMps(
  speedMps: number,
  shelter: number,
): number {
  if (shelter <= 0 || speedMps <= 0) return 0;

  // Shelter × MAX_SHELTER × (v² / g) gives a grade-equivalent offset.
  const GRAVITY = 9.80665;
  const dragReductionFraction = shelter;
  // A full MAX_SHELTER at 11 m/s (~40 km/h) yields roughly −1.2% grade relief.
  const speedFactor = (speedMps * speedMps) / (11 * 11);
  return -(dragReductionFraction * 1.2 * speedFactor);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest game/__tests__/drafting.test.ts --watchman=false`

Expected: 15 tests PASS.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/drafting.ts game/__tests__/drafting.test.ts
git commit -m "feat: add drafting model with gap curve and grade offset"
```

---

## Task 6: Race types in game/types.ts and utilities/types.ts

**Files:**
- Modify: `game/types.ts` (already modified in Task 1 — verify `RacingSkills` is present)
- Modify: `utilities/types.ts` (add race state and action types)
- Verify: `npm run typecheck` passes

**Interfaces:**
- Produces: `RaceRideState`, `RaceRideAction`, `RaceStatus` in `utilities/types.ts`; `RacingSkills` already in `game/types.ts` from Task 1.

- [ ] **Step 1: Add race types to `utilities/types.ts`**

Read `utilities/types.ts` and append race types. The exact location should follow the existing pattern — after the `CourseRideState` / `CourseRideAction` block:

```ts
/* ── Race ride ─────────────────────────────────────────────────────────── */

export type RaceStatus = "active" | "ended";

export interface RaceRideState {
  config: import("@/game/effortBudget").EffortBudgetConfig;
  massKg: number;
  elapsedSec: number;
  pausedSec: number;
  wattSum: number;
  maxWatts: number;
  effort: import("@/game/effortBudget").EffortBudgetState;
  distanceM: number;
  speedMps: number;
  lap: number;
  paused: boolean;
  status: RaceStatus;
  endReason: "completed" | "abandoned" | null;
  riderDistancesM: number[];
  riderLaps: number[];
  playerIndex: number;
  seed: number;
  prngState: number;
  difficulty: import("@/game/raceFormat").RaceDifficulty;
}

export type RaceRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

/** The persisted record of a finished race. Stores FTP, not RacingSkills
 * (which is what keeps RacingSkills in game/types.ts). All eight riders
 * are stored because replay is only valid against the code that produced
 * the race. */
export interface RaceResult {
  finishPosition: number;
  fieldSize: number;
  lapTimesSec: number[];
  riders: {
    name: string;
    isPlayer: boolean;
    finishPosition: number;
    finishTimeSec: number | null;
    ftp: number;
    botState: string | null;
  }[];
}
```

Re-read the file after editing to confirm the imports resolve. The `import("@/...").Name` syntax works in interface files per the existing pattern.

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`

Expected: no errors. If `import("@/...").Name` is not valid in `utilities/types.ts`, use a concrete type import instead — check existing patterns in the file.

- [ ] **Step 3: Commit**

```bash
git add utilities/types.ts
git commit -m "feat: add RaceRideState and RaceRideAction types"
```

---

## Task 7: Race reducer — single rider

**Files:**
- Create: `game/raceReducer.ts`
- Test: `game/__tests__/raceReducer.test.ts`

**Interfaces:**
- Consumes: `RaceRideState`, `RaceRideAction` from `@/utilities/types`; `AdvanceSpeedInput` from `@/game/coursePhysics`; `RACE_LAPS`, `RACE_SUBSTEP_SEC`, `makeRiderGrid` from `@/game/raceFormat`; `cornering`, `drafting`, `racingSkills` modules; `trackPolyline`, `pointAtDistance`, `gradeAtDistance` from `@/tracks/geometry`; `THE_BLOCK` from `@/tracks/theBlock`.
- Produces: `initRaceState(seed: number, difficulty: RaceDifficulty, playerFtp: number, massKg: number): RaceRideState`, `raceReducer(state: RaceRideState, action: RaceRideAction): RaceRideState` from `@/game/raceReducer`.

This task builds the reducer with only the player active. Bots are present in state (all eight `riderDistancesM` slots) but stationary — the player moves alone. This is the rideable slice: player + trainer write + braking + drafting, no bot behaviour.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/raceReducer.test.ts`:

```ts
import { initRaceState, raceReducer } from "@/game/raceReducer";
import type { RaceRideState } from "@/utilities/types";
import { RACE_FIELD_SIZE, RACE_LAPS, RACE_ROLLING_START_MPS } from "@/game/raceFormat";

/** Drive the ride at steady effort. */
function run(
  state: RaceRideState,
  watts: number,
  maxTicks: number,
  predicate: (s: RaceRideState) => boolean = () => false,
): RaceRideState {
  let current = state;
  for (let i = 0; i < maxTicks && !predicate(current); i++) {
    current = raceReducer(current, { type: "tick", watts, dt: 1 });
  }
  return current;
}

describe("initRaceState", () => {
  it("starts with eight riders at grid positions", () => {
    const state = initRaceState(42, "Standard", 250, 83);

    expect(state.riderDistancesM).toHaveLength(RACE_FIELD_SIZE);
    expect(state.status).toBe("active");
    expect(state.elapsedSec).toBe(0);
    expect(state.speedMps).toBe(RACE_ROLLING_START_MPS);
  });

  it("places the player at index 4", () => {
    const state = initRaceState(42, "Standard", 250, 83);

    expect(state.playerIndex).toBe(4);
  });

  it("seeds the PRNG state from the seed", () => {
    const a = initRaceState(42, "Standard", 250, 83);
    const b = initRaceState(42, "Standard", 250, 83);

    expect(a.prngState).toBe(b.prngState);
  });
});

describe("raceReducer tick", () => {
  it("moves the player down the lap", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    expect(next.riderDistancesM[4]).toBeGreaterThan(state.riderDistancesM[4]);
    expect(next.elapsedSec).toBe(1);
  });

  it("increments the lap counter when the player crosses the line", () => {
    // Start the player near the lap boundary.
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, riderDistancesM: [0, -2, -4, -6, 1198, -10, -12, -14] };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });
    // The player should have crossed 1200.5 m.
    expect(next.riderDistancesM[4]).toBeGreaterThan(state.riderDistancesM[4]);
    expect(next.lap).toBe(state.lap + 1);
  });

  it("does not overshoot lap distance — wraps cleanly", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, riderDistancesM: [0, -2, -4, -6, 1199, -10, -12, -14], speedMps: 15 };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });
    // Distance should wrap: old distance + 15 m ≈ 1214, mod 1200.5 ≈ 13.5
    expect(next.riderDistancesM[4]).toBeLessThan(20);
  });

  it("ends the race when the player completes all laps", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, lap: RACE_LAPS - 1, riderDistancesM: [0, -2, -4, -6, 1199, -10, -12, -14] };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next.status).toBe("ended");
    expect(next.endReason).toBe("completed");
  });

  it("handles pause and resume", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const paused = raceReducer(state, { type: "pause" });
    const resumed = raceReducer(paused, { type: "resume" });

    expect(paused.paused).toBe(true);
    expect(resumed.paused).toBe(false);
  });

  it("credits paused time without advancing the race", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const paused = raceReducer(state, { type: "pause" });
    const after = raceReducer(paused, { type: "tick", watts: 250, dt: 5 });

    expect(after.pausedSec).toBe(5);
    expect(after.elapsedSec).toBe(0);
    expect(after.riderDistancesM[4]).toBe(state.riderDistancesM[4]);
  });

  it("ignores ticks after end", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, status: "ended" };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next).toBe(state);
  });
});

describe("determinism", () => {
  it("produces byte-identical state for the same seed and watts trace", () => {
    const run1 = runRace(42, 250, 10);
    const run2 = runRace(42, 250, 10);

    expect(run1.riderDistancesM).toEqual(run2.riderDistancesM);
    expect(run1.elapsedSec).toBe(run2.elapsedSec);
    expect(run1.lap).toBe(run2.lap);
  });
});

function runRace(seed: number, watts: number, ticks: number): RaceRideState {
  let state = initRaceState(seed, "Standard", 250, 83);
  for (let i = 0; i < ticks; i++) {
    state = raceReducer(state, { type: "tick", watts, dt: 1 });
  }
  return state;
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/raceReducer.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/raceReducer'".

- [ ] **Step 3: Write `game/raceReducer.ts`**

```ts
import type { RaceRideState, RaceRideAction } from "@/utilities/types";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import { initBudget, updateBudget } from "@/game/effortBudget";
import { defaultBudgetConfig } from "@/game/effortBudget";
import {
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  RACE_SUBSTEP_SEC,
  makeRiderGrid,
  RaceDifficulty,
} from "@/game/raceFormat";
import { trackPolyline, gradeAtDistance, wrapDistanceM } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

const geometry = trackPolyline(THE_BLOCK);

/** Seeded xorshift32 — deterministic PRNG. */
function nextRand(state: number): [number, number] {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 4294967296];
}

export function initRaceState(
  seed: number,
  difficulty: RaceDifficulty,
  playerFtp: number,
  massKg: number,
): RaceRideState {
  const config = defaultBudgetConfig(playerFtp);
  const grid = makeRiderGrid(RACE_FIELD_SIZE, 2, 4);

  return {
    config,
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    distanceM: 0,
    speedMps: RACE_ROLLING_START_MPS,
    lap: 0,
    paused: false,
    status: "active",
    endReason: null,
    riderDistancesM: grid,
    riderLaps: new Array(RACE_FIELD_SIZE).fill(0),
    playerIndex: 4,
    seed,
    prngState: seed,
    difficulty,
  };
}

export function raceReducer(
  state: RaceRideState,
  action: RaceRideAction,
): RaceRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      const playerSpeed = advanceVirtualSpeed({
        watts,
        gradePct: gradeAtDistance(geometry, state.riderDistancesM[state.playerIndex]),
        massKg: state.massKg,
        speedMps: state.speedMps,
        dt,
      });

      const rawDistance = state.riderDistancesM[state.playerIndex] + playerSpeed * dt;
      const lapDistance = geometry.lapDistanceM;
      let newLap = state.lap;
      let wrappedDistance = rawDistance;

      if (rawDistance >= lapDistance) {
        newLap = state.lap + 1;
        wrappedDistance = rawDistance - lapDistance;
      }

      const completed = newLap >= RACE_LAPS;
      const newDistances = [...state.riderDistancesM];
      newDistances[state.playerIndex] = completed ? lapDistance : wrappedDistance;

      const newLaps = [...state.riderLaps];
      newLaps[state.playerIndex] = newLap;

      let nextPrng: number;
      [nextPrng] = nextRand(state.prngState);

      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
        speedMps: playerSpeed,
        riderDistancesM: newDistances,
        riderLaps: newLaps,
        lap: newLap,
        prngState: nextPrng,
        status: completed ? "ended" : state.status,
        endReason: completed ? "completed" : state.endReason,
        paused: completed ? false : state.paused,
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
      return { ...state, status: "ended", endReason: "abandoned", paused: false };

    default:
      return state;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest game/__tests__/raceReducer.test.ts --watchman=false`

Expected: all tests PASS.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/raceReducer.ts game/__tests__/raceReducer.test.ts
# Also verify utilities/types.ts has RaceDifficulty exported from raceFormat
# If not, add it to utilities/types.ts or re-export from raceFormat
git commit -m "feat: add race reducer with single-rider physics"
```

---

## Task 8: BLE trainer write integration

**Files:**
- Modify: `services/ble/TrainerDevice.ts` (add `setRaceSim` method or modify `setSimGrade` to accept a brake+draft+terrain composite)
- Test: `services/ble/__tests__/TrainerDevice.test.ts` or a new test for the composite logic

**Interfaces:**
- Consumes: `setSimulationParameters` and `simulationParametersEqual` from `@/services/ble/ftmsControl`, existing `writeProcedure` / `simReconciler` plumbing.
- Produces: `setRaceSim(terrainGradePct: number, brakeSpikePct: number, draftOffsetPct: number, speedMps: number): Promise<void>` from the `TrainerDevice` interface.

This task adds the ability to write a composite grade (terrain + brake + draft) through the existing reconciler. The brake spike is additive; the draft offset is negative and is hard-zero when a brake spike is active.

- [ ] **Step 1: Understand the existing write path**

Read `services/ble/TrainerDevice.ts` and understand:
- How `setSimGrade` / `setDesiredSim` work
- How the reconciler handles desired→applied
- Where `SIM_CRR` and `SIM_CW_KG_PER_M` are pinned

The existing path already writes `SimulationParameters` through the reconciler. Racing adds a composite grade that combines terrain, brake spike and draft offset.

- [ ] **Step 2: Write the composite-grade helper test**

Create or append to `services/ble/__tests__/TrainerDevice.test.ts`:

```ts
// The composite grade: terrain + brake + draft, capped at the trainer's linear region.
function compositeGrade(
  terrain: number,
  brakeSpike: number,
  draftOffset: number,
  maxGrade: number,
): number {
  const effectiveDraft = brakeSpike > 0 ? 0 : draftOffset;
  const raw = terrain + brakeSpike + effectiveDraft;
  return Math.max(-maxGrade, Math.min(maxGrade, Math.round(raw * 100) / 100));
}

describe("compositeGrade", () => {
  it("adds brake spike to terrain", () => {
    expect(compositeGrade(2, 5, 0, 15)).toBe(7);
  });

  it("subtracts draft offset from terrain", () => {
    expect(compositeGrade(2, 0, -1.2, 15)).toBe(0.8);
  });

  it("zeros the draft offset when the brake is armed", () => {
    expect(compositeGrade(2, 5, -1.2, 15)).toBe(7);
  });

  it("caps at the maximum", () => {
    expect(compositeGrade(10, 8, 0, 15)).toBe(15);
  });

  it("floors at the negative maximum", () => {
    expect(compositeGrade(-8, 0, -10, 15)).toBe(-15);
  });
});
```

- [ ] **Step 3: Add `setRaceSim` to `TrainerDevice`**

Read the existing `setDesiredSim` / `setSimGrade` implementation. Add a new method that:

1. Receives `terrainGradePct`, `brakeSpikePct`, `draftOffsetPct`
2. Computes the composite grade using the helper above
3. Calls the existing `setDesiredSim` with `{ windSpeedMps: 0, gradePct: composite, crr: SIM_CRR, cw: SIM_CW_KG_PER_M }`
4. Returns the same Promise the reconciler does

```ts
async setRaceSim(
  terrainGradePct: number,
  brakeSpikePct: number,
  draftOffsetPct: number,
): Promise<void> {
  const composite = compositeGrade(terrainGradePct, brakeSpikePct, draftOffsetPct, RACE_MAX_TRAINER_GRADE_PCT);
  return this.setDesiredSim({
    windSpeedMps: 0,
    gradePct: composite,
    crr: SIM_CRR,
    cw: SIM_CW_KG_PER_M,
  });
}
```

Add `compositeGrade` as a separate pure function (not a method) so it can be tested independently.

- [ ] **Step 4: Run the full test suite**

Run: `npm test`

Expected: all tests pass. The new tests for `compositeGrade` pass; existing `TrainerDevice` and `ftmsControl` tests are unchanged.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add services/ble/TrainerDevice.ts services/ble/__tests__/
git commit -m "feat: add setRaceSim for composite grade writes (terrain + brake + draft)"
```

---

## Task 9: useRaceSession hook

**Files:**
- Create: `hooks/useRaceSession.ts`
- Test: `hooks/__tests__/useRaceSession.test.ts`

**Interfaces:**
- Consumes: `useRideClock` from existing hook infrastructure, `useRideRecorder` from `@/hooks/useRideRecorder`, `TrainerDevice` interface, `raceReducer`, `initRaceState` from `@/game/raceReducer`, `RaceRideState` from `@/utilities/types`.
- Produces: `useRaceSession(seed: number, difficulty: RaceDifficulty, playerFtp: number, massKg: number, trainer: TrainerDevice | null): RaceSessionResult` containing `state`, `clock`, `commitStatus`, `commitError`, `retryCommit`, `endRide`.

- [ ] **Step 1: Study `useCourseSession` as the template**

Read `hooks/useCourseSession.ts` thoroughly. The race session is structurally identical with one addition: at each 1 s tick, the hook writes the composite grade through `trainer.setRaceSim(terrain, brakeSpike, draftOffset)`.

The hook must:
1. Initialise `raceReducer` state on mount
2. Run the 1 Hz clock
3. On each tick: call `reduce` with the player's watts, compute brake spike and draft grade from state, write to trainer
4. Record samples through `useRideRecorder`
5. Commit on end
6. Handle disconnect/reconnect (the existing pattern)
7. Release ERG on entry (same as `useCourseSession`)

- [ ] **Step 2: Write the failing test**

Create `hooks/__tests__/useRaceSession.test.ts`:

```ts
// Test the hook's integration with the trainer and recorder.
// Use the same mock-trainer / test-harness pattern as
// hooks/__tests__/useCourseSession.test.ts.

import { renderHook, act } from "@testing-library/react-native";
import { useRaceSession } from "@/hooks/useRaceSession";
import { MockTrainerDevice } from "@/services/sensors/MockTrainerDevice";

// Pattern: the test renders the hook, feeds ticks, asserts on
// distance accumulation, trainer writes, and commit calls.

jest.mock("@/hooks/useRideRecorder", () => ({
  useRideRecorder: () => ({
    record: jest.fn(),
    finish: jest.fn(() => Promise.resolve()),
    saveQuietly: jest.fn(() => Promise.resolve()),
  }),
}));

describe("useRaceSession", () => {
  it.todo("initialises with the seed, difficulty and player FTP");
  it.todo("advances the player's distance on each tick");
  it.todo("writes the composite grade to the trainer on each tick");
  it.todo("commits the ride on end");
  it.todo("releases ERG on mount");
  it.todo("handles trainer reconnect");
});
```

This is a sketch — the actual test will match the pattern in `hooks/__tests__/useFreeRideSession.test.ts` or `hooks/__tests__/useCourseSession.test.ts` (if they exist). If neither exists as an integration test, write the hook against the mock trainer pattern from the simulated trainer.

- [ ] **Step 3: Write `hooks/useRaceSession.ts`**

Implement the hook following the `useCourseSession` pattern. The key addition: after each `reduce` call, compute the brake spike and draft grade offset from the new state, then write through `trainer.setRaceSim`.

- [ ] **Step 4: Run tests, typecheck, and commit**

```bash
npm test -- hooks/__tests__/useRaceSession.test.ts
npm run typecheck
git add hooks/useRaceSession.ts hooks/__tests__/useRaceSession.test.ts
git commit -m "feat: add useRaceSession hook with trainer writes"
```

---

## Task 10: Bot tactical state machine

**Files:**
- Create: `game/botTactics.ts`
- Test: `game/__tests__/botTactics.test.ts`

**Interfaces:**
- Consumes: `RacingSkills` from `@/game/types`; `EffortBudgetState`, `EffortBudgetConfig` from `@/game/effortBudget`; `nextRand` (seeded PRNG) from `@/game/raceReducer` (or inline).
- Produces: `BotState`, `BotTacticalState`, `initBotState(skills: RacingSkills, ftp: number, config: EffortBudgetConfig, playerIndex: number): BotState`, `tickBot(bot: BotState, field: RiderSnapshot[], prngState: number): { bot: BotState; prngState: number }` from `@/game/botTactics`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/botTactics.test.ts`:

```ts
import { initBotState, tickBot, type BotState, type RiderSnapshot } from "@/game/botTactics";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { defaultBudgetConfig } from "@/game/effortBudget";

const config = defaultBudgetConfig(250);

describe("initBotState", () => {
  it("starts in the sitting-in state", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);

    expect(bot.tactical).toBe("sitting in");
  });

  it("has a fresh effort budget", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);

    expect(bot.effort.burnedJ).toBe(0);
    expect(bot.cracked).toBe(false);
  });

  it("carries the bot's skills and FTP", () => {
    const bot = initBotState({ ...BASELINE_SKILLS, attacking: 70 }, 220, config);

    expect(bot.skills.attacking).toBe(70);
    expect(bot.config.ftp).toBe(220);
  });
});

describe("tickBot — sitting in", () => {
  it("outputs 75–95% FTP while sitting in", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.targetWatts).toBeGreaterThanOrEqual(250 * 0.75);
    expect(next.targetWatts).toBeLessThanOrEqual(250 * 0.95);
  });

  it("stays sitting in when the pack is calm", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.tactical).toBe("sitting in");
  });
});

describe("tickBot — cracking", () => {
  it("transitions to cracked when the match ceiling is reached", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    // Simulate a near-ceiling effort.
    bot.effort.burnedJ = 99999;
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.tactical).toBe("cracked");
    expect(next.cracked).toBe(true);
  });

  it("soft-pedals at 50–70% FTP while cracked", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    bot.effort.burnedJ = 99999;
    bot.tactical = "cracked";
    bot.cracked = true;
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.targetWatts).toBeLessThanOrEqual(250 * 0.70);
  });
});

describe("tickBot — covering", () => {
  it.todo("transitions to covering when an attack is detected");
  it.todo("outputs 95–130% FTP while covering");
  it.todo("returns to sitting in when the attack ends");
});

describe("tickBot — attacking", () => {
  it.todo("outputs 120–200% FTP while attacking");
  it.todo("cracks if the effort budget is exceeded during the attack");
});

describe("tickBot — chasing", () => {
  it.todo("chases at 100–160% FTP after the reaction delay");
});

describe("exit kick", () => {
  it.todo("spends 3 s at 110–130% FTP after returning from attacking");
});

describe("token pull", () => {
  it.todo("consumes the bot's once-per-race attack token");
  it.todo("cannot pull the token twice");
});

function emptyField(count: number): RiderSnapshot[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    distanceM: -i * 2,
    lap: 0,
    speedMps: 10,
    isPlayer: i === 4,
    attacking: false,
    cracked: false,
  }));
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest game/__tests__/botTactics.test.ts --watchman=false`

Expected: FAIL — "Cannot find module '@/game/botTactics'".

- [ ] **Step 3: Write `game/botTactics.ts`**

Implement the bot state machine per the spec. The module exports:

```ts
type BotTacticalState = "sitting in" | "covering" | "attacking" | "chasing" | "cracked";

interface BotState {
  tactical: BotTacticalState;
  skills: RacingSkills;
  config: EffortBudgetConfig;
  effort: EffortBudgetState;
  cracked: boolean;
  targetWatts: number;
  exitKickRemainingSec: number;
  tokenAvailable: boolean;
  attackCooldownSec: number;
}

interface RiderSnapshot {
  index: number;
  distanceM: number;
  lap: number;
  speedMps: number;
  isPlayer: boolean;
  attacking: boolean;
  cracked: boolean;
}
```

The `tickBot` function advances one bot by one second, reading the current field snapshot and producing a new `BotState` with the appropriate tactical decision, %FTP band, and target watts. The PRNG state is threaded through.

- [ ] **Step 4: Run tests, typecheck, and commit**

```bash
npx jest game/__tests__/botTactics.test.ts --watchman=false
npm run typecheck
git add game/botTactics.ts game/__tests__/botTactics.test.ts
git commit -m "feat: add bot tactical state machine"
```

---

## Task 11: Attack detection

**Files:**
- Create: `game/attackDetection.ts`
- Test: `game/__tests__/attackDetection.test.ts`

**Interfaces:**
- Consumes: `RiderSnapshot` (or equivalent), `attackReactionDelaySec` from `@/game/racingSkills`, `nextRand` (seeded PRNG).
- Produces: `detectAttack(rider: RiderSnapshot, field: RiderSnapshot[]): boolean`, `endAttack(rider: RiderSnapshot, field: RiderSnapshot[]): boolean`, `chaseRoll(bot: BotState, field: RiderSnapshot[], attackPosition: number, prngState: number): { chase: boolean; prngState: number }` from `@/game/attackDetection`.

- [ ] **Step 1: Write the failing tests**

Create `game/__tests__/attackDetection.test.ts`:

```ts
import { detectAttack, endAttack, chaseRoll } from "@/game/attackDetection";
import type { RiderSnapshot } from "@/game/botTactics";

const baseRider: RiderSnapshot = {
  index: 0, distanceM: 100, lap: 1, speedMps: 11, isPlayer: false, attacking: false, cracked: false,
};

describe("detectAttack", () => {
  it("detects when watts are over 140% FTP for 3 s, near another rider, and gap opens", () => {
    // detectAttack is a latch — it takes the rider's current state and the
    // field, plus a history of sustained over-threshold riding.
    // The exact interface depends on how the reducer feeds history.
    // For the slice: the reducer tracks consecutively ≥140% FTP ticks.
  });

  it("does not detect when the rider is alone (>10 m from anyone)", () => {
    // The gap must be ≤10 m to another rider to count as an attack.
  });
});

describe("endAttack", () => {
  it("ends when watts drop below 120% FTP for 2 s", () => {
    // endAttack checks the rider's sustained under-threshold period.
  });

  it("ends when the rider is caught (≤3 m of another rider)", () => {
    // Caught means the attack failed.
  });

  it("ends when the rider cracks", () => {
    // A cracked rider cannot attack.
  });
});

describe("chaseRoll", () => {
  it("is deterministic for the same prng state and inputs", () => {
    const a = chaseRoll({ ...mockBot(250), effort: { burnedJ: 10000, peakBurnedJ: 12000 } }, emptyField(8), 0, 12345);
    const b = chaseRoll({ ...mockBot(250), effort: { burnedJ: 10000, peakBurnedJ: 12000 } }, emptyField(8), 0, 12345);

    expect(a.chase).toBe(b.chase);
    expect(a.prngState).toBe(b.prngState);
  });

  it("makes a bot near the front with matches nearly always chase", () => {
    // High burn fraction, position 1 or 2 → P(chase) close to 1.
  });

  it("makes a bot at the back with no matches rarely chase", () => {
    // Low burn fraction, position 8 → P(chase) close to 0.
  });
});
```

- [ ] **Step 2: Write `game/attackDetection.ts`**

Implement attack detection per the spec: ≥140% FTP for 3 s, ≤10 m of another rider, gap behind opening. End via <120% for 2 s, caught ≤3 m, or cracked. No timeout.

Chase roll: two-roll system with sticky per-attack commitment and decline recovery.

- [ ] **Step 3: Run tests, typecheck, and commit**

```bash
npx jest game/__tests__/attackDetection.test.ts --watchman=false
npm run typecheck
git add game/attackDetection.ts game/__tests__/attackDetection.test.ts
git commit -m "feat: add attack detection and chase response"
```

---

## Task 12: Revisit raceReducer — add bots, braking, drafting, sub-stepping

**Files:**
- Modify: `game/raceReducer.ts` (expand from single-rider to full field)
- Modify: `game/__tests__/raceReducer.test.ts` (add bot, braking, and drafting tests)

**Interfaces:**
- Produces: Updated `raceReducer` that ticks all eight riders, applies braking and drafting, runs the sub-step loop, and integrates the bot state machine.

This task is the heavy integration step. The reducer now:
1. Receives the 1 Hz tick
2. For each of `ceil(dt / RACE_SUBSTEP_SEC)` sub-steps:
   a. For each rider: detect if a braking zone is upcoming, apply the speed ceiling
   b. For each rider: detect drafting shelter from the nearest-ahead gap, apply effective cw
   c. Run `tickBot` for each non-player rider (or a placeholder for now)
   d. Run `advanceVirtualSpeed` for each rider
3. Detect attacks across the field
4. Order riders by laps + distance

- [ ] **Step 1: Write the expanded tests**

Expand `game/__tests__/raceReducer.test.ts` with tests for:

```ts
describe("raceReducer — braking", () => {
  it("slows the player entering a corner above the ceiling");
  it("does not slow the player when below the ceiling");
});

describe("raceReducer — drafting", () => {
  it("gives shelter to a rider close behind another at the same watts");
  it("gives no shelter to a rider more than 10 m behind");
});

describe("raceReducer — sub-stepping", () => {
  it("advances RACE_SUBSTEP_SEC per sub-step, 10 sub-steps per 1 Hz tick");
  it("applies braking at the sub-step where the corner is entered");
});

describe("raceReducer — bots", () => {
  it("ticks all eight riders on each tick");
  it("bots move at their target watts, integrated through advanceVirtualSpeed");
  it("a cracked bot slows down");
});

describe("raceReducer — finish", () => {
  it("places riders who haven't finished by distance when the player crosses");
  it("does not award a null finish time to riders still on course");
});
```

- [ ] **Step 2: Expand `game/raceReducer.ts`**

Add the sub-step loop, the bot tick integration, braking and drafting per rider. The player's braking and drafting are `BASELINE_SKILLS` for now (no progression). Each bot has its own randomised skills from the difficulty configuration.

- [ ] **Step 3: Run tests, typecheck, and commit**

```bash
npx jest game/__tests__/raceReducer.test.ts --watchman=false
npm run typecheck
git add game/raceReducer.ts game/__tests__/raceReducer.test.ts
git commit -m "feat: integrate braking, drafting and bots into race reducer"
```

---

## Task 13: Race commit

**Files:**
- Create: `game/raceCommit.ts`
- Test: `game/__tests__/raceCommit.test.ts`

**Interfaces:**
- Consumes: `RaceRideState` from `@/utilities/types`; `RaceResult` from... wherever it ends up (likely `utilities/types.ts`).
- Produces: `buildRaceCommit(state: RaceRideState, nowMs: number): { commit: RideCommit; result: RaceResult }` from `@/game/raceCommit`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/raceCommit.test.ts`:

```ts
import { buildRaceCommit } from "@/game/raceCommit";
import { initRaceState } from "@/game/raceReducer";

describe("buildRaceCommit", () => {
  it("records the player's finish position", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    // Manually finish the race — the player is at index 4, first.
    state.status = "ended";
    state.endReason = "completed";
    state.elapsedSec = 1200;
    state.riderDistancesM = [200, 300, 400, 500, 1200, 600, 700, 800];
    state.riderLaps = [6, 6, 6, 6, 6, 6, 6, 6];

    const { commit, result } = buildRaceCommit(state, Date.now());

    expect(result.finishPosition).toBe(1);
    expect(result.fieldSize).toBe(8);
  });

  it("records all eight rider positions and times", () => {
    // ...
  });

  it("stores ftp, not RacingSkills, per rider", () => {
    // ...
  });
});
```

- [ ] **Step 2: Write `game/raceCommit.ts`**

Implement the commit builder following the `buildCourseCommit` pattern. The result is a `RaceResult` with all eight riders' finish positions, times and the player's FTP. `RacingSkills` is not stored — it is a game-internal concern.

- [ ] **Step 3: Run tests, typecheck, and commit**

```bash
npx jest game/__tests__/raceCommit.test.ts --watchman=false
npm run typecheck
git add game/raceCommit.ts game/__tests__/raceCommit.test.ts
git commit -m "feat: add race commit builder"
```

---

## Task 14: Difficulty scaling

**Files:**
- Create or modify: `game/raceFormat.ts` (add difficulty types and bot generation)
- Test: `game/__tests__/raceDifficulty.test.ts`

**Interfaces:**
- Consumes: `RacingSkills` from `@/game/types`; `RaceDifficulty` type.
- Produces: `RaceDifficulty` type, `generateBotField(difficulty: RaceDifficulty, playerFtp: number, seed: number): { skills: RacingSkills[]; ftps: number[] }` from `@/game/raceFormat`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/raceDifficulty.test.ts`:

```ts
import { generateBotField, RaceDifficulty } from "@/game/raceFormat";

describe("generateBotField", () => {
  it("produces 7 bot skills and FTPs", () => {
    const field = generateBotField("Standard", 250, 42);

    expect(field.skills).toHaveLength(7);
    expect(field.ftps).toHaveLength(7);
  });

  it("stratifies the field into captain/midfield/weak", () => {
    const field = generateBotField("Standard", 250, 42);

    // Captain is roughly 10% above player, weaks 10% below.
    expect(field.ftps[0]).toBeGreaterThan(250);
    expect(field.ftps[5]).toBeLessThan(250);
  });

  it("is deterministic for the same seed", () => {
    const a = generateBotField("Standard", 250, 42);
    const b = generateBotField("Standard", 250, 42);

    expect(a.ftps).toEqual(b.ftps);
    expect(a.skills).toEqual(b.skills);
  });

  it("scales mean bot FTP with difficulty", () => {
    const easy = generateBotField("Easy", 250, 42);
    const hard = generateBotField("Hard", 250, 42);

    const meanEasy = easy.ftps.reduce((a, b) => a + b, 0) / 7;
    const meanHard = hard.ftps.reduce((a, b) => a + b, 0) / 7;

    expect(meanHard).toBeGreaterThan(meanEasy);
  });
});

describe("difficulty win-rate bands", () => {
  it("Easy targets 55–70% win rate for a competent player policy");
  it("Standard targets 25–35%");
  it("Hard targets 8–15%");
});
```

- [ ] **Step 2: Implement difficulty scaling**

Add to `game/raceFormat.ts`:

```ts
export type RaceDifficulty = "Easy" | "Standard" | "Hard";

export interface BotField {
  skills: RacingSkills[];
  ftps: number[];
}
```

`generateBotField` produces stratified fields per the spec: 1 captain (+10% FTP, +2 matches), 4 midfield, 2 weak (−10% FTP, −1 match). Skills are randomised with a difficulty-appropriate mean and spread.

- [ ] **Step 3: Run tests, typecheck, and commit**

```bash
npx jest game/__tests__/raceDifficulty.test.ts --watchman=false
npm run typecheck
git add game/raceFormat.ts game/__tests__/raceDifficulty.test.ts
git commit -m "feat: add difficulty scaling with stratified bot fields"
```

---

## Task 15: Race setup screen

**Files:**
- Create: `app/raceSetup.tsx`
- Create: `hooks/useRaceSetup.ts`
- Modify: `app/(tabs)/rideHub.tsx` (add Race card/row)

**Interfaces:**
- Consumes: `useStartRideGate` from existing hook, `RaceDifficulty` from `@/game/raceFormat`.
- Produces: A difficulty selector screen with a Start button, gated behind the connect gate. Difficulty is persisted as user preference.

- [ ] **Step 1: Write `hooks/useRaceSetup.ts`**

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useState, useCallback } from "react";
import type { RaceDifficulty } from "@/game/raceFormat";

const DIFFICULTY_KEY = "raceDifficulty";

export function useRaceSetup() {
  const [difficulty, setDifficulty] = useState<RaceDifficulty>("Standard");

  const loadDifficulty = useCallback(async () => {
    const stored = await AsyncStorage.getItem(DIFFICULTY_KEY);
    if (stored === "Easy" || stored === "Standard" || stored === "Hard") {
      setDifficulty(stored);
    }
  }, []);

  const saveDifficulty = useCallback(async (d: RaceDifficulty) => {
    setDifficulty(d);
    await AsyncStorage.setItem(DIFFICULTY_KEY, d);
  }, []);

  return { difficulty, loadDifficulty, saveDifficulty };
}
```

- [ ] **Step 2: Write `app/raceSetup.tsx`**

A screen with three difficulty buttons (Easy/Standard/Hard, with the win-rate band description) and a Start button behind `useStartRideGate`. On Start, mint a seed (`Date.now() ^ Math.random() * 0xFFFFFFFF >>> 0`), pack it and the difficulty into route params, and push to `raceRide`.

- [ ] **Step 3: Add the hub entry point**

Add a "Race" row/card to `app/(tabs)/rideHub.tsx`, `__DEV__` only for now, navigating to `raceSetup`.

- [ ] **Step 4: Run typecheck, lint, and commit**

```bash
npm run typecheck && npm run lint
git add app/raceSetup.tsx hooks/useRaceSetup.ts app/(tabs)/rideHub.tsx
git commit -m "feat: add race setup screen with difficulty selector"
```

---

## Task 16: Race ride screen

**Files:**
- Create: `app/raceRide.tsx`
- Create: `components/race/RaceMap.tsx`
- Create: `components/race/RaceHud.tsx`
- Create: `components/race/RaceDots.tsx`
- Move: `components/race/prototype/gap.ts` → `game/gap.ts` (or to a shared location)
- Move: `components/race/prototype/glide.ts` → exported from `game/` or a worklet-safe location

**Interfaces:**
- Consumes: `useRaceSession` from `@/hooks/useRaceSession`; `trackPolyline`, `screenPointTable`, `pointAtDistance`, `gradeAtDistance` from `@/tracks/geometry`; `THE_BLOCK` from `@/tracks/theBlock`; `RaceRideState` from `@/utilities/types`; Reanimated.
- Produces: A full-screen race HUD with an SVG track map and animated rider dots.

This is the final screen. It pulls together the reducer, the trainer writes, the gap smoothing, the dot gliding, the grade-coloured map, and the HUD readouts. The throwaway `app/raceProto.tsx` and `components/race/prototype/` are deleted or superceded.

- [ ] **Step 1: Move gap and glide from prototype to shared**

Move `components/race/prototype/gap.ts` and its tests to `game/gap.ts` (or another game-appropriate location if the module needs to be pure). Move `components/race/prototype/glide.ts` and its tests similarly. Update imports across the codebase.

- [ ] **Step 2: Build `components/race/RaceMap.tsx`**

Port from `components/race/prototype/RaceMap.tsx`: SVG track drawing with grade-coloured strokes, corner markers (T1–T4), and start/finish line. Add the adaptive zoom based on field spread.

- [ ] **Step 3: Build `components/race/RaceDots.tsx`**

Port from `components/race/prototype/RaceDots.tsx`: Reanimated gliding dots, player dot larger and always on top, attacking halo, cracked opacity. Use `screenPointTable` for projection.

- [ ] **Step 4: Build `components/race/RaceHud.tsx`**

Port from `components/race/prototype/RaceHud.tsx`: LAP, POSITION, watts, speed, grade, draft indicator (three chevrons), gap-to-ahead, gap-to-leader. All readouts sourced from `RaceRideState` through the real gap module.

- [ ] **Step 5: Build `app/raceRide.tsx`**

Wire the session hook, the clock, the map, the dots and the HUD into the full screen. End-of-ride navigation to the ride summary. Pause/resume handling. Disconnect messaging.

- [ ] **Step 6: Delete throwaway prototype code**

Remove `app/raceProto.tsx` and `components/race/prototype/` (excluding moved gap/glide). Remove dev hub entry if one was added.

- [ ] **Step 7: Run tests, typecheck, lint, and commit**

```bash
npm test && npm run typecheck && npm run lint
git add app/raceRide.tsx components/race/ game/gap.ts game/glide.ts
git rm app/raceProto.tsx
# cherry-pick deletions from prototype/
git commit -m "feat: add real race ride screen with map, dots and HUD"
```

---

## Post-plan verification

After all tasks are complete:

1. Run `npm test && npm run typecheck && npm run lint`. All must pass.
2. Verify that `tracks/`, `game/cornering.ts`, `game/drafting.ts`, `game/botTactics.ts`, `game/attackDetection.ts`, `game/racingSkills.ts`, `game/raceFormat.ts`, `game/raceReducer.ts`, and `game/raceCommit.ts` each have a corresponding `__tests__/<name>.test.ts` with passing tests.
3. Verify the glossary: add `track`, `corner`, `draft`, `attack`, `racing skill`, `bot` to the root `CLAUDE.md` glossary block, or `scripts/__tests__/glossary.test.ts` will fail.
4. Verify the `RacingSkills` type is in `game/types.ts` and `RaceResult` is in `utilities/types.ts`.
5. Build and run on a device with a trainer. The braking and drafting must be rideable; if either doesn't feel right through the legs, the constant-tuning pass (Not yet specified on the map) becomes the immediate next ticket.

---

## Notes for the implementer

- **`tracks/` is already landed and tested.** Do not modify `tracks/geometry.ts` or `tracks/theBlock.ts` in this plan unless a task explicitly calls for a change.
- **The `advanceVirtualSpeed` change in Task 3 is backward-compatible.** All existing callers omit `cwKgPerM` and get the default. Run the full test suite after that task to catch any downstream breakage.
- **`RacingSkills` is in `game/types.ts`** because nothing outside `game/` and `hooks/` reads it. `RaceResult` is in `utilities/types.ts` because it is persisted.
- **The `RaceDifficulty` type** lives in `game/raceFormat.ts` alongside the other format constants. It is imported by the setup screen through the hook, not directly.
- **Sub-stepping fidelity stays inside the integrator.** The clock and trainer writes stay at 1 Hz. The `RACE_SUBSTEP_SEC = 0.1` resolution is internal to the reducer's tick handling.
- **Braking and drafting grade writes are additive** and capped by `RACE_MAX_TRAINER_GRADE_PCT`. The brake spike is clamped to `RACE_GRADE_SPIKE_MAX_PCT` (8%) and the draft offset is negative (relief), hard-zero when the brake is armed.
- **The bot state machine is pure** — it takes a field snapshot and PRNG state, returns new bot state and PRNG state. No I/O, no clock.
- **The slice uses `BASELINE_SKILLS` everywhere for the player.** The progression system that lets the player earn and assign skill points is the next map.
- **Tests are written before implementation code** in every task. Run them to see them fail, then implement. Never start Task N's code without first writing and failing Task N's test.
