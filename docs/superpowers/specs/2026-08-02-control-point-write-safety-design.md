# Control-point write safety — Design

**Date:** 2026-08-02
**Status:** Approved, ready for planning
**Issue:** [#19](https://github.com/Scott-Andermann/wattsUp/issues/19) (map [#5](https://github.com/Scott-Andermann/wattsUp/issues/5))

## Summary

FTMS control-point writes are serialised by **procedure completion** (control-point
indication), not by a wall-clock interval. Simulation mode additionally tracks a
**desired** `SimulationParameters` snapshot and reasserts it until an indication
marks it **applied**. A braking release that remains desired cannot be silently
lost while the link is up.

Course rides migrate onto the same seam and drop `SIM_WRITE_MIN_INTERVAL_MS`.
Apex brake release is allowed for write-safety reasons; hold-to-exit is not
required by this design.

## Motivation

FTMS §4.16.3 / §4.16.4: an overlapping control-point write is an ATT
`Procedure Already In Progress` error and is **not queued** — the newer command
is discarded. Racing brakes by raising grade then releasing it. If the release
is the discarded write, the rider is stranded at braking grade while the app
believes it has cleared.

Today:

- `TrainerDevice.writeControl` awaits the ATT write response only; it does not
  wait for the FTMS procedure indication.
- `useCourseSession` dedupes on grade alone and floors writes at 1000 ms.
- `#6` on a KICKR CORE saw zero rejects down to 60 ms offered intervals because
  write-with-response already serialised at the ATT layer — it did **not** prove
  the trainer tolerates overlapping procedures, and it did not prove a release
  can never be lost after a successful ATT response.

Braking windows from `#8` can be ~1.25 s (baseline) or ~0.5 s (level 100). A
1 s floor fights those windows. The actuator must guarantee release by design,
assuming some writes will fail or never complete.

## Goals

- At most one FTMS control-point procedure in flight at a time, for **every**
  opcode (`requestControl`, `setTargetPower`, `stopControl` / reset, `0x11`, …).
- “Applied” for a procedure means a **success indication** on `0x2AD9`, or a
  failure/timeout that leaves the command not applied.
- Simulation: callers set **desired** full `SimulationParameters`; the ble layer
  converges `applied` to `desired` by writing when they differ, coalescing
  intermediate values.
- No wall-clock min interval between procedures.
- Dedup key is full parameter equality, not grade alone.
- Disconnect clears `applied`; reconnect reconciles to current desired.
- Course uses the same API; remove the hook’s 1000 ms floor and grade-only skip.
- Pure modules unit-tested without hardware; hardware timing remains unverified
  by CI (per `services/ble/CLAUDE.md`).

## Non-goals

- Hold-to-exit as a write-safety requirement (may still be a later feel choice).
- Wahoo proprietary sim opcodes (`0x45` / `0x46`).
- Per-trainer write profiles or Tacx-specific settle delays.
- Desired-state reconciliation for ERG target power (ERG only shares the gate).
- Failure injection on `MockTrainerDevice` (pure modules take synthetic events).
- Changes to corner physics or `#8` deceleration constants.
- Claiming Tacx (or any non-KICKR) act-on latency from `#6`.

## Decisions

### Desired-state reconciliation, not an ordered retry queue

The session (or any caller) publishes what the trainer **should** be running.
Obsolete transitions are not replayed: raise then release before the raise
applies becomes a single release write. An ordered queue would preserve stale
commands and delay the release that matters.

### Lives in `services/ble/`

The failure mode is protocol-level. Course and racing both need the same
guarantees. Physics stays out of `ble/`; the reconciler only compares opaque
`SimulationParameters` structs.

### Applied = FTMS indication success (800 ms timeout)

The spec’s discard rule is about the **procedure**, which ends on the control-point
indication (§4.16.4), not on the ATT write response. Timeout → not applied →
reassert desired. 800 ms matches Incyclist’s client bound and sits above `#6`
KICKR ATT worst case (~354 ms) with margin.

### All opcodes share the indication gate; only sim reconciles

One in-flight procedure for the whole control point. Simulation adds
desired/applied on top. ERG keeps fire-latest-via-await semantics but cannot
start until the gate is idle.

### No min-interval floor

Rate is naturally bounded by procedure round-trip. A timer floor delays release.
Unchanged desired payload ⇒ no write, which still protects pathological course
segment spam.

### Full `SimulationParameters` equality

`0x11` always writes the full struct. Deduping on grade alone can suppress a
real `cw` / `crr` / wind change. Callers that only vary grade leave the other
fields at the shared constants (`SIM_CRR`, `SIM_CW_KG_PER_M`).

### Disconnect / reconnect

On disconnect: clear `applied` (and existing control/sim flags). On reconnect: if
sim is still desired, re-request control and converge to **current** desired
(typically post-brake / track grade), not forced flat and not “abandon sim.”

### Apex release is allowed

Write safety does not require hold-to-exit. Stranded-at-brake while the app
thinks released is a link-down or permanent write-failure problem under
reconciliation, not a spacing problem. Coalescing may skip a spike if desired
flips to release before apply — that is under-braking, not a stuck wall.

### Course migrates in the same delivery

Leaving `SIM_WRITE_MIN_INTERVAL_MS` in front of a no-floor reconciler would
re-introduce delayed terrain updates and two conflicting policies.

## Architecture

```
Caller (course / race session)
    │  setSimGrade / setDesiredSim / releaseSim
    ▼
TrainerDevice
    │  ATT writes, 0x2AD9 indication monitor, 800 ms timer
    ├─► controlPointProcedure   // gate: idle | awaitingIndication
    └─► simReconciler           // desired vs applied; coalesce; reassert
```

### Pure modules

**`controlPointProcedure`** — event-driven state machine:

- Events: `startWrite`, `indication` (parsed result), `timeout`, `disconnect`.
- Invariant: `startWrite` only from idle; second start while in-flight is rejected
  by the machine (TrainerDevice must not ATT-write in that case).

**`simReconciler`** — desired / applied / in-flight target:

- `setDesired(params)` — update desired; signal whether a write is needed.
- On procedure success for a sim payload: `applied = that payload`.
- On fail / timeout: applied unchanged; still needs write if desired ≠ applied.
- On disconnect: `applied = null`.
- Skip when desired equals applied (full equality).
- Coalesce: if desired changes while a sim write is in flight, after settle write
  the **latest** desired, not the superseded in-flight target.

**`parseControlPointIndication`** — pure decode of §4.16.4 response bytes.

### `TrainerDevice` responsibilities

- Subscribe to control-point indications when connected.
- Run the 800 ms timeout per in-flight procedure.
- Perform ATT `writeCharacteristicWithResponse` only when the procedure gate
  accepts `startWrite`.
- Feed outcomes into both machines; when sim reconciler says “needs write,”
  enqueue `0x11` through the gate as soon as idle.
- Expose soft `simError` (or equivalent) on first failure/timeout while connected;
  clear on success. Keep reasserting.

### `Trainer` seam

- Keep `setSimGrade(gradePct)` — sets desired to
  `{ windSpeedMps: 0, gradePct, crr: SIM_CRR, cw: SIM_CW_KG_PER_M }`.
- Add `setDesiredSim(params: SimulationParameters)`.
- Keep `releaseSim()` — clear desired sim, `stopControl` through the gate, clear
  applied / control.
- Async API: Promise resolves when **this** desired snapshot has been successfully
  applied; a newer desired while waiting **supersedes** (prior Promise rejects
  `Superseded`). Hook-level `onSimGrade` may remain fire-and-forget (not awaiting).

### Course session

- Remove `SIM_WRITE_MIN_INTERVAL_MS` and the grade-only / interval checks in
  `useCourseSession`.
- On terrain grade change, call `setSimGrade` (or the existing `onSimGrade`
  callback wired to it). Unchanged grade ⇒ reconciler no-ops.

### Mock trainer

- `setSimGrade` / `setDesiredSim` succeed synchronously (instant applied) so
  session tests keep working without simulating indications.

## Data flow (braking)

1. Race sets desired grade = brake spike → reconciler requests `0x11`.
2. Gate starts procedure; ATT write; wait for indication (≤ 800 ms).
3. Success → applied = spike. Or fail/timeout → reassert spike.
4. Race sets desired = released / track grade. If spike never applied, only
   release is written (coalesce). If spike applied, release writes next.
5. Link drop mid-brake → applied cleared; UI shows disconnected; on reconnect,
   converge to current desired (release/track), not the stale spike unless the
   race still wants it.

## Testing

| Module | Coverage |
|---|---|
| `parseControlPointIndication` | success, failure codes, malformed |
| `controlPointProcedure` | success path; fail; timeout; reject overlapping start; allow next after settle |
| `simReconciler` | needs write; dedupe; coalesce raise→release; reassert after fail/timeout; disconnect clears applied; reconnect needs write |
| Course hook | no `SIM_WRITE_MIN_INTERVAL_MS`; still writes on grade change via trainer seam |
| `ftmsControl` | existing builders; shared equality helper if extracted |

Do **not** claim end-to-end write safety from unit tests alone. Real indication
latency and Tacx firmware floors remain hardware checks.

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Ordered retry queue | Replays obsolete transitions; delays release |
| Fire-and-forget + interval | No recovery when a write is lost after ATT success |
| ATT response = applied | Ignores procedure boundary the spec’s discard rule uses |
| Grade-only dedupe | Suppresses non-grade field changes on a full `0x11` payload |
| Keep 1000 ms / 250 ms floor | Delays release; `#6` shows KICKR does not need it; dedupe covers spam |
| Racing-only reconciler | Duplicates protocol logic; leaves course on the old policy |
| Hold-to-exit required for safety | Reconciliation already guarantees eventual release while linked |
| Monolithic `TrainerDevice`-only logic | Procedure/reconcile invariants hard to prove without hardware |
| Generic multi-opcode command queue | YAGNI; we need a gate + sim latest-wins, not historical replay |

## Map decision (for #5)

Control-point writes are indication-gated with desired-state sim reconciliation
in `services/ble/`; release is reasserted until applied; course drops the 1 s
floor; apex brake release is allowed for write safety.

## References

- `docs/research/ftms-simulation-mode.md` (§ write rate, procedure overlap)
- `docs/research/ftms-trainer-response.md` (#6 write-rate probe caveat)
- [#19](https://github.com/Scott-Andermann/wattsUp/issues/19), [#8](https://github.com/Scott-Andermann/wattsUp/issues/8) braking windows, [#6](https://github.com/Scott-Andermann/wattsUp/issues/6)
- `hooks/useCourseSession.ts` — `SIM_WRITE_MIN_INTERVAL_MS` (to remove)
- `services/ble/TrainerDevice.ts`, `services/ble/CLAUDE.md`
