# Ride Tab Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the **Just Ride** and **Workouts** tabs with a single **Ride** tab holding a hub that lists every ride type and hands off to each.

**Architecture:** A new tab-root screen `app/(tabs)/rideHub.tsx` renders three `Pressable` cards. Just Ride goes through `useStartRideGate` and pushes `/freeRide`; Workouts and Courses `router.push` the root browsing routes `/workouts` and `/courses`. No nested `Stack` — the hub pushes root routes exactly as Home already does, so picking a ride type hides the tab bar for the rest of the flow. The workout library moves verbatim from `app/(tabs)/workouts.tsx` to `app/workouts.tsx`; its `/workouts` href is unchanged. `app/(tabs)/justRide.tsx` is deleted, its gate wiring and `TrainerStatus` row inherited by the hub.

**Tech Stack:** Expo Router (file-based routing, `typedRoutes: true`), React Native, TypeScript, Jest + `@testing-library/react-native`.

**Spec:** `docs/superpowers/specs/2026-08-01-ride-tab-nav-design.md`

## Global Constraints

- **Branch:** work on `chore/NavUpdate` (already checked out, clean at `8bcd444`).
- **Never claim a change works without running `npm test` and `npm run typecheck` first.** Both must be green before every commit.
- **Test-driven.** Write the failing test, watch it fail, then implement. No separate red checkpoint for pure file moves (Task 2) — a move whose test suite must stay green has no red state to reach.
- **Route names are fixed:** the hub file is `rideHub.tsx` → route `/rideHub`. Do **not** rename `app/ride.tsx`; `RidePathname` in `hooks/useStartRideGate.ts` is unchanged (`'/ride' | '/freeRide' | '/courseRide'`).
- **Out of scope, do not touch:** `app/(tabs)/index.tsx` (Home keeps its Select Workout / Just Ride / Courses buttons and FTP-test CTA), `app/ride.tsx`, `app/freeRide.tsx`, `app/courseRide.tsx`, `app/courses.tsx`, `app/workout/*`, `app/course/*`, `hooks/useStartRideGate.ts`.
- **HUD idiom:** all colours from `HUD` in `constants/hud.ts`, all mono labels from `HUD_MONO`. No literal hex outside that file except the `rgba(...)` pressed-state tints already used in `app/(tabs)/index.tsx`.
- **Copy is exact.** Card titles: `Just Ride`, `Workouts`, `Courses`. Blurbs: `No plan and no targets.`, `Power targets against your FTP.`, `Distance and grade.`. Kicker: `Ride`. Title: `Choose your ride`. Tab title: `Ride`.
- **Final tab bar order:** Home · Ride · History · Settings. Home keeps `tabBarStyle: { display: "none" }`.
- **Typed routes:** `.expo/types/router.d.ts` is generated and gitignored. It regenerates when Metro next runs. `npm run typecheck` is unaffected by this change because `/workouts` and `/courses` are already valid hrefs there and no code references `/justRide` or `/rideHub` as an href.

---

## File Structure

| File | Responsibility | Task |
| --- | --- | --- |
| `app/(tabs)/rideHub.tsx` (new) | Tab-root hub: trainer status row + three ride-type cards, gate wiring for Just Ride | 1 |
| `app/(tabs)/__tests__/rideHub.test.tsx` (new) | Hub behaviour: gate vs. push per card, status label, modal visibility | 1 |
| `app/(tabs)/workouts.tsx` → `app/workouts.tsx` | Workout library, moved verbatim | 2 |
| `app/(tabs)/__tests__/workouts.test.tsx` → `app/__tests__/workouts.test.tsx` | Moved with no edits | 2 |
| `app/_layout.tsx` | Root `Stack` — one `workouts` entry added | 2 |
| `app/(tabs)/_layout.tsx` | Tab bar — `workouts` entry dropped (Task 2), `justRide` entry replaced by `rideHub` (Task 3) | 2, 3 |
| `app/(tabs)/justRide.tsx` (deleted) | — | 3 |
| `app/__tests__/justRide.test.tsx` (deleted) | — | 3 |
| `components/ui/IconSymbol.tsx` | One `MAPPING` entry: `'bicycle': 'directions-bike'` | 3 |

