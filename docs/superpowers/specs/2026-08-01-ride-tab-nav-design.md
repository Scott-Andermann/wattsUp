# Ride tab — one launcher for every ride type

Written against `chore/NavUpdate` at d9bcadf (GPX course import merged).

## Problem

The tab bar carries a tab per ride type, and does so incompletely. **Just Ride**
and **Workouts** each get one; **Courses** gets none and is reachable only from
a button on Home. Adding a fourth ride type would mean adding a fourth tab, and
the bar is already at five.

The two ride tabs also sit at different depths. **Just Ride** is a launcher —
one button that starts a ride. **Workouts** is a browsable library. They read as
peers on the bar and behave nothing alike.

## Goal

One **Ride** tab holding a hub that lists the ride types and hands off to each.
Adding a ride type becomes adding a card, not adding a tab.

## Scope

In scope:

- A new hub screen on a **Ride** tab, replacing the **Just Ride** and
  **Workouts** tabs.
- Moving the workout library out of `(tabs)` to a root route, unchanged.
- Deleting the Just Ride launcher, whose only job the hub now does.

Out of scope:

- Home. It keeps its **Select Workout** / **Just Ride** / **Courses** buttons
  and its FTP-test CTA, pointed at the same destinations. Two ways to reach a
  ride type is the accepted cost of not touching a screen this change does not
  require.
- The ride screens themselves — `ride.tsx`, `freeRide.tsx`, `courseRide.tsx` —
  and every detail, edit and import screen. All stay at the root, full-screen,
  no tab bar.
- `useStartRideGate`. `RidePathname` is unchanged.

## Decisions

| Question | Decision |
| --- | --- |
| What is on the Ride tab? | A hub of ride-type cards, one screen. |
| A nested `Stack` under the tab? | No. The hub pushes to root routes, as Home already does. |
| Route name? | `/rideHub`. `/ride` is taken by the workout ride screen. |
| Does the Just Ride card open a launcher? | No — it starts the free ride directly, through the connect gate. |
| Where does trainer status live? | On the hub, one row covering all three cards. |
| Home? | Unchanged. |
| An FTP-test card? | No. Home keeps that CTA. |

### Why no nested Stack

The obvious reading of "the Ride screen is a Stack" is `app/(tabs)/ride/` with
its own `_layout.tsx`, so the tab bar survives into the workout library and the
course list. That was weighed and rejected: it relocates six files and rewrites
roughly ten `router.push` paths to change where a tab bar is drawn, and every
one of those screens ends at a ride screen that hides the bar anyway. The hub
pushing to root routes is the same navigation with none of the churn, and it is
the pattern Home already uses.

The consequence is accepted deliberately: picking a ride type from the hub
hides the tab bar for the rest of the flow.

### Why `/rideHub` rather than renaming `ride.tsx`

`app/ride.tsx` owns `/ride`, so a `ride` tab file would collide. Renaming it to
`workoutRide.tsx` would free the route and line it up with its siblings
`freeRide` and `courseRide`, but it drags `RidePathname`, every `requestRide`
call site, the root `Stack` and `ride.test.tsx` into a navigation change.
`rideHub.tsx` costs nothing and the tab bar still reads **Ride**; the route name
and the label diverge, which no user sees.

### Why the Just Ride card starts the ride

`justRide.tsx` exists because selecting a tab must not start recording a ride —
a tab is one tap away at all times and an accidental tap is cheap. Tapping a
card on a hub is a deliberate act, and the gate modal already stands between the
tap and the ride. A launcher in front of a launcher is one tap of ceremony per
free ride, so the screen goes and the hub inherits its gate wiring verbatim.

`TrainerStatus` was the launcher's other job. It moves to the hub, where it
covers all three ride types instead of one.

## Route map

| Before | After |
| --- | --- |
| — | `app/(tabs)/rideHub.tsx` (new) |
| `app/(tabs)/justRide.tsx` | deleted |
| `app/__tests__/justRide.test.tsx` | deleted |
| `app/(tabs)/workouts.tsx` | `app/workouts.tsx` — route `/workouts` unchanged |
| `app/(tabs)/__tests__/workouts.test.tsx` | `app/__tests__/workouts.test.tsx` |
| — | `app/(tabs)/__tests__/rideHub.test.tsx` (new) |

