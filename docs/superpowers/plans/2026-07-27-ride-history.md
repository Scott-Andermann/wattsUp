# Ride History Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a History tab that lists all `rideOutcomes` (newest first) and a detail screen for one outcome, with hard-coded `workoutName: "default ride"` on new commits.

**Architecture:** Extend `RideCommit` / `StoredRideOutcome` with optional `workoutName`. Add `loadRideOutcomes` + `loadRideOutcome` in `effortRecords`. New `(tabs)/history` FlatList + root stack `ride-detail`. No search/filter.

**Tech Stack:** Expo Router tabs/stack, TanStack Query, Firestore (`rideOutcomes`), Jest unit tests, Themed* UI.

**Spec:** [`docs/superpowers/specs/2026-07-27-ride-history-design.md`](../specs/2026-07-27-ride-history-design.md)

## Global Constraints

- All outcomes (completed + abandoned); visually distinguish status
- Hard-code `"default ride"` for new writes; no backfill
- No search/filter, delete, charts, or Home Search changes
- Tab order: Home → Just Ride → Build → History → Settings; icon `clock.fill`
- Work in `.worktrees/feat-ride-history` on branch `feat/ride-history`

## File Structure

| File | Responsibility |
|---|---|
| `game/rideCommit.ts` | `workoutName` on commit; `DEFAULT_WORKOUT_NAME` |
| `services/effortRecords.ts` | Persist name; `loadRideOutcomes` / `loadRideOutcome` |
| `services/__tests__/effortRecords-test.ts` | Loader + commit name tests; mock `orderBy` |
| `game/__tests__/rideCommit-test.ts` | Assert `workoutName` on build |
| `components/ui/IconSymbol.tsx` | Map `clock.fill` → Material `history` |
| `app/(tabs)/history.tsx` | List screen |
| `app/(tabs)/_layout.tsx` | Register History tab |
| `app/ride-detail.tsx` | Detail screen |
| `app/_layout.tsx` | Register `ride-detail` with header |

---

### Task 1: Persist `workoutName` on commit

**Files:**
- Modify: `game/rideCommit.ts`
- Modify: `services/effortRecords.ts`
- Modify: `game/__tests__/rideCommit-test.ts`
- Modify: `services/__tests__/effortRecords-test.ts`

**Interfaces:**
- Produces: `DEFAULT_WORKOUT_NAME = "default ride"`; `RideCommit.workoutName: string`; `StoredRideOutcome.workoutName?: string`; commit always writes the name

- [ ] **Step 1: Write failing tests**

In `game/__tests__/rideCommit-test.ts` add:

```ts
it("sets workoutName to the default ride label", () => {
  expect(buildRideCommit(ride(start(), 300, 300), options).workoutName).toBe("default ride");
});
```

In `services/__tests__/effortRecords-test.ts`, add `workoutName: 'default ride'` to the fixture `commit`, and extend the completed-outcome assertion:

```ts
expect(written?.data).toMatchObject({
  rideId: 'ride-1',
  workoutName: 'default ride',
  // ...existing fields
});
```

Add a dedicated test:

```ts
it('writes workoutName default ride', async () => {
  await commitRideOutcome(commit);
  const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
  expect(written?.data.workoutName).toBe('default ride');
});
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test -- --watchman=false --testPathPattern='rideCommit-test|effortRecords-test' --coverage=false
```

Expected: FAIL on missing `workoutName`.

- [ ] **Step 3: Implement**

In `game/rideCommit.ts`:

```ts
export const DEFAULT_WORKOUT_NAME = "default ride";

export interface RideCommit {
  // ...existing
  workoutName: string;
}

// in buildRideCommit return:
workoutName: DEFAULT_WORKOUT_NAME,
```

In `services/effortRecords.ts`:

```ts
export type StoredRideOutcome = RideOutcome & {
  workoutSignature: string;
  peakBurnJ: number;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  workoutName?: string;
};

// in commitRideOutcome payload:
workoutName: commit.workoutName,
```

- [ ] **Step 4: Run tests — expect PASS**

