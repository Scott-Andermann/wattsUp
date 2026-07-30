# `game/` — ride logic

Every rule about how a ride behaves lives here, and nothing else does. This layer is the
reason the ride model is testable without a trainer, a device or a render.

## Purity

Non-negotiable, and currently unbroken:

- **No React.** No hooks, no components, no `react` import. `hooks/` adapts this layer to
  React; this layer does not know React exists.
- **No I/O.** No `services/` import, no Firestore, no AsyncStorage, no BLE. Callers pass data
  in and persist what comes out.
- **No nondeterminism.** No `Date.now()`, no `new Date()`, no `Math.random()`. Time arrives as
  a parameter (`nowMs`, `atMs`, `dtSec`); randomness comes from `mulberry32` seeded off a
  workout signature, so the same workout always narrates the same way.

A rule that seems to need the clock or the network needs its input widened instead. If you
believe an exception is warranted, stop and make the case — do not add the import.

## Shape

- **Reducers** — `rideReducer`, `courseReducer`, `freeRideReducer`. `(state, action) => state`,
  no mutation. Their state and action types live in `utilities/types.ts` because screens read
  them; `initXState` and `defaultXConfig` sit beside each reducer.
- **Fold helpers** — `updateBudget`, `advanceShortfall`, `advanceVirtualSpeed` and friends take
  the prior value plus one sample and return the next. One sample at a time, never a stream.
- **Builders** — `buildRideCommit`, `buildCourseCommit`, `buildFreeRideCommit` turn final
  reducer state into the payload `services/` persists. They compute; they do not save.
- **Constants are exported** so they stay tunable and assertable: `DEFAULT_CRACK_CONFIG`,
  `MATCH_JOULES_PER_FTP_WATT`, `SIM_CRR`, `MIN_MEANINGFUL_CRACK_BURN_J`. Never inline a
  tuning number.

## Types

`game/types.ts` holds only what `game/` alone reads, and no logic. Anything a screen, hook or
service also reads belongs in `utilities/types.ts`.

## Tests

One test file per module, `game/__tests__/<module>-test.ts`, written first. Build fixtures with
`game/testing/helpers.ts` rather than hand-rolling state.

Because there is no clock and no randomness, every test is exact — assert precise values, not
ranges or snapshots. If a test needs a tolerance, that usually means a rule leaked out of this
layer.

Pin the constant a rule depends on, not just its current output: a test that survives a change
to `MATCH_JOULES_PER_FTP_WATT` was not testing the rule.

## Vocabulary

`burn`, `match`, `crack`, `stage`, `landmark`, `archetype`, `effort set`, `capacity bracket`
all have precise meanings — see the glossary in the root `CLAUDE.md`. Renaming any of them
means updating that glossary in the same commit, or `npm test` fails.
