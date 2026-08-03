# Control-Point Write Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serialise every FTMS control-point write behind a success indication (or fail/timeout), and converge simulation mode to a desired `SimulationParameters` snapshot so a brake release cannot be silently discarded.

**Architecture:** Three pure modules in `services/ble/` — indication parse, procedure gate, sim reconciler — unit-tested without hardware. `TrainerDevice` owns ATT writes, the 0x2AD9 indication subscription, an 800 ms timeout, and drives both machines. Course drops its 1000 ms write floor and grade-only skip; the mock trainer applies sim instantly so session tests stay indication-free.

**Tech Stack:** TypeScript, Jest, `react-native-ble-plx` (indication monitor + `writeCharacteristicWithResponse`), Expo / React Native.

**Spec:** `docs/superpowers/specs/2026-08-02-control-point-write-safety-design.md` — read it first. Research anchors: `docs/research/ftms-simulation-mode.md`, `docs/research/ftms-trainer-response.md`. Issue [#19](https://github.com/Scott-Andermann/wattsUp/issues/19).

## Global Constraints

- **Pure modules only in unit tests for write-safety invariants.** Do not claim end-to-end write safety from a green Jest run — BLE indication latency and Tacx firmware remain hardware checks (`services/ble/CLAUDE.md`).
- **No wall-clock min interval** between procedures. Rate is bounded by procedure round-trip only.
- **Applied = success indication** on `0x2AD9` (result code `0x01`), or fail/timeout leaving the command not applied. ATT write response alone is not applied.
- **Timeout is 800 ms** (`CONTROL_POINT_INDICATION_TIMEOUT_MS = 800`), matching Incyclist’s client bound.
- **All opcodes share one indication gate.** Only simulation uses desired/applied reconciliation. ERG keeps fire-latest-via-await but waits for the gate.
- **Dedup is full `SimulationParameters` equality**, not grade alone.
- **No Wahoo proprietary sim opcodes** (`0x45` / `0x46`). No per-trainer write profiles. No MockTrainerDevice failure injection. No corner-physics / `#8` constant changes. No ERG desired-state reconciler.
- **Physics stays out of `ble/`.** Reconciler compares opaque `SimulationParameters`; `SIM_CRR` / `SIM_CW_KG_PER_M` stay imported from `game/coursePhysics.ts`.
- **Test layout:** `services/ble/__tests__/<module>.test.ts` (dot, matching existing `ftmsControl.test.ts`). Commands: `npx jest <file>`, then `npm test` and `npm run typecheck` before claiming a task done.
- **TDD:** failing test → minimal implementation → green → commit. One logical commit per task.

## File structure

| File | Responsibility |
|---|---|
| `services/ble/parseControlPointIndication.ts` | Pure decode of §4.16.4 response bytes → success / failure / malformed |
| `services/ble/controlPointProcedure.ts` | Pure gate: `idle` \| `awaitingIndication`; reject overlapping `startWrite` |
| `services/ble/simReconciler.ts` | Desired / applied / in-flight; coalesce; disconnect clears applied |
| `services/ble/ftmsControl.ts` | Existing builders + `simulationParametersEqual` |
| `services/ble/TrainerDevice.ts` | Indication monitor, 800 ms timer, ATT write only when gate accepts, drive both machines, Promise apply/Superseded |
| `services/types.ts` | `Trainer.setDesiredSim`; `SimErrorListener` |
| `services/sensors/MockTrainerDevice.ts` | Instant-apply `setSimGrade` / `setDesiredSim` (no indication simulation) |
| `hooks/useTrainer.ts` | Wire `setDesiredSim`; soft `simError` from trainer listener |
| `hooks/useCourseSession.ts` | Remove `SIM_WRITE_MIN_INTERVAL_MS` and grade-only / interval skip |
| `services/ble/CLAUDE.md` | Document indication-gated control point |

---

### Task 1: `parseControlPointIndication`

Decode FTMS §4.16.2.22 / §4.16.4 indication payload: `[0x80, requestOpCode, resultCode, …]`. Success is result code `0x01`. Malformed or wrong response opcode → `null`.

**Files:**
- Create: `services/ble/parseControlPointIndication.ts`
- Test: `services/ble/__tests__/parseControlPointIndication.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `FTMS_RESPONSE_OPCODE = 0x80`
  - `FTMS_RESULT = { success: 0x01, opCodeNotSupported: 0x02, invalidParameter: 0x03, operationFailed: 0x04, controlNotPermitted: 0x05 }`
  - `ControlPointIndication = { requestOpCode: number; resultCode: number; success: boolean }`
  - `parseControlPointIndication(data: Uint8Array | number[] | string): ControlPointIndication | null`

- [ ] **Step 1: Write the failing tests**

```ts
import {
  FTMS_RESULT,
  parseControlPointIndication,
} from '../parseControlPointIndication';

describe('parseControlPointIndication', () => {
  it('parses a success indication for requestControl', () => {
    expect(parseControlPointIndication([0x80, 0x00, 0x01])).toEqual({
      requestOpCode: 0x00,
      resultCode: FTMS_RESULT.success,
      success: true,
    });
  });

  it('parses a success indication for setSimulationParameters', () => {
    expect(parseControlPointIndication([0x80, 0x11, 0x01])).toEqual({
      requestOpCode: 0x11,
      resultCode: FTMS_RESULT.success,
      success: true,
    });
  });

  it('parses failure result codes as success: false', () => {
    expect(parseControlPointIndication([0x80, 0x11, 0x04])).toEqual({
      requestOpCode: 0x11,
      resultCode: FTMS_RESULT.operationFailed,
      success: false,
    });
    expect(parseControlPointIndication([0x80, 0x05, 0x05])?.success).toBe(
      false,
    );
  });

  it('returns null for malformed payloads', () => {
    expect(parseControlPointIndication([])).toBeNull();
    expect(parseControlPointIndication([0x80])).toBeNull();
    expect(parseControlPointIndication([0x80, 0x11])).toBeNull();
    expect(parseControlPointIndication([0x00, 0x00, 0x01])).toBeNull();
  });

  it('accepts base64 the way ble-plx delivers indications', () => {
    const b64 = Buffer.from([0x80, 0x11, 0x01]).toString('base64');
    expect(parseControlPointIndication(b64)?.success).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/ble/__tests__/parseControlPointIndication.test.ts -v`

Expected: FAIL — module not found / `parseControlPointIndication` not defined.

- [ ] **Step 3: Write minimal implementation**

```ts
/**
 * FTMS Fitness Machine Control Point indication parser (§4.16.2.22 / §4.16.4).
 * Format: [Response Code 0x80, Request Op Code, Result Code, …optional params]
 */

export const FTMS_RESPONSE_OPCODE = 0x80;

export const FTMS_RESULT = {
  success: 0x01,
  opCodeNotSupported: 0x02,
  invalidParameter: 0x03,
  operationFailed: 0x04,
  controlNotPermitted: 0x05,
} as const;

export interface ControlPointIndication {
  requestOpCode: number;
  resultCode: number;
  success: boolean;
}

export function parseControlPointIndication(
  data: Uint8Array | number[] | string,
): ControlPointIndication | null {
  const bytes =
    typeof data === 'string' ? base64ToBytes(data) : Uint8Array.from(data);
  if (bytes.length < 3) return null;
  if (bytes[0] !== FTMS_RESPONSE_OPCODE) return null;
  const requestOpCode = bytes[1]!;
  const resultCode = bytes[2]!;
  return {
    requestOpCode,
    resultCode,
    success: resultCode === FTMS_RESULT.success,
  };
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
```

Reuse the same base64 decode style as `ftmsParse.ts` if a shared helper already exists there — prefer importing a local private copy over a cross-file refactor unless one is already exported.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest services/ble/__tests__/parseControlPointIndication.test.ts -v`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/ble/parseControlPointIndication.ts \
  services/ble/__tests__/parseControlPointIndication.test.ts
git commit -m "$(cat <<'EOF'
feat(ble): parse FTMS control-point indications

EOF
)"
```

---

### Task 2: `controlPointProcedure` gate

Event-driven state machine. Invariant: `startWrite` only from `idle`; a second start while in-flight is rejected (caller must not ATT-write).

**Files:**
- Create: `services/ble/controlPointProcedure.ts`
- Test: `services/ble/__tests__/controlPointProcedure.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `ProcedurePhase = 'idle' | 'awaitingIndication'`
  - `ProcedureState = { phase: ProcedurePhase }`
  - `ProcedureEvent = { type: 'startWrite' } | { type: 'indication'; success: boolean } | { type: 'timeout' } | { type: 'disconnect' }`
  - `initProcedure(): ProcedureState`
  - `reduceProcedure(state, event): { state: ProcedureState; accepted: boolean }`
    - `accepted` is `true` only when `startWrite` transitions idle → awaiting; for other events it is `true` when the event was applicable (indication/timeout/disconnect while awaiting, or disconnect while idle). For a rejected overlapping `startWrite`, `accepted: false` and state unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
import {
  initProcedure,
  reduceProcedure,
} from '../controlPointProcedure';

describe('controlPointProcedure', () => {
  it('starts idle', () => {
    expect(initProcedure()).toEqual({ phase: 'idle' });
  });

  it('accepts startWrite from idle and awaits indication', () => {
    const r = reduceProcedure(initProcedure(), { type: 'startWrite' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('rejects overlapping startWrite while awaiting', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'startWrite' });
    expect(r.accepted).toBe(false);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('returns to idle on success indication', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, {
      type: 'indication',
      success: true,
    });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('idle');
  });

  it('returns to idle on failure indication', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, {
      type: 'indication',
      success: false,
    });
    expect(r.state.phase).toBe('idle');
  });

  it('returns to idle on timeout', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'timeout' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('idle');
  });

  it('allows the next startWrite after settle', () => {
    let s = initProcedure();
    s = reduceProcedure(s, { type: 'startWrite' }).state;
    s = reduceProcedure(s, { type: 'indication', success: true }).state;
    const r = reduceProcedure(s, { type: 'startWrite' });
    expect(r.accepted).toBe(true);
    expect(r.state.phase).toBe('awaitingIndication');
  });

  it('disconnect clears in-flight back to idle', () => {
    const inFlight = reduceProcedure(initProcedure(), {
      type: 'startWrite',
    }).state;
    const r = reduceProcedure(inFlight, { type: 'disconnect' });
    expect(r.state.phase).toBe('idle');
  });

  it('ignores indication and timeout while idle', () => {
    expect(
      reduceProcedure(initProcedure(), { type: 'indication', success: true })
        .accepted,
    ).toBe(false);
    expect(
      reduceProcedure(initProcedure(), { type: 'timeout' }).accepted,
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/ble/__tests__/controlPointProcedure.test.ts -v`

Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

```ts
export type ProcedurePhase = 'idle' | 'awaitingIndication';

export interface ProcedureState {
  phase: ProcedurePhase;
}

export type ProcedureEvent =
  | { type: 'startWrite' }
  | { type: 'indication'; success: boolean }
  | { type: 'timeout' }
  | { type: 'disconnect' };

export function initProcedure(): ProcedureState {
  return { phase: 'idle' };
}

export function reduceProcedure(
  state: ProcedureState,
  event: ProcedureEvent,
): { state: ProcedureState; accepted: boolean } {
  switch (event.type) {
    case 'startWrite':
      if (state.phase !== 'idle') {
        return { state, accepted: false };
      }
      return { state: { phase: 'awaitingIndication' }, accepted: true };
    case 'indication':
    case 'timeout':
      if (state.phase !== 'awaitingIndication') {
        return { state, accepted: false };
      }
      return { state: { phase: 'idle' }, accepted: true };
    case 'disconnect':
      return { state: { phase: 'idle' }, accepted: true };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest services/ble/__tests__/controlPointProcedure.test.ts -v`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/ble/controlPointProcedure.ts \
  services/ble/__tests__/controlPointProcedure.test.ts
git commit -m "$(cat <<'EOF'
feat(ble): add control-point procedure gate

EOF
)"
```

---

### Task 3: `simReconciler` + `simulationParametersEqual`

Desired / applied / in-flight. Coalesce raise→release. Fail/timeout leaves applied unchanged and still needs write. Disconnect clears applied (and in-flight); desired survives for reconnect.

**Files:**
- Create: `services/ble/simReconciler.ts`
- Modify: `services/ble/ftmsControl.ts` (add equality helper next to `SimulationParameters`)
- Test: `services/ble/__tests__/simReconciler.test.ts`
- Test: `services/ble/__tests__/ftmsControl.test.ts` (one equality case)

**Interfaces:**
- Consumes: `SimulationParameters` from `./ftmsControl`.
- Produces:
  - `simulationParametersEqual(a: SimulationParameters, b: SimulationParameters): boolean` — strict equality on all four fields.
  - `SimReconcilerState = { desired: SimulationParameters | null; applied: SimulationParameters | null; inFlight: SimulationParameters | null }`
  - `initSimReconciler(): SimReconcilerState`
  - `setDesired(state, params: SimulationParameters | null): { state: SimReconcilerState; needsWrite: boolean }`
  - `beginWrite(state, params: SimulationParameters): SimReconcilerState` — sets `inFlight` to `params` (caller only calls when about to ATT-write that payload).
  - `onWriteSuccess(state): { state: SimReconcilerState; needsWrite: boolean }` — `applied = inFlight`, clear inFlight; `needsWrite` if desired ≠ applied.
  - `onWriteFailure(state): { state: SimReconcilerState; needsWrite: boolean }` — clear inFlight; applied unchanged; `needsWrite` if desired ≠ applied.
  - `onDisconnect(state): SimReconcilerState` — `applied = null`, `inFlight = null`, desired unchanged.

- [ ] **Step 1: Write the failing tests**

In `ftmsControl.test.ts`, add:

```ts
import { simulationParametersEqual, setSimulationParameters } from '../ftmsControl';

it('compares SimulationParameters by full field equality', () => {
  const a = { windSpeedMps: 0, gradePct: 6, crr: 0.004, cw: 0.4 };
  expect(simulationParametersEqual(a, { ...a })).toBe(true);
  expect(simulationParametersEqual(a, { ...a, gradePct: 7 })).toBe(false);
  expect(simulationParametersEqual(a, { ...a, crr: 0.005 })).toBe(false);
});
```

In `simReconciler.test.ts`:

```ts
import { initSimReconciler, setDesired, beginWrite, onWriteSuccess, onWriteFailure, onDisconnect } from '../simReconciler';

const flat = { windSpeedMps: 0, gradePct: 0, crr: 0.004, cw: 0.4 };
const spike = { windSpeedMps: 0, gradePct: 14, crr: 0.004, cw: 0.4 };
const release = { windSpeedMps: 0, gradePct: 1, crr: 0.004, cw: 0.4 };

describe('simReconciler', () => {
  it('needs a write when desired differs from applied', () => {
    const r = setDesired(initSimReconciler(), spike);
    expect(r.needsWrite).toBe(true);
    expect(r.state.desired).toEqual(spike);
  });

  it('dedupes when desired equals applied', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = onWriteSuccess(s).state;
    const r = setDesired(s, spike);
    expect(r.needsWrite).toBe(false);
  });

  it('coalesces raise then release before apply into one release write', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    // Desired flips to release while spike is in flight.
    s = setDesired(s, release).state;
    // Spike indication succeeds — applied becomes spike, but release still needed.
    const after = onWriteSuccess(s);
    expect(after.state.applied).toEqual(spike);
    expect(after.needsWrite).toBe(true);
    expect(after.state.desired).toEqual(release);
  });

  it('skips the raise entirely when it never applied (fail then release desired)', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = setDesired(s, release).state;
    const after = onWriteFailure(s);
    expect(after.state.applied).toBeNull();
    expect(after.needsWrite).toBe(true);
    expect(after.state.desired).toEqual(release);
  });

  it('reasserts after fail when desired is unchanged', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    const after = onWriteFailure(s);
    expect(after.needsWrite).toBe(true);
    expect(after.state.applied).toBeNull();
  });

  it('reasserts after timeout path (same as failure)', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    expect(onWriteFailure(s).needsWrite).toBe(true);
  });

  it('disconnect clears applied and in-flight but keeps desired', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    s = beginWrite(s, spike);
    s = onWriteSuccess(s).state;
    s = onDisconnect(s);
    expect(s.applied).toBeNull();
    expect(s.inFlight).toBeNull();
    expect(s.desired).toEqual(spike);
    expect(setDesired(s, spike).needsWrite).toBe(true);
  });

  it('clearing desired does not need a sim write', () => {
    let s = initSimReconciler();
    s = setDesired(s, spike).state;
    const r = setDesired(s, null);
    expect(r.state.desired).toBeNull();
    expect(r.needsWrite).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest services/ble/__tests__/simReconciler.test.ts services/ble/__tests__/ftmsControl.test.ts -v`

Expected: FAIL — `simulationParametersEqual` / reconciler exports missing.

- [ ] **Step 3: Write minimal implementation**

Add to `ftmsControl.ts`:

```ts
export function simulationParametersEqual(
  a: SimulationParameters,
  b: SimulationParameters,
): boolean {
  return (
    a.windSpeedMps === b.windSpeedMps &&
    a.gradePct === b.gradePct &&
    a.crr === b.crr &&
    a.cw === b.cw
  );
}
```

`simReconciler.ts`:

```ts
import type { SimulationParameters } from './ftmsControl';
import { simulationParametersEqual } from './ftmsControl';

export interface SimReconcilerState {
  desired: SimulationParameters | null;
  applied: SimulationParameters | null;
  inFlight: SimulationParameters | null;
}

export function initSimReconciler(): SimReconcilerState {
  return { desired: null, applied: null, inFlight: null };
}

function needsWrite(state: SimReconcilerState): boolean {
  if (state.desired == null) return false;
  if (state.inFlight != null) return false;
  if (state.applied == null) return true;
  return !simulationParametersEqual(state.desired, state.applied);
}

export function setDesired(
  state: SimReconcilerState,
  params: SimulationParameters | null,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next = { ...state, desired: params };
  return { state: next, needsWrite: needsWrite(next) };
}

export function beginWrite(
  state: SimReconcilerState,
  params: SimulationParameters,
): SimReconcilerState {
  return { ...state, inFlight: params };
}

export function onWriteSuccess(
  state: SimReconcilerState,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next: SimReconcilerState = {
    ...state,
    applied: state.inFlight,
    inFlight: null,
  };
  return { state: next, needsWrite: needsWrite(next) };
}

export function onWriteFailure(
  state: SimReconcilerState,
): { state: SimReconcilerState; needsWrite: boolean } {
  const next: SimReconcilerState = { ...state, inFlight: null };
  return { state: next, needsWrite: needsWrite(next) };
}

export function onDisconnect(state: SimReconcilerState): SimReconcilerState {
  return { ...state, applied: null, inFlight: null };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest services/ble/__tests__/simReconciler.test.ts services/ble/__tests__/ftmsControl.test.ts -v`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/ble/simReconciler.ts services/ble/ftmsControl.ts \
  services/ble/__tests__/simReconciler.test.ts \
  services/ble/__tests__/ftmsControl.test.ts
git commit -m "$(cat <<'EOF'
feat(ble): add sim desired/applied reconciler

EOF
)"
```

---

### Task 4: `Trainer` seam + mock instant apply

Add `setDesiredSim` and a soft sim-error listener to the shared `Trainer` contract. Mock applies synchronously so session tests need no indications.

**Files:**
- Modify: `services/types.ts`
- Modify: `services/sensors/MockTrainerDevice.ts`
- Modify: `services/sensors/__tests__/MockTrainerDevice.test.ts`
- Modify: any test doubles that implement `Trainer` (search for `setSimGrade:` / `releaseSim:` — e.g. `components/devices/__tests__/RideTrainerChrome.test.tsx`, `app/__tests__/courseRide.test.tsx`) — add `setDesiredSim: jest.fn()` and `onSimError: () => () => {}` stubs so TypeScript stays green.

**Interfaces:**
- Consumes: `SimulationParameters` from `@/services/ble/ftmsControl` (types-only import is fine in `services/types.ts`; if that pulls ble into a bad cycle, re-export a duplicate interface — prefer importing from `ftmsControl` first; it already has no upward deps).
- Produces on `Trainer`:
  - `setDesiredSim(params: SimulationParameters): Promise<void>`
  - `onSimError(listener: (message: string | null) => void): () => void`
  - Existing `setSimGrade` / `releaseSim` remain.

Semantics for the mock (and documented for the real device in Task 5):
- `setSimGrade(g)` ≡ `setDesiredSim({ windSpeedMps: 0, gradePct: g, crr: SIM_CRR, cw: SIM_CW_KG_PER_M })`.
- Mock: Promise resolves immediately; `currentSimGradePct` updates; `onSimError` never fires.
- `releaseSim`: clear grade; resolve immediately.

- [ ] **Step 1: Write the failing mock test**

```ts
it('setDesiredSim applies instantly and updates currentSimGradePct', async () => {
  await device.setDesiredSim({
    windSpeedMps: 0,
    gradePct: 5,
    crr: 0.004,
    cw: 0.4,
  });
  expect(device.currentSimGradePct).toBe(5);
});

it('setSimGrade still works as a grade-only wrapper', async () => {
  await device.setSimGrade(3);
  expect(device.currentSimGradePct).toBe(3);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/sensors/__tests__/MockTrainerDevice.test.ts -v`

Expected: FAIL — `setDesiredSim` missing.

- [ ] **Step 3: Update `Trainer` and mock**

In `services/types.ts`:

```ts
import type { SimulationParameters } from '@/services/ble/ftmsControl';

export type SimErrorListener = (message: string | null) => void;

// on Trainer:
setDesiredSim(params: SimulationParameters): Promise<void>;
onSimError(listener: SimErrorListener): () => void;
```

In `MockTrainerDevice`:

```ts
async setDesiredSim(params: SimulationParameters): Promise<void> {
  this.ergEnabled = false;
  this.simGradePct = params.gradePct;
}

async setSimGrade(gradePct: number): Promise<void> {
  await this.setDesiredSim({
    windSpeedMps: 0,
    gradePct,
    crr: SIM_CRR,
    cw: SIM_CW_KG_PER_M,
  });
}

onSimError(_listener: SimErrorListener): () => void {
  return () => {};
}
```

Import `SIM_CRR` / `SIM_CW_KG_PER_M` from `@/game/coursePhysics` if not already imported. Stub `setDesiredSim` / `onSimError` in every Jest trainer fake that must satisfy `Trainer`.

- [ ] **Step 4: Run tests / typecheck**

Run: `npx jest services/sensors/__tests__/MockTrainerDevice.test.ts -v && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/types.ts services/sensors/MockTrainerDevice.ts \
  services/sensors/__tests__/MockTrainerDevice.test.ts \
  components/devices/__tests__/RideTrainerChrome.test.tsx \
  app/__tests__/courseRide.test.tsx
# include any other stub files typecheck required
git commit -m "$(cat <<'EOF'
feat(sensors): add setDesiredSim to Trainer seam

EOF
)"
```

---

### Task 5: Wire `TrainerDevice` — gate, reconciler, indications, timeout

This is the I/O shell. It cannot be proven in CI; keep changes minimal and drive behaviour through the pure modules.

**Files:**
- Modify: `services/ble/TrainerDevice.ts`
- Modify: `services/ble/CLAUDE.md` (control-point section — indication gate + reconciler; note hardware-unverified)

**Interfaces:**
- Consumes: Task 1–3 modules; existing `ftmsControl` builders; `FITNESS_MACHINE_CONTROL_POINT_UUID`.
- Produces (behaviour):
  - `CONTROL_POINT_INDICATION_TIMEOUT_MS = 800` (module-level const).
  - `export class SupersededError extends Error` with `name = 'Superseded'` (export from `TrainerDevice.ts` or a tiny `services/ble/errors.ts` — keep colocated in `TrainerDevice.ts` unless a second importer needs it).
  - On `connect`: after discovering services, also `monitorCharacteristicForService` on the control point (indications). ble-plx uses the same monitor API for indicate.
  - Every control write path (`requestControl`, `setTargetPower`, `stopControl` / reset, `0x11`) goes through a private `runProcedure(bytes): Promise<{ success: boolean }>` that: `reduceProcedure(startWrite)` → if rejected, throw busy/wait; ATT `writeCharacteristicWithResponse`; start 800 ms timer; resolve when indication (parsed) or timeout feeds the gate back to idle.
  - Sim: `setDesiredSim` / `setSimGrade` update reconciler desired; kick `pumpSim()` when gate idle and `needsWrite`; Promise for a given desired snapshot resolves when that snapshot becomes `applied`; a newer desired rejects the prior Promise with `SupersededError`. Soft `onSimError`: first fail/timeout while connected notifies listeners with a message; success notifies `null`. Keep reasserting after fail/timeout.
  - ERG: still await one procedure to completion (indication or timeout); no desired reconciler; on timeout/fail, reject the caller Promise (existing error surfacing via `useTrainer`).
  - `releaseSim`: `setDesired(null)`, then `stopControl` through the gate, clear applied/control flags (call `onDisconnect`-style clear on reconciler applied + set desired null).
  - Unexpected disconnect (`cleanupConnection(true)`): `reduceProcedure(disconnect)`, `onDisconnect(sim)`, clear `hasControl` / erg flags; **keep** reconciler `desired` so reconnect can converge. Intentional `disconnect()` still best-effort `releaseSim` first when sim was active (existing behaviour) — that clears desired.
  - On `connect` success: if `desired != null`, `hasControl = false`, then `pumpSim()` (re-request control + converge to current desired — typically post-brake / track grade).
  - `currentSimGradePct` reads `sim.applied?.gradePct ?? null`.

**Assumption (resolvable):** Promise stays pending across soft fail/timeout reasserts for the same desired snapshot; only success, Superseded, disconnect, or `releaseSim` settle it. Soft error is the UI signal while reasserting.

- [ ] **Step 1: Sketch the private helpers in place (no new pure-module tests)**

There is no Jest harness for `TrainerDevice`. Implement carefully against the interfaces above. Outline to follow:

```ts
import { parseControlPointIndication } from './parseControlPointIndication';
import {
  initProcedure,
  reduceProcedure,
  type ProcedureState,
} from './controlPointProcedure';
import {
  beginWrite,
  initSimReconciler,
  onDisconnect as simOnDisconnect,
  onWriteFailure,
  onWriteSuccess,
  setDesired,
  type SimReconcilerState,
} from './simReconciler';
import type { SimulationParameters } from './ftmsControl';
import { simulationParametersEqual } from './ftmsControl';

export const CONTROL_POINT_INDICATION_TIMEOUT_MS = 800;

export class SupersededError extends Error {
  constructor(message = 'Superseded') {
    super(message);
    this.name = 'Superseded';
  }
}

// private fields:
// procedure: ProcedureState
// sim: SimReconcilerState
// controlPointSub: Subscription | null
// indicationTimer: ReturnType<typeof setTimeout> | null
// pendingProcedure: { resolve(success: boolean): void } | null
// simWaiters: { params: SimulationParameters; resolve(): void; reject(e: Error): void }[]
// simErrorListeners: Set<SimErrorListener>
// pumping: boolean  // re-entrancy guard for pumpSim
```

`runProcedure(bytes)`:
1. If `reduceProcedure(startWrite)` rejects → wait until idle (queue behind the in-flight Promise) **or** throw. Prefer: await the current `pendingProcedure` settle, then retry `startWrite` once the gate is idle (serialise callers). Do not ATT-write while rejected.
2. ATT write with response.
3. Arm 800 ms timeout → `reduceProcedure(timeout)` + resolve pending with `success: false`.
4. Indication monitor → parse → if accepted by gate, clear timer, resolve with `indication.success`.
5. ATT write throw → `reduceProcedure` back to idle (treat as failure / disconnect-style settle) and rethrow.

`pumpSim()`:
1. If not connected or `pumping`, return.
2. While `needsWrite` from reconciler and gate idle: `ensureControl` (gated), `beginWrite(desired)`, `runProcedure(setSimulationParameters(desired))`, then `onWriteSuccess` or `onWriteFailure`; on failure notify soft error; on success clear soft error and resolve matching waiters; loop if still needs write.

`setDesiredSim(params)`:
1. Reject prior waiters whose params are not equal to `params` with `SupersededError`.
2. `setDesired(sim, params)`; if already applied equal, resolve immediately.
3. Else push waiter; `void pumpSim()`; return waiter Promise.

- [ ] **Step 2: Enable control-point indication monitor in `connect`**

Alongside the Indoor Bike Data monitor, subscribe to `FITNESS_MACHINE_CONTROL_POINT_UUID`. On each indication value, parse and feed the procedure gate; settle `pendingProcedure`.

**Critical:** FTMS requires the CCCD configured for indications before control writes (§4.16.3). Starting the monitor before any `writeControl` is what configures it. Do not write control before this subscription is in place.

- [ ] **Step 3: Replace `writeControl` with gated `runProcedure`**

All former `writeControl` call sites go through `runProcedure`. `ensureControl` / `writeTargetPower` / `setErgEnabled(false)` / `releaseSim` / sim writes all share the gate.

- [ ] **Step 4: Implement sim API + disconnect/reconnect**

Implement `setSimGrade`, `setDesiredSim`, `releaseSim`, soft error fan-out, and reconnect pump as specified in Interfaces. Update `cleanupConnection` to feed both machines a disconnect; only clear desired when `releaseSim` ran or intentional teardown after release.

- [ ] **Step 5: Update `services/ble/CLAUDE.md`**

Replace the control-point blurb that implies write-with-response is enough. Document:
- Procedure ends on indication (or 800 ms timeout).
- One in-flight procedure for all opcodes.
- Sim uses desired/applied reconciliation; course/race publish desired via `setSimGrade` / `setDesiredSim`.
- Hardware timing still unverified in CI.

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`

Expected: PASS. (No claim that BLE works.)

- [ ] **Step 7: Commit**

```bash
git add services/ble/TrainerDevice.ts services/ble/CLAUDE.md
git commit -m "$(cat <<'EOF'
feat(ble): indication-gate control writes and reconcile sim

EOF
)"
```

---

### Task 6: `useTrainer` soft error + `setDesiredSim`

**Files:**
- Modify: `hooks/useTrainer.ts`

**Interfaces:**
- Consumes: `Trainer.setDesiredSim`, `Trainer.onSimError`.
- Produces: `setDesiredSim` on the hook return; `simError` also updated from `onSimError` (clear on `null`), in addition to the existing try/catch around `setSimGrade`.

- [ ] **Step 1: Subscribe to sim errors for the connected trainer lifetime**

In the effect that already tracks connection / samples (or a sibling effect keyed on connected device), subscribe:

```ts
useEffect(() => {
  const trainer = SensorRegistry.getTrainer();
  return trainer.onSimError((message) => {
    setSimError(message);
  });
}, [/* reconnect token / connectedDevice id — whatever already remounts on swap */]);
```

If there is no existing reconnect token, key on `connectedDevice?.id ?? mockEnabled` so mock swap rebinds.

- [ ] **Step 2: Expose `setDesiredSim`**

Mirror `setSimGrade`:

```ts
const setDesiredSim = useCallback(async (params: SimulationParameters) => {
  try {
    await SensorRegistry.getTrainer().setDesiredSim(params);
    // success clear may already arrive via onSimError(null); keep catch path:
    setSimError(null);
  } catch (e) {
    if (e instanceof Error && e.name === 'Superseded') return;
    setSimError(
      e instanceof Error ? e.message : 'Simulation rejected by trainer',
    );
  }
}, []);
```

Same Superseded swallow in `setSimGrade`’s catch so fire-and-forget grade updates that coalesce do not banner as errors.

- [ ] **Step 3: Typecheck and existing hook/screen tests**

Run: `npm run typecheck && npx jest app/__tests__/courseRide.test.tsx components/devices/__tests__/RideTrainerChrome.test.tsx -v`

Expected: PASS. Update mocks to include `setDesiredSim` / `onSimError` if Task 4 missed any.

- [ ] **Step 4: Commit**

```bash
git add hooks/useTrainer.ts
# plus any mock stub fixes
git commit -m "$(cat <<'EOF'
feat(hooks): surface soft sim errors from indication gate

EOF
)"
```

---

### Task 7: Course session drops the 1 s floor

Remove `SIM_WRITE_MIN_INTERVAL_MS` and the grade-only / interval checks. On terrain grade change, call `onSimGrade`; unchanged grade is a no-op because the effect deps do not change, and the reconciler would no-op even if called twice with the same params.

**Files:**
- Modify: `hooks/useCourseSession.ts`
- Modify: `hooks/__tests__/useCourseSession.test.ts`

**Interfaces:**
- Consumes: existing `onSimGrade?: (gradePct: number) => void`.
- Produces: same callback; no timing floor.

- [ ] **Step 1: Update / add failing tests**

Keep existing "writes the new grade" and "does not rewrite an unchanged grade" tests.

Replace any comment that mentions the floor. Add:

```ts
it('writes consecutive grade changes without a 1s floor', async () => {
  // Short flat then climb so two boundaries fall inside 1s of ride time.
  const tight: Course = {
    ...course,
    id: 'course:tight',
    segments: [
      { id: 's0', name: 'A', distanceM: 50, gradePct: 0 },
      { id: 's1', name: 'B', distanceM: 50, gradePct: 6 },
      { id: 's2', name: 'C', distanceM: 50, gradePct: 2 },
    ],
  };
  const onSimGrade = jest.fn();
  const { result } = await renderHook(
    () => useCourseSession(tick(400), tight, { onSimGrade }),
    { wrapper },
  );
  await flushProfileQuery();
  expect(onSimGrade).toHaveBeenCalledWith(0);

  // Advance far enough to cross both boundaries; with a 1s floor the
  // third write used to be deferred. Fake timers: ride clock is 1s ticks.
  await advance(30);

  expect(onSimGrade).toHaveBeenCalledWith(6);
  expect(onSimGrade).toHaveBeenCalledWith(2);
  expect(onSimGrade.mock.calls.length).toBeGreaterThanOrEqual(3);
});
```

Tune distances/watts if the virtual-speed model does not reach segment 2 in 30 s — assert on `result.current.segmentIndex` first and adjust. The point is: two grade changes closer than 1000 ms of **wall** time both invoke `onSimGrade`. With fake timers, `Date.now` advances with `jest.advanceTimersByTime`; under the old code the second change within 1000 ms wall time was skipped. Drive the effect with two `gradePct` changes less than 1000 ms apart via timer advancement if the course physics path is awkward — e.g. spy that after first write, advance timers by 100 ms and force a segment index change. Prefer the real session path if it cooperates.

Simpler alternative if physics makes timing fiddly: delete the constant and the `lastSimWrite` ref, then assert the module source no longer contains `SIM_WRITE_MIN_INTERVAL_MS` via a focused test, and keep behavioural tests for change / no-change. Prefer behavioural.

- [ ] **Step 2: Run test — expect fail under old floor if using the tight-course wall-clock approach; otherwise proceed to implement**

Run: `npx jest hooks/__tests__/useCourseSession.test.ts -v`

- [ ] **Step 3: Remove the floor**

In `useCourseSession.ts`, delete `SIM_WRITE_MIN_INTERVAL_MS`, delete `lastSimWrite` ref, and replace the effect with:

```ts
useEffect(() => {
  if (ended || !onSimGrade) return;
  onSimGrade(gradePct);
}, [ended, gradePct, onSimGrade]);
```

Update the comment above it: writes on grade change only; dedupe/reassert live in the ble reconciler.

- [ ] **Step 4: Run tests**

Run: `npx jest hooks/__tests__/useCourseSession.test.ts -v`

Expected: PASS.

- [ ] **Step 5: Full verification**

Run: `npm test && npm run typecheck`

Expected: PASS. Do **not** claim hardware write safety.

- [ ] **Step 6: Commit**

```bash
git add hooks/useCourseSession.ts hooks/__tests__/useCourseSession.test.ts
git commit -m "$(cat <<'EOF'
fix(course): drop sim write interval; rely on ble reconciler

EOF
)"
```

---

### Task 8: Spec coverage checklist (no code)

Confirm every goal in the design maps to a commit. If anything is missing, fix before closing [#19].

- [ ] **Step 1: Walk the spec goals**

| Spec requirement | Task |
|---|---|
| One in-flight procedure for every opcode | 2, 5 |
| Applied = success indication or fail/timeout not applied | 1, 2, 5 |
| Sim desired → converge applied; coalesce | 3, 5 |
| No wall-clock min interval | 5, 7 |
| Full `SimulationParameters` equality | 3 |
| Disconnect clears applied; reconnect reconciles desired | 5 |
| Course uses same API; remove 1000 ms floor | 7 |
| Pure modules unit-tested; hardware unverified | 1–3, CLAUDE.md |
| `setDesiredSim` on Trainer seam | 4 |
| Soft `simError` on fail/timeout; clear on success | 5, 6 |
| Mock instant apply | 4 |
| Apex release allowed / no hold-to-exit | no code (non-goal) |

- [ ] **Step 2: Close-out note on the issue (optional, human)**

Comment on [#19] that CI covers pure gate/reconciler/parse; KICKR/Tacx indication behaviour still needs a ridden check when convenient. Do not mark hardware-verified.

---

## Self-review notes (author)

- Spec coverage: goals, architecture modules, course migration, mock behaviour, soft error, reconnect, rejected alternatives (no queue, no floor, no grade-only dedupe) are all tasked.
- No placeholders left in steps; TrainerDevice Task 5 is I/O and intentionally sketch-level because it cannot be red/green tested — pure modules carry the invariants.
- Types: `SimulationParameters`, `SupersededError`, `needsWrite`, `onSimError` naming is consistent across tasks.
- Assumption called out: same-desired Promise stays pending across soft reasserts.