Same command as Step 2. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add game/rideCommit.ts services/effortRecords.ts game/__tests__/rideCommit-test.ts services/__tests__/effortRecords-test.ts
git commit -m "feat: persist default workoutName on ride outcomes"
```

---

### Task 2: Load ride outcomes list + by id

**Files:**
- Modify: `services/effortRecords.ts`
- Modify: `services/__tests__/effortRecords-test.ts`

**Interfaces:**
- Consumes: `StoredRideOutcome`
- Produces:
  - `loadRideOutcomes(): Promise<StoredRideOutcome[]>`
  - `loadRideOutcome(rideId: string): Promise<StoredRideOutcome | null>`

- [ ] **Step 1: Extend Firestore mock + write failing tests**

In the mock `makeCollection`, add chainable `orderBy` (same pattern as `where`):

```ts
orderBy: jest.fn(() => collection),
```

Import the new loaders. Add:

```ts
describe('loadRideOutcomes', () => {
  it('returns all outcomes from the collection', async () => {
    state.outcomeDocs = [
      {
        rideId: 'ride-new',
        workoutSignature: 'sig',
        endedAtMs: 2_000,
        ftpAtRide: 250,
        totalBurnJ: 1,
        peakBurnJ: 1,
        cracked: false,
        burnAtCrackJ: null,
        crackAtElapsedSec: null,
        pausedSec: 0,
        endReason: 'completed',
        workoutName: 'default ride',
      },
    ];
    const rows = await loadRideOutcomes();
    expect(rows).toHaveLength(1);
    expect(rows[0].rideId).toBe('ride-new');
  });
});

