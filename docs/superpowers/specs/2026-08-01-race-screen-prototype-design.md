# Race screen — map geometry, dots, and the HUD

Written against `prototype/crit-lap` at 9fa805a (the crit lap prototype sheet).
Answers [#15](https://github.com/Scott-Andermann/wattsUp/issues/15) on the
Racing mode map ([#5](https://github.com/Scott-Andermann/wattsUp/issues/5)).

## Problem

Map decision 11 settled the medium — `react-native-svg`, the whole lap fixed in
view, pure geometry functions in the manner of `profileBlocks`, Reanimated
gliding dots — and left the layout open. A layout is not settleable by
description: whether eight dots read as a pack, whether a glide reads as motion,
and what a late tick looks like are all runtime facts.

[#9](https://github.com/Scott-Andermann/wattsUp/issues/9) has already derived
the geometry this screen draws. What is unanswered is everything downstream of
it: how the track reads, how riders read on it, and what the HUD says.

One constraint is arithmetic rather than taste. The Block's bounding box is
about 305 × 314 m, so on a 390 pt phone the map draws at roughly **1.15 pt/m**.
Eight riders in a compact pack span ~15 m of road — about 17 pt, less than two
dot diameters. A real pack does not fit at whole-lap scale.

## Goal

A throwaway race screen running in the app, on a canned race, good enough to
judge the layout by riding it — and, alongside it, the one piece that is already
settled and belongs in the codebase for real: the track geometry.

## Scope

In scope:

- `tracks/` — the authored lap, the element types, and the pure geometry.
  **These land for real, with tests.**
- A `__DEV__`-only race screen driven by a canned eight-rider feed, throwaway.
- The dot treatment, the interpolation, the HUD layout, and the gap figure.

Out of scope:

- `raceReducer`, `cornering`, `drafting`, `botTactics`. No real physics; no
  rider in this prototype is integrated by `advanceVirtualSpeed`.
- Trainer writes of any kind. Nothing reaches BLE.
- Persistence. No `raceResult`, no commit, no history card.
- **An on-screen braking prompt.** Map decision 11 excludes one deliberately. If
  the layout seems to need a caption to be playable, that is evidence about the
  physics and belongs to
  [#10](https://github.com/Scott-Andermann/wattsUp/issues/10), not here.

## Decisions

| Question | Decision |
| --- | --- |
| Prototype medium | An in-app throwaway screen, not a browser sheet. |
| What drives the riders | A canned deterministic script, plus fault-injection buttons. |
| Layout | Full-bleed map, HUD overlaid. |
| Gradient on a plan view | Grade-coloured track, plus a live gradient figure in the bar. |
| Pack overlap | Honest positions, with a dev exaggeration toggle. |
| Does `tracks/geometry.ts` land for real | Yes. |

### Why the medium is in-app

A browser sheet iterates faster and #9 used one to good effect, but every
question left in #15 that a document cannot answer is a runtime question:
whether a 1 s glide reads as motion, what a late tick looks like, whether eight
dots at real size are legible, and what backgrounding does to a dot. None of
those survive the trip through an HTML mock.

### Why the feed is canned

The reading questions need a solo attack, a rider cracking and a pack
compressing into a corner **on demand**, not whenever a simulation happens to
produce one. A script also makes the run byte-identical between attempts, which
is the same reason map decision 13 seeds the real race.

Fault injection is the stronger half. A deliberate late tick, dropped tick and
background round-trip test the glide harder than a real feed, which would
deliver its faults at random and rarely.

### Why the geometry lands for real

#9's commit message says the validated decisions land in `tracks/` under
[#17](https://github.com/Scott-Andermann/wattsUp/issues/17); #15 says
`trackPolyline` lands here. This spec resolves it in favour of #15: the
derivation is settled, it is pure, and unit-testing it exactly as `profileBlocks`
is tested is what decision 11 asks of this ticket. #17 writes the Racing mode
spec against a `tracks/` that already exists.

Everything else — screen, feed, dots, HUD — stays throwaway and is deleted or
rewritten when the real screen is built.

## What lands for real — `tracks/`

Per CLAUDE.md's split, `tracks/` is a domain model directory: authoring,
expansion, validation. Types read only by `tracks/` and `hooks/` stay in
`tracks/types.ts`.

```ts
// tracks/types.ts
type TrackElement =
  | { kind: "straight"; m: number; pct: number }
  | { kind: "corner"; r: number; turnDeg: number; pct: number }  // signed: + right, − left

interface AuthoredTrack {
  id: string;
  name: string;
  elements: TrackElement[];
}
```

```ts
// tracks/theBlock.ts
// The 12 elements of The Block, ported verbatim from the prototype sheet:
// 1200.5 m, corners r 8/18/40/12 m, −5% into the tightest, 150 m at 8%
// cresting 30 m before the last. Closes at 0.000 m.
```

```ts
// tracks/geometry.ts — pure, no React, no I/O
interface TrackPoint { x: number; y: number }   // metres; y grows north

interface TrackRun {
  elementIndex: number;
  kind: "straight" | "corner";
  gradePct: number;
  startDistanceM: number;
  lengthM: number;
  points: TrackPoint[];        // arcs sampled every ARC_STEP_DEG = 3
}

interface TrackGeometry {
  runs: TrackRun[];
  lapDistanceM: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  closureErrorM: number;
  turnSumDeg: number;
}

function trackPolyline(track: AuthoredTrack): TrackGeometry;
function validateTrack(
  track: AuthoredTrack,
  geometry: TrackGeometry,
): { ok: boolean; errors: string[] };   // closure, turn sum and net rise

// Distance → position, the pieces the dots need.
function pointAtDistance(g: TrackGeometry, distanceM: number): TrackPoint;
function gradeAtDistance(g: TrackGeometry, distanceM: number): number;

// Fitting the lap to a viewport.
interface TrackViewport { scale: number; offsetX: number; offsetY: number }
function fitTrack(
  bounds: TrackGeometry["bounds"],
  widthPx: number,
  heightPx: number,
  padPx: number,
): TrackViewport;
function projectPoint(p: TrackPoint, v: TrackViewport): { x: number; y: number };
```

**One run per authored element**, so the line can be stroked per grade. Arcs
sample every 3° and the point list carries no arc metadata.

`fitTrack` and `projectPoint` return plain numbers rather than a closure, so the
layout can be asserted exactly in tests the way `profileBlocks` is.
`projectPoint` performs the y flip: the model's y grows north, SVG's grows down.

`pointAtDistance` wraps at `distanceM mod lapDistanceM` — laps wrap, so there is
one polyline and no six-lap geometry. It interpolates linearly between the two
bracketing polyline points, over a cumulative arc-length table built once inside
`trackPolyline` and carried on `TrackGeometry`.

A lap that does not close is a validation **error**, never auto-closed.
`validateTrack` derives net rise itself from `runs` — each run carries `lengthM`
and `gradePct` — so there is no separate 1-D profile derivation in this ticket.
The corner table and the elevation series the prototype sheet produced belong to
the physics tickets that consume them, not to the drawing.

**Glossary.** `track`, `element` and `corner` enter the root `CLAUDE.md`
glossary in the same commit, or `scripts/__tests__/glossary.test.ts` fails.

## What is throwaway — the screen

`app/raceProto.tsx`, `__DEV__`-only, reached from a dev row on
`app/(tabs)/rideHub.tsx`. Presentation under `components/race/prototype/`.

### The feed

A canned table of eight riders' cumulative distance over six laps, replayed at
1 Hz, holding four scripted set-pieces:

1. the pack together, player mid-pack;
2. a solo attack off the front;
3. a rider cracking and drifting back through the field;
4. the pack compressing into a corner.

Three fault buttons: **late tick** (delay the next by ~600 ms), **dropped tick**
(skip one entirely), and **jump** (advance the feed 30 s in a single step, which
is what returning from the background delivers). The genuine `AppState` path is
exercised by actually backgrounding the app; the button exists so the same
discontinuity can be triggered without leaving the screen.

### The drawn track

One `<Path>` per run, stroked in `gradeColor(run.gradePct)` from the existing
`constants/gradeColors.ts` — the 8% wall lands on `wall`, the −5% descent on
`descent`. A single wider dim stroke underneath is the road body. Round caps
and joins.

Corners are stroked by grade like everything else and **marked** with a small
tick outside the arc plus a low-prominence `T1`–`T4`. That answers #15's
corner-marking question without a second colour language competing with grade,
which matters on a lap where the hardest corner is also on a gradient.

Start/finish is a bar across the line.

### The dots

| | Treatment |
| --- | --- |
| Bot | `r = 5`, `HUD.muted` fill, 1.5 pt dark outline so overlapping discs still separate |
| Player | `r = 6.5`, `HUD.accent` fill, `HUD.text` ring, drawn last so it is never buried |
| Attacking | `HUD.accentBright` with a pulsing halo |
| Cracked | 45% opacity |

Both states are scripted in the feed so both are visible on demand.

**Pack overlap** is drawn honestly — riders sit at true position and are allowed
to overlap. The blob is itself information: *you are in the pack*, with the gap
figure carrying the precision. A dev toggle multiplies each rider's along-track
offset from the player by ×1 / ×2 / ×4, so honest and legible can be compared on
the device. **×1 is the default.** Exaggeration is rejected as a shipping
default because it lies worst exactly where it matters — a rider drawn clearly
ahead is on your wheel, and corner entry order goes wrong — but the prototype
exists to find out whether the honest version is actually unreadable.

### Interpolation

Each rider's **cumulative** distance is a Reanimated shared value. The
mod-into-lap happens inside projection, so the animated value is monotonic and
never jumps at the finish line. Each tick calls
`withTiming(next, { duration, easing: linear })`.

- **Late tick.** The previous timing is still running. Retarget with
  `duration = 1000 − lag`, floored at 250 ms, so a late tick catches up rather
  than the dot stalling and then lurching.
- **Never backwards.** Refuse any target below the shared value's current
  reading. Race distance only increases.
- **Backgrounding.** On `AppState → active`, snap with `duration: 0`. Reanimated
  does not run backgrounded, and animating a 30 s gap over 1 s would glide a
  third of a lap.

### The HUD

Overlaid on the map, themed with `constants/hud.ts`.

- Top-left: `LAP 3/6`. Top-right: `P 4/8`.
- Bottom bar: `284 W · 41.2 km/h · 8.0% · ≈≈`, where the gradient is
  `gradeAtDistance` at the player and the draft indicator is three chevrons
  filling with shelter fraction.
- **Gap** floats anchored to the player dot at a fixed offset, drawn inside the
  SVG so it moves with the dot.

**Risk, accepted deliberately.** Gap text anchored to a moving dot will cross
the track line and may prove unreadable. That is a thing to learn on a device
rather than guess at; if it fails, the fallback is a fixed slot under the
position readout.

**Departure from #15.** The ticket says the HUD is themed through
`useThemeColor` "per the repo rule". Every existing ride HUD instead uses the
fixed dark palette in `constants/hud.ts`, because a ride screen is always dark.
This spec follows the ride screens; the line in #15 is stale.

### The gap figure

Gap in seconds to the rider immediately ahead on the road:

```
gapSec = (aheadDistanceM − playerDistanceM) / playerSpeedMps
```

Two pure functions, both tested:

- **Smoothing.** An exponential moving average over the *metre* gap, τ ≈ 2 s,
  applied before the conversion to seconds. A raw per-tick figure jitters.
- **Hysteresis on identity.** A challenger must lead by more than 1 m for two
  consecutive ticks before it takes the "rider ahead" label, so two riders
  swapping do not flip the readout.

## Testing

Test-driven per CLAUDE.md, colocated as `__tests__/<name>.test.ts`.

`tracks/__tests__/geometry.test.ts`:

- The Block closes at 0.000 m within `CLOSURE_TOLERANCE_M`.
- Turn angles sum to 360°.
- Net rise is zero within `ELEVATION_TOLERANCE_M`.
- One run per authored element, in order, with contiguous `startDistanceM`.
- `pointAtDistance(0)` is the start/finish point; `pointAtDistance(lap + d)`
  equals `pointAtDistance(d)`; a mid-straight distance interpolates linearly.
- `gradeAtDistance` reads 8 on the climb element and −5 into the tightest corner.
- `fitTrack` scales to the constraining axis and centres on the other;
  `projectPoint` flips y.
- A deliberately non-closing track fails `validateTrack` rather than being
  corrected.

Gap smoothing and the ahead-rider hysteresis get unit tests alongside their
module.

The screen, the feed and the components carry **no tests** — they are throwaway,
and their whole purpose is to be judged by eye.

## Rejected alternatives

- **A browser sheet, as #9 used.** Cannot answer interpolation, late ticks or
  backgrounding, which is most of what is left open.
- **Sheet first, then in-app.** Two artifacts for questions #9 has partly
  answered already.
- **Skipping the prototype and writing the real screen.** Commits to a layout
  #15 calls open, with no race model to feed it.
- **Player integrated by `advanceVirtualSpeed`, bots canned.** Makes one rider
  honest at the cost of needing a dev build and a trainer to see anything, and
  removes the ability to summon a crack or an attack.
- **All eight riders through `advanceVirtualSpeed`.** This is `raceReducer` in
  disguise — #12–#14's work, thrown away twice.
- **Map / elevation strip / tiles layout.** The elevation strip paired with the
  plan view read well on the #9 sheet, but it costs the screen the full-bleed
  map. Grade-coloured track plus a gradient figure carries the same information
  at no layout cost.
- **`PowerRing` in the race chrome.** The ring is target-relative and a race has
  no power target, so its arc would point at nothing.
- **Clustering overlapping riders into a counted dot.** Destroys what a race map
  is for — watching one rider ease off the front — and flickers as the cluster
  forms and breaks.
- **A magnified inset beside the whole-lap view.** Two views to read at once,
  and it partly re-opens decision 11's "whole lap fixed in view".
