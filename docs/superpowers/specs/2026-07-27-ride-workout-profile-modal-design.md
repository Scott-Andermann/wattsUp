# wattsUp — Ride Workout Profile Modal (Design)

**Date:** 2026-07-27  
**Status:** Approved  
**Scope:** Make the ride HUD interval/step badge open a modal that shows the workout profile chart with a live current-position marker.

## Goal

During a ride, the rider can tap the Interval/Step badge to glance at the full workout profile and see where they are right now — without leaving the ride screen or adding extra HUD clutter.

## Non-Goals

- No interval list, stats, TSS, or scrubbing/seek in the modal
- No change to workout cards or workout detail profile charts (static only)
- No mid-ride workout editing or jumping to another interval
- No new Expo Router route for the profile view

## Decisions

| Topic | Choice |
|---|---|
| Modal contents | Chart + marker only |
| Marker style | Current block highlighted (full opacity + light stroke) **and** vertical playhead at elapsed progress |
| Live updates | Yes — playhead and highlight track the running session while the modal is open |
| Chart approach | Extend existing `WorkoutProfileChart` with optional progress props |
| Modal shell | Same overlay pattern as `ExitPrompt` / `ConnectTrainerModal` |
| Modes | Standard rides and FTP ramp |
| Dismiss | Tap backdrop or explicit Close control |

## Behavior

1. Rider taps the Interval/Step badge on `/ride`.
2. A centered HUD sheet opens over the ride (dimmed backdrop).
3. Sheet shows a kicker/title (“Workout profile”) and `WorkoutProfileChart` sized for the sheet.
4. Chart dims non-active intervals, emphasizes the current interval block, and draws a vertical playhead at `progressPct`.
5. As the ride clocks forward, props update so the playhead and active block move live.
6. Backdrop tap or Close control dismisses; ride continues underneath (pause/ERG unchanged).
7. When the ride `ended`, the modal is not shown (screen already swaps to summary).

## Architecture

```
ride.tsx
  badge Pressable → profileModalOpen
  passes session.intervals, ftp, storyProgressPct, landmarkIndex
        │
        ▼
WorkoutProfileModal
  ExitPrompt-style backdrop + sheet
  Close / backdrop dismiss
        │
        ▼
WorkoutProfileChart
  optional progressPct + activeIntervalIndex
  polygons (zone colors) + playhead Line
```

### Modules

| Piece | Responsibility |
|---|---|
| `components/WorkoutProfileChart.tsx` | Optional `progressPct` (0–100) and `activeIntervalIndex`; dim non-active blocks; stroke active block; draw playhead when progress provided. Omit props → today’s static chart |
| `components/ride/WorkoutProfileModal.tsx` | Overlay sheet; hosts chart; `visible`, `onClose`, `intervals`, `ftp`, `progressPct`, `activeIntervalIndex` |
| `hooks/useRideSession.ts` | Expose the session’s `intervals` (standard: argument; FTP ramp: `buildFtpRampIntervals(seedFtp)`) so the modal charts the same plan the ride runs |
| `app/ride.tsx` | Badge → `Pressable`; modal open state; wire live session values |

Landmark index aligns 1:1 with interval index (both `generateStage` and `buildFtpRampStage` map intervals → landmarks in order). Progress uses existing `storyProgressPct` (already clamped 0–100 by `selectStoryProgressPct`).

### Chart visuals

- Non-active blocks: fill opacity ~0.4–0.5
- Active block: full opacity + light stroke (e.g. white / accent at low alpha)
- Playhead: thin vertical `Line` in `HUD.accent` at `x = (progressPct / 100) * width`, full chart height; optional small top cap
- `progressPct` clamped to 0–100 so edge cases stay on-chart

## Edge cases

| Case | Handling |
|---|---|
| Progress at 0% / 100% | Playhead still drawn at chart edges |
| Past last landmark mid-session | Clamp active index to last interval; playhead toward 100% |
| Ride ended | Do not render modal; summary screen owns the view |
| Empty intervals | Chart returns null; modal remains dismissible (should not occur in a real ride) |
| FTP ramp long profile | Chart uses sheet width; existing proportional block widths still apply |

## Testing

- Extend `components/__tests__/WorkoutProfileChart-test.tsx`:
  - No playhead / no dimming when progress props omitted
  - Playhead present (`testID`) when `progressPct` set
  - Active vs non-active block styling when `activeIntervalIndex` set
- Optional light modal test (open/dismiss), matching `ConnectTrainerModal` style

## Out of scope follow-ups

- Scrubbing the playhead to preview future intervals
- Pinch-zoom on long FTP ramps
- Showing the profile inline on the HUD without a modal