`app/ride.tsx`, `app/freeRide.tsx`, `app/courseRide.tsx`, `app/courses.tsx`,
`app/workout/*` and `app/course/*` are untouched.

## Components

### `app/(tabs)/_layout.tsx` (changed)

The `justRide` and `workouts` `Tabs.Screen` entries are replaced by one:

```tsx
<Tabs.Screen
  name="rideHub"
  options={{
    title: "Ride",
    tabBarIcon: ({ color }) => (
      <IconSymbol size={28} name="bicycle" color={color} />
    ),
  }}
/>
```

Final bar: **Home · Ride · History · Settings**. Home keeps
`tabBarStyle: { display: "none" }`, so the bar first appears on Ride.

### `components/ui/IconSymbol.tsx` (changed)

One entry added to `MAPPING`: `'bicycle': 'directions-bike'`. `IconSymbolName`
is derived from `MAPPING`'s keys, so nothing else changes.

### `app/_layout.tsx` (changed)

One entry added to the root `Stack`, matching its neighbours:

```tsx
<Stack.Screen name="workouts" options={{ headerShown: false }} />
```

The `Stack`'s `screenOptions` already set `headerShown: false`, but every other
route is listed explicitly and `workouts` should be too.

### `app/(tabs)/rideHub.tsx` (new)

A launcher in the HUD idiom `justRide.tsx` established: `HUD.bg` page, mono
kicker, `HUD.surface` cards with `HUD.hairline` borders.

| Region | Content |
| --- | --- |
| Header | kicker "Ride" · title "Choose your ride" |
| Status | `<TrainerStatus status={status} label={deviceLabel} />` |
| Cards | Just Ride · Workouts · Courses |

`deviceLabel` is carried over from `justRide.tsx` unchanged: `'bluetooth
unavailable'` when the platform has no BLE, otherwise the connected device name,
falling back to `'trainer'` when connected without a name and to the raw status
otherwise.

| Card | Blurb | Action |
| --- | --- | --- |
| Just Ride | No plan and no targets. | `requestRide({}, '/freeRide')` |
| Workouts | Power targets against your FTP. | `router.push('/workouts')` |
| Courses | Distance and grade. | `router.push('/courses')` |

Only Just Ride passes through `useStartRideGate`; the screen renders
`<ConnectTrainerModal visible={modalVisible} onCancel={cancel} />` for it. The
other two open browsing screens where no trainer is needed yet, and the detail
screens behind them already gate before they start a ride.

Each card is a `Pressable` with `accessibilityRole="button"` and an
`accessibilityLabel` matching its title.

There is no back affordance. The hub is a tab root.

### `app/workouts.tsx` (moved)

`app/(tabs)/workouts.tsx` moved verbatim. It reaches nothing by relative path
and its own `router.push` targets — `/workout/[id]` and `/workout/edit` — are
absolute and unaffected. Its bottom padding already clears the tab bar
(`paddingBottom: 120`, FAB at `insets.bottom + 76`); pushed over the bar as a
root route those values are merely generous, not wrong.

## Testing

- **`app/(tabs)/__tests__/rideHub.test.tsx`** — adapted from the deleted
  `justRide.test.tsx`, which already mocks `useTrainer` and `useStartRideGate`.
  Covers: the Just Ride card calls `requestRide` with `/freeRide`; the Workouts
  and Courses cards push `/workouts` and `/courses` and never touch the gate;
  the trainer status row renders the device label; `ConnectTrainerModal` is
  visible when the gate says so.
- **`app/__tests__/workouts.test.tsx`** — moved with no edits at all. Its one
  relative import is already `from "../workouts"`, which resolves to
  `app/workouts` from the new location. Assertions must stay green.

Tab bar rendering is not exercised under Jest, so one manual pass: the bar reads
Home · Ride · History · Settings, the Ride icon appears on both platforms, and
each card lands on the right screen.