describe('loadRideOutcome', () => {
  it('returns null when the doc is missing', async () => {
    expect(await loadRideOutcome('missing')).toBeNull();
  });

  it('returns the stored outcome', async () => {
    docSnapshots.set('users/user-1/rideOutcomes/ride-1', {
      rideId: 'ride-1',
      workoutSignature: 'sig',
      endedAtMs: 1,
      ftpAtRide: 250,
      totalBurnJ: 1,
      peakBurnJ: 1,
      cracked: false,
      burnAtCrackJ: null,
      crackAtElapsedSec: null,
      pausedSec: 0,
      endReason: 'completed',
      workoutName: 'default ride',
    });
    const row = await loadRideOutcome('ride-1');
    expect(row?.rideId).toBe('ride-1');
    expect(row?.workoutName).toBe('default ride');
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test -- --watchman=false --testPathPattern=effortRecords-test --coverage=false
```

Expected: FAIL — loaders not exported / `orderBy` not a function until implemented (or import error).

- [ ] **Step 3: Implement loaders**

```ts
export const loadRideOutcomes = async (): Promise<StoredRideOutcome[]> => {
  const snapshot = await userDoc()
    .collection('rideOutcomes')
    .orderBy('endedAtMs', 'desc')
    .get();
  return snapshot.docs.map((doc) => doc.data() as StoredRideOutcome);
};

export const loadRideOutcome = async (
  rideId: string
): Promise<StoredRideOutcome | null> => {
  const snapshot = await userDoc().collection('rideOutcomes').doc(rideId).get();
  if (!snapshot.exists()) return null;
  return snapshot.data() as StoredRideOutcome;
};
```

- [ ] **Step 4: Run tests — expect PASS**

Same command. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add services/effortRecords.ts services/__tests__/effortRecords-test.ts
git commit -m "feat: load ride outcomes for history list and detail"
```

---

### Task 3: History tab + ride-detail screen

**Files:**
- Modify: `components/ui/IconSymbol.tsx` — add `'clock.fill': 'history'`
- Modify: `app/(tabs)/_layout.tsx` — History tab before Settings
- Create: `app/(tabs)/history.tsx`
- Create: `app/ride-detail.tsx`
- Modify: `app/_layout.tsx` — register `ride-detail` with header

**Interfaces:**
- Consumes: `loadRideOutcomes`, `loadRideOutcome`, `StoredRideOutcome`
- Produces: History tab route; `/ride-detail` with `rideId` param

- [ ] **Step 1: Icon + tab registration**

Add to `MAPPING` in `IconSymbol.tsx`:

```ts
'clock.fill': 'history',
```

In `app/(tabs)/_layout.tsx`, insert before Settings:

```tsx
<Tabs.Screen
  name="history"
  options={{
    title: 'History',
    tabBarIcon: ({ color }) => <IconSymbol size={28} name="clock.fill" color={color} />,
  }}
/>
```

- [ ] **Step 2: Implement `app/(tabs)/history.tsx`**

```tsx
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import {
  loadRideOutcomes,
  type StoredRideOutcome,
} from '@/services/effortRecords';

function formatEndedAt(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function RideRow({
  item,
  onPress,
}: {
  item: StoredRideOutcome;
  onPress: () => void;
}) {
  const abandoned = item.endReason === 'abandoned';
  const primary = item.workoutName?.trim() || formatEndedAt(item.endedAtMs);
  const showDateSecondary = Boolean(item.workoutName?.trim());

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <ThemedView style={styles.rowText}>
        <ThemedText type="defaultSemiBold" style={abandoned ? styles.muted : undefined}>
          {primary}
        </ThemedText>
        <ThemedText style={[styles.secondary, abandoned && styles.muted]}>
          {showDateSecondary ? `${formatEndedAt(item.endedAtMs)} · ` : ''}
          {abandoned ? 'Abandoned' : 'Completed'}
        </ThemedText>
      </ThemedView>
    </Pressable>
  );
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['rideOutcomes'],
    queryFn: loadRideOutcomes,
  });

  const onPressRide = useCallback(
    (rideId: string) => {
      router.push({ pathname: '/ride-detail', params: { rideId } });
    },
    [router]
  );

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <ThemedText type="title" style={styles.title}>
        History
      </ThemedText>

      {isLoading ? (
        <ActivityIndicator style={styles.centered} />
      ) : isError ? (
        <ThemedText style={styles.centered}>Could not load rides.</ThemedText>
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(item) => item.rideId}
          contentContainerStyle={
            (data?.length ?? 0) === 0 ? styles.emptyContainer : styles.listContent
          }
          ListEmptyComponent={
            <ThemedText style={styles.centered}>No rides yet</ThemedText>
          }
          refreshControl={
            <RefreshControl refreshing={isRefetching} onRefresh={refetch} />
          }
          renderItem={({ item }) => (
            <RideRow item={item} onPress={() => onPressRide(item.rideId)} />
          )}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  title: { paddingHorizontal: 16, paddingBottom: 8 },
  listContent: { paddingBottom: 100 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  centered: { textAlign: 'center', padding: 24 },
  row: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8884',
  },
  rowPressed: { opacity: 0.7 },
  rowText: { backgroundColor: 'transparent', gap: 4 },
  secondary: { opacity: 0.7, fontSize: 14 },
  muted: { opacity: 0.55 },
});
```

- [ ] **Step 3: Implement `app/ride-detail.tsx` + root layout**

```tsx
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { loadRideOutcome } from '@/services/effortRecords';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <ThemedView style={styles.field}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <ThemedText>{value}</ThemedText>
    </ThemedView>
  );
}

export default function RideDetailScreen() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const id = typeof rideId === 'string' ? rideId : rideId?.[0];

  const { data, isLoading, isError } = useQuery({
    queryKey: ['rideOutcome', id],
    queryFn: () => loadRideOutcome(id!),
    enabled: Boolean(id),
  });

  const title = data?.workoutName?.trim() || 'Ride';

  return (
    <>
      <Stack.Screen options={{ title, headerShown: true }} />
      <ThemedView style={styles.container}>
        {isLoading ? (
          <ActivityIndicator style={styles.centered} />
        ) : isError || !data ? (
          <ThemedText style={styles.centered}>Ride not found</ThemedText>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <Field label="Name" value={data.workoutName?.trim() || '—'} />
            <Field label="Date" value={new Date(data.endedAtMs).toLocaleString()} />
            <Field label="End reason" value={data.endReason} />
            <Field label="FTP" value={`${data.ftpAtRide} W`} />
            <Field label="Total burn" value={`${Math.round(data.totalBurnJ)} J`} />
            <Field label="Peak burn" value={`${Math.round(data.peakBurnJ)} J`} />
            <Field label="Cracked" value={data.cracked ? 'Yes' : 'No'} />
            <Field
              label="Burn at crack"
              value={data.burnAtCrackJ == null ? '—' : `${Math.round(data.burnAtCrackJ)} J`}
            />
            <Field
              label="Crack at"
              value={
                data.crackAtElapsedSec == null ? '—' : `${data.crackAtElapsedSec}s`
              }
            />
            <Field label="Paused" value={`${data.pausedSec}s`} />
            <Field label="Workout signature" value={data.workoutSignature} />
            <Field label="Ride ID" value={data.rideId} />
          </ScrollView>
        )}
      </ThemedView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  field: { backgroundColor: 'transparent', gap: 2 },
  label: { opacity: 0.6, fontSize: 13 },
  centered: { textAlign: 'center', padding: 24 },
});
```

In `app/_layout.tsx` Stack, add (alongside `search` / `ride`):

```tsx
<Stack.Screen
  name="ride-detail"
  options={{
    headerShown: true,
    headerTitle: 'Ride',
    headerBackTitle: 'Back',
  }}
/>
```

- [ ] **Step 4: Typecheck + targeted tests**

```bash
npm run typecheck
npm test -- --watchman=false --testPathPattern='rideCommit-test|effortRecords-test' --coverage=false
```

Expected: typecheck clean; tests PASS.

- [ ] **Step 5: Commit**

```bash
git add components/ui/IconSymbol.tsx app/(tabs)/_layout.tsx app/(tabs)/history.tsx app/ride-detail.tsx app/_layout.tsx
git commit -m "feat: add History tab and ride detail screen"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|---|---|
| History tab before Settings, `clock.fill` | 3 |
| List all outcomes, newest first | 2 + 3 |
| Completed vs Abandoned badge / muted | 3 |
| Detail full fields + not found | 3 |
| `workoutName` hard-coded default | 1 |
| Fallback label when name missing | 3 |
| Loaders + tests | 1–2 |
| No search / no Home Search changes | (omitted by design) |