The three tasks are ordered so each ends with a green suite. Between Task 1 and Task 3 the tab bar carries an extra auto-registered `rideHub` tab — expo-router registers every file under `app/(tabs)/` whether or not `_layout.tsx` declares a `Tabs.Screen` for it. That interim state runs; Task 3 resolves it.

No glossary entry is added. "Hub" is a UI arrangement, not load-bearing ride vocabulary, so `CLAUDE.md`'s Glossary is untouched.

---

### Task 1: The Ride hub screen

**Files:**
- Create: `app/(tabs)/rideHub.tsx`
- Test: `app/(tabs)/__tests__/rideHub.test.tsx`

**Interfaces:**
- Consumes: `useTrainer()` from `@/hooks/useTrainer` → `{ supported: boolean; status: string; connectedDevice: { name?: string } | null }` (it returns more; only these three are read). `useStartRideGate()` from `@/hooks/useStartRideGate` → `{ modalVisible: boolean; requestRide: (params: Record<string, string>, pathname?: '/ride' | '/freeRide' | '/courseRide') => void; cancel: () => void }`. `TrainerStatus` from `@/components/ride/TrainerStatus` → props `{ status: string; label: string }`. `ConnectTrainerModal` from `@/components/devices/ConnectTrainerModal` → props `{ visible: boolean; onCancel: () => void }`.
- Produces: default export `RideHubScreen` at `app/(tabs)/rideHub.tsx`, consumed by Task 3's `<Tabs.Screen name="rideHub" />`.

- [ ] **Step 1: Write the failing test**

Create `app/(tabs)/__tests__/rideHub.test.tsx`:

```tsx
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRequestRide = jest.fn();
// Mutable so a single test can flip the gate open; jest.mock factories may only
// close over names beginning with "mock".
const mockGate = {
  modalVisible: false,
  requestRide: mockRequestRide,
  cancel: jest.fn(),
};

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => mockGate,
}));

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
  }),
}));

// The real modal renders DevicesPanel -> useTrainer -> SensorRegistry ->
// AsyncStorage, which has no native module under jest. justRide.test.tsx got
// away with importing it because it only ever passed visible={false}; this
// suite renders it open.
jest.mock("@/components/devices/ConnectTrainerModal", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return {
    ConnectTrainerModal: ({ visible }: { visible: boolean }) =>
      visible
        ? ReactModule.createElement(Text, null, "Connect your trainer")
        : null,
  };
});

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import RideHubScreen from "@/app/(tabs)/rideHub";

beforeEach(() => {
  mockPush.mockClear();
  mockRequestRide.mockClear();
  mockGate.cancel.mockClear();
  mockGate.modalVisible = false;
});

describe("RideHubScreen", () => {
  it("shows the connected trainer once, above all three cards", () => {
    const view = render(<RideHubScreen />);

    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });

  it("starts a free ride through the connect gate", () => {
    const view = render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Just Ride"));

    expect(mockRequestRide).toHaveBeenCalledWith({}, "/freeRide");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("pushes the workout library without gating", () => {
    const view = render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Workouts"));

    expect(mockPush).toHaveBeenCalledWith("/workouts");
    expect(mockRequestRide).not.toHaveBeenCalled();
  });

  it("pushes the course list without gating", () => {
    const view = render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Courses"));

    expect(mockPush).toHaveBeenCalledWith("/courses");
    expect(mockRequestRide).not.toHaveBeenCalled();
  });

  it("shows the connect modal when the gate opens it", () => {
    mockGate.modalVisible = true;

    const view = render(<RideHubScreen />);

    expect(view.getByText("Connect your trainer")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
npx jest app/\(tabs\)/__tests__/rideHub.test.tsx
```

Expected: FAIL — `Cannot find module '@/app/(tabs)/rideHub' from 'app/(tabs)/__tests__/rideHub.test.tsx'`.

- [ ] **Step 3: Write the hub screen**

Create `app/(tabs)/rideHub.tsx`:

```tsx
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD, HUD_MONO } from "@/constants/hud";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import { useTrainer } from "@/hooks/useTrainer";

/** One card per ride type. Presentational, so it stays with its only caller. */
function RideCard({
  title,
  blurb,
  onPress,
}: {
  title: string;
  blurb: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardBlurb}>{blurb}</Text>
    </Pressable>
  );
}

/**
 * The one way into every ride type. Adding a ride type is adding a card, not
 * adding a tab. Only Just Ride starts a ride from here, so only it passes
 * through the connect gate; the other two open browsing screens that gate for
 * themselves before they start anything.
 */
export default function RideHubScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { supported, status, connectedDevice } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const connected = status === "connected";
  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24 }]}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Ride</Text>
        <Text style={styles.title}>Choose your ride</Text>
        <TrainerStatus status={status} label={deviceLabel} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.cards,
          { paddingBottom: insets.bottom + 90 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <RideCard
          title="Just Ride"
          blurb="No plan and no targets."
          onPress={() => requestRide({}, "/freeRide")}
        />
        <RideCard
          title="Workouts"
          blurb="Power targets against your FTP."
          onPress={() => router.push("/workouts")}
        />
        <RideCard
          title="Courses"
          blurb="Distance and grade."
          onPress={() => router.push("/courses")}
        />
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 24,
  },
  header: {
    gap: 8,
    paddingBottom: 24,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -0.6,
    color: HUD.text,
  },
  cards: {
    gap: 12,
  },
  card: {
    gap: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 20,
    paddingVertical: 20,
  },
  cardPressed: {
    borderColor: "rgba(245,197,24,0.35)",
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: HUD.text,
  },
  cardBlurb: {
    fontSize: 14,
    lineHeight: 20,
    color: HUD.muted,
  },
});
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
npx jest app/\(tabs\)/__tests__/rideHub.test.tsx
```

Expected: PASS — 5 tests.

- [ ] **Step 5: Run the full suite and the typechecker**

```bash
npm test && npm run typecheck && npm run lint
```

Expected: all green. Nothing else references `rideHub` yet, so no existing test changes behaviour.

- [ ] **Step 6: Commit**

```bash
git add "app/(tabs)/rideHub.tsx" "app/(tabs)/__tests__/rideHub.test.tsx"
git commit -m "feat: add a Ride hub listing every ride type"
```

---

### Task 2: Move the workout library to a root route

The library becomes a pushed root screen so the hub can hand off to it the way Home already does. The file moves; its contents do not change, and its `/workouts` href does not change.

**Files:**
- Move: `app/(tabs)/workouts.tsx` → `app/workouts.tsx` (verbatim, zero edits)
- Move: `app/(tabs)/__tests__/workouts.test.tsx` → `app/__tests__/workouts.test.tsx` (verbatim, zero edits — its one relative import is already `from "../workouts"`, which resolves from the new location)
- Modify: `app/_layout.tsx` — add one `Stack.Screen`
- Modify: `app/(tabs)/_layout.tsx:57-65` — delete the `workouts` `Tabs.Screen`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: route `/workouts` served from `app/workouts.tsx` — the target of Task 1's Workouts card and of `app/(tabs)/index.tsx:98`.

- [ ] **Step 1: Move both files with git**

```bash
git mv "app/(tabs)/workouts.tsx" app/workouts.tsx
git mv "app/(tabs)/__tests__/workouts.test.tsx" app/__tests__/workouts.test.tsx
```

Do not open either file to edit it. `app/(tabs)/workouts.tsx` has no relative imports (verified: every import is a `@/` alias) and its own `router.push` targets `/workout/[id]` and `/workout/edit` are absolute.

- [ ] **Step 2: Run the moved test to confirm it is still green**

```bash
npx jest app/__tests__/workouts.test.tsx
```

Expected: PASS — 5 tests, identical to before the move. There is no red state to reach here: a verbatim move must not change behaviour, and the assertions staying green *is* the test.

- [ ] **Step 3: Register the route on the root Stack**

In `app/_layout.tsx`, add one line to the `Stack`, after the `courses` entry and before `course/[id]`:

```tsx
          <Stack.Screen name="courses" options={{ headerShown: false }} />
          <Stack.Screen name="workouts" options={{ headerShown: false }} />
          <Stack.Screen name="course/[id]" options={{ headerShown: false }} />
```

The `Stack`'s `screenOptions` already set `headerShown: false`, but every other route is listed explicitly and `workouts` should be too.

- [ ] **Step 4: Drop the workouts tab**

In `app/(tabs)/_layout.tsx`, delete this entire block:

```tsx
      <Tabs.Screen
        name="workouts"
        options={{
          title: "Workouts",
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="building.fill" color={color} />
          ),
        }}
      />
```

It must go in this task, not a later one: with the file moved out of `app/(tabs)/`, a `Tabs.Screen` named `workouts` points at a route that no longer exists there.

- [ ] **Step 5: Run the full suite, the typechecker and the linter**

```bash
npm test && npm run typecheck && npm run lint
```

Expected: all green. `app/(tabs)/index.tsx:98` still pushes `/workouts` and still resolves — the href is unchanged by the move.

- [ ] **Step 6: Commit**

```bash
git add app/workouts.tsx app/__tests__/workouts.test.tsx app/_layout.tsx "app/(tabs)/_layout.tsx"
git commit -m "refactor: move the workout library out of the tabs group"
```

---

### Task 3: Retire the Just Ride tab and label the Ride tab

**Files:**
- Delete: `app/(tabs)/justRide.tsx`
- Delete: `app/__tests__/justRide.test.tsx`
- Modify: `components/ui/IconSymbol.tsx:15-26` — one `MAPPING` entry
- Modify: `app/(tabs)/_layout.tsx` — replace the `justRide` `Tabs.Screen` with `rideHub`

**Interfaces:**
- Consumes: `RideHubScreen` at `app/(tabs)/rideHub.tsx` from Task 1; the `IconSymbol` prop type `IconSymbolName`, which is `keyof typeof MAPPING` and so gains `'bicycle'` automatically.
- Produces: the final tab bar — Home · Ride · History · Settings.

- [ ] **Step 1: Delete the Just Ride launcher and its test**

```bash
git rm "app/(tabs)/justRide.tsx" app/__tests__/justRide.test.tsx
```

Everything the launcher did now lives on the hub: its gate wiring (`requestRide({}, '/freeRide')` behind `ConnectTrainerModal`) is the Just Ride card, and its `TrainerStatus` row is the hub's status row covering all three ride types. Its two test cases are already covered by `app/(tabs)/__tests__/rideHub.test.tsx` ("shows the connected trainer once, above all three cards" and "starts a free ride through the connect gate").

- [ ] **Step 2: Run the suite to confirm nothing else depended on it**

```bash
npm test
```

Expected: PASS, with the two `JustRideScreen` cases gone from the run. If anything fails, a file still imports `app/(tabs)/justRide` — find it with `grep -rn "justRide" app components hooks` and stop; that is a blocking surprise, not something to work around.

- [ ] **Step 3: Add the bicycle icon**

In `components/ui/IconSymbol.tsx`, add one entry to `MAPPING`:

```tsx
const MAPPING = {
  'house.fill': 'home',
  'paperplane.fill': 'send',
  'chevron.left.forwardslash.chevron.right': 'code',
  'chevron.right': 'chevron-right',
  'chevron.left': 'chevron-left',
  'person.fill': 'person',
  'car.fill': 'directions-car',
  'building.fill': 'business',
  'bicycle': 'directions-bike',
  'gear': 'settings',
  'clock.fill': 'history',
} as const satisfies Record<string, MaterialIconName>;
```

`IconSymbolName` is derived from `MAPPING`'s keys, so nothing else changes. `'car.fill'` and `'building.fill'` stay — they are no longer used by the tab bar but the mapping is a general icon registry, not a tab manifest, and pruning it is outside this change.

- [ ] **Step 4: Put Ride on the tab bar**

In `app/(tabs)/_layout.tsx`, replace the `justRide` block with:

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

The file should now declare exactly four screens, in this order: `index` (title "Home", `tabBarStyle: { display: "none" }`), `rideHub` (title "Ride"), `history` (title "History"), `settings` (title "Settings").

- [ ] **Step 5: Run the full suite, the typechecker and the linter**

```bash
npm test && npm run typecheck && npm run lint
```

Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add -A "app/(tabs)" components/ui/IconSymbol.tsx
git commit -m "feat: replace the Just Ride and Workouts tabs with one Ride tab"
```

- [ ] **Step 7: Manual pass on a device or simulator**

Tab bar rendering is not exercised under Jest, so this is the only check on it. Rebuild is not required — no BLE code, native dependency or `app.json` change — so a running dev client picks this up on reload:

```bash
npx expo run:ios
```

Confirm, from a signed-in state:

1. Home shows no tab bar (it keeps `tabBarStyle: { display: "none" }`), and its **Select Workout** / **Just Ride** / **Courses** buttons still land on the workout library, the free ride gate and the course list.
2. Navigating off Home reveals a four-item bar reading **Home · Ride · History · Settings**, with a bicycle glyph on Ride.
3. On the Ride tab: the status row shows the trainer state (use Settings → Devices → simulated trainer if no hardware is present), and the three cards read Just Ride / Workouts / Courses with their blurbs.
4. **Just Ride** with no trainer connected opens the connect modal; Cancel dismisses it and stays on the hub. With the simulated trainer connected it goes straight to the free ride.
5. **Workouts** opens the library full-screen with no tab bar; its FAB and bottom padding still clear the bottom of the screen. Back returns to the hub.
6. **Courses** opens the course list full-screen with no tab bar. Back returns to the hub.

Also confirm the Ride icon renders on Android (`npx expo run:android`) — the iOS and Android paths use different glyph sources.

---

## Self-Review

**Spec coverage**

| Spec item | Task |
| --- | --- |
| New hub on a Ride tab | 1 (screen), 3 (tab entry) |
| Workout library to a root route, unchanged | 2 |
| Just Ride launcher deleted | 3 |
| `app/(tabs)/rideHub.tsx` created | 1 |
| `app/__tests__/justRide.test.tsx` deleted | 3 |
| `app/(tabs)/__tests__/rideHub.test.tsx` created | 1 |
| `_layout.tsx` (tabs) — one `rideHub` entry replacing two | 2 (drop `workouts`), 3 (swap `justRide` → `rideHub`) |
| `IconSymbol` — `'bicycle': 'directions-bike'` | 3 |
| `_layout.tsx` (root) — `workouts` Stack entry | 2 |
| Hub regions: header, status, three cards | 1 |
| `deviceLabel` carried over verbatim | 1 |
| Only Just Ride passes through the gate | 1 (asserted in three tests) |
| `Pressable` + `accessibilityRole` + `accessibilityLabel` per card | 1 |
| No back affordance | 1 (none rendered) |
| `app/workouts.tsx` moved verbatim | 2 |
| Moved test stays green with no edits | 2 |
| Manual tab-bar pass | 3 |

No spec item is unassigned. Home, the ride screens, `useStartRideGate` and `RidePathname` are untouched, as the spec's Out of Scope requires.

**Assumptions made where the spec left room**

- The hub's cards sit in a `ScrollView`. The spec fixes the regions but not the container; three cards fit on any phone today, and a fourth ride type — the whole point of the hub — would not. The `paddingBottom: insets.bottom + 90` clears the tab bar, matching the `insets.bottom + 90` the deleted launcher used for its button.
- `RideCard` is a local component in `rideHub.tsx` rather than a file under `components/`. It has one caller and no state; `app/(tabs)/index.tsx` and the old `justRide.tsx` both keep presentation of this size inline.
- `app/(tabs)/__tests__/rideHub.test.tsx` mocks `ConnectTrainerModal`. `justRide.test.tsx` imported the real one, but only ever with `visible={false}`, where it returns `null` before mounting `DevicesPanel`. Asserting the modal *is* shown requires it to render, which reaches `SensorRegistry` → AsyncStorage and has no native module under Jest.
- `'car.fill'` and `'building.fill'` stay in `MAPPING` after their tabs go. Pruning an icon registry is not what this change is for.
