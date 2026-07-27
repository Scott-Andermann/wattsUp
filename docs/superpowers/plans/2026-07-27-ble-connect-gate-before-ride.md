# BLE Connect Gate Before Ride Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Block navigation to `/ride` until a BLE trainer is connected; if not connected, show an in-screen connect modal on the launcher and auto-navigate once connected.

**Architecture:** A `useStartRideGate` hook owns pending ride params and modal visibility. Callers use `requestRide(params)` instead of `router.push('/ride')`. When disconnected, `ConnectTrainerModal` overlays the current screen with the existing `DevicesPanel`. On `status === 'connected'` while the modal is open, the hook pushes `/ride` once with the pending params.

**Tech Stack:** Expo Router, `useTrainer` / `SensorRegistry`, React Native in-screen overlay (ExitPrompt-style), Jest + `@testing-library/react-native` (`renderHook` / `render`).

**Spec:** [`docs/superpowers/specs/2026-07-27-ble-connect-gate-before-ride-design.md`](../specs/2026-07-27-ble-connect-gate-before-ride-design.md)

## Global Constraints

- Hard gate: no “continue without trainer”; Cancel only closes the modal
- Block before navigation (launcher stays put); do not gate inside `/ride`
- Reuse `DevicesPanel` inside the modal; no new Expo Router connect route
- Connection check: `useTrainer().status === 'connected'`
- Every Home path that opens `/ride` must use the gate (Start ride, Just Ride, FTP test)
- Auto-navigate on connect success with the pending params
- No mid-ride / Settings pairing behavior changes

## File Structure

| File | Responsibility |
|---|---|
| `hooks/useStartRideGate.ts` | Gate API: `requestRide` / `cancel` / `modalVisible`; auto-push when connected while open |
| `hooks/__tests__/useStartRideGate-test.ts` | Hook unit tests (mocked `useTrainer` + `useRouter`) |
| `components/devices/ConnectTrainerModal.tsx` | Dimmed overlay + title + Cancel + `DevicesPanel` |
| `components/devices/__tests__/ConnectTrainerModal-test.tsx` | Cancel invokes `onCancel` |
| `app/(tabs)/index.tsx` | Wire all `/ride` CTAs through the gate; render modal |

---

### Task 1: `useStartRideGate` hook

**Files:**
- Create: `hooks/useStartRideGate.ts`
- Create: `hooks/__tests__/useStartRideGate-test.ts`

**Interfaces:**
- Consumes: `useTrainer().status`; `useRouter().push`
- Produces:
  ```ts
  export type RideNavParams = Record<string, string>;

  export function useStartRideGate(): {
    modalVisible: boolean;
    requestRide: (params: RideNavParams) => void;
    cancel: () => void;
  };
  ```
  - `requestRide`: if `status === 'connected'`, `router.push({ pathname: '/ride', params })`; else set pending params and open modal
  - `cancel`: close modal and clear pending params (no navigate)
  - While `modalVisible` and `status === 'connected'` and pending params exist: push once, then clear modal + pending

- [ ] **Step 1: Write the failing tests**

Create `hooks/__tests__/useStartRideGate-test.ts`:

```ts
import { act, renderHook } from '@testing-library/react-native';

const mockPush = jest.fn();
let mockStatus = 'idle';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/hooks/useTrainer', () => ({
  useTrainer: () => ({ status: mockStatus }),
}));

import { useStartRideGate } from '@/hooks/useStartRideGate';

beforeEach(() => {
  mockPush.mockClear();
  mockStatus = 'idle';
});

describe('useStartRideGate', () => {
  it('opens modal and stores params when disconnected', () => {
    const { result } = renderHook(() => useStartRideGate());

    act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });

    expect(result.current.modalVisible).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('navigates immediately when already connected', () => {
    mockStatus = 'connected';
    const { result } = renderHook(() => useStartRideGate());

    act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });

    expect(result.current.modalVisible).toBe(false);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/ride',
      params: { id: '2', type: 'featured' },
    });
  });

  it('navigates once with pending params when status becomes connected while modal open', () => {
    const { result, rerender } = renderHook(() => useStartRideGate());

    act(() => {
      result.current.requestRide({ mode: 'ftpRamp' });
    });
    expect(result.current.modalVisible).toBe(true);

    mockStatus = 'connected';
    rerender();

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/ride',
      params: { mode: 'ftpRamp' },
    });
    expect(result.current.modalVisible).toBe(false);

    rerender();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('cancel closes modal and does not navigate', () => {
    const { result } = renderHook(() => useStartRideGate());

    act(() => {
      result.current.requestRide({ id: '2', type: 'featured' });
    });
    act(() => {
      result.current.cancel();
    });

    expect(result.current.modalVisible).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test -- --watchman=false --testPathPattern='useStartRideGate-test' --coverage=false
```

Expected: FAIL (module `@/hooks/useStartRideGate` not found / cannot resolve).

- [ ] **Step 3: Implement the hook**

Create `hooks/useStartRideGate.ts`:

```ts
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { useTrainer } from '@/hooks/useTrainer';

export type RideNavParams = Record<string, string>;

export function useStartRideGate() {
  const router = useRouter();
  const { status } = useTrainer();
  const [modalVisible, setModalVisible] = useState(false);
  const [pendingParams, setPendingParams] = useState<RideNavParams | null>(
    null,
  );

  const requestRide = useCallback(
    (params: RideNavParams) => {
      if (status === 'connected') {
        router.push({ pathname: '/ride', params });
        return;
      }
      setPendingParams(params);
      setModalVisible(true);
    },
    [status, router],
  );

  const cancel = useCallback(() => {
    setModalVisible(false);
    setPendingParams(null);
  }, []);

  useEffect(() => {
    if (!modalVisible || status !== 'connected' || pendingParams == null) {
      return;
    }
    const params = pendingParams;
    setModalVisible(false);
    setPendingParams(null);
    router.push({ pathname: '/ride', params });
  }, [modalVisible, status, pendingParams, router]);

  return { modalVisible, requestRide, cancel };
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test -- --watchman=false --testPathPattern='useStartRideGate-test' --coverage=false
```

Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add hooks/useStartRideGate.ts hooks/__tests__/useStartRideGate-test.ts
git commit -m "$(cat <<'EOF'
feat: add useStartRideGate for BLE connect-before-ride

EOF
)"
```

---

### Task 2: `ConnectTrainerModal`

**Files:**
- Create: `components/devices/ConnectTrainerModal.tsx`
- Create: `components/devices/__tests__/ConnectTrainerModal-test.tsx`

**Interfaces:**
- Consumes: `DevicesPanel`; HUD tokens (match `ExitPrompt` overlay feel)
- Produces:
  ```ts
  type Props = {
    visible: boolean;
    onCancel: () => void;
  };
  export function ConnectTrainerModal({ visible, onCancel }: Props): JSX.Element | null;
  ```
  When `visible` is false, return `null`. When true, absolute-fill dimmed backdrop + sheet with title “Connect your trainer”, Cancel button, and `<DevicesPanel />`.

- [ ] **Step 1: Write the failing test**

Create `components/devices/__tests__/ConnectTrainerModal-test.tsx`:

```ts
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

jest.mock('@/components/devices/DevicesPanel', () => ({
  DevicesPanel: () => {
    const { Text } = require('react-native');
    return <Text>DevicesPanel</Text>;
  },
}));

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';

describe('ConnectTrainerModal', () => {
  it('renders nothing when not visible', () => {
    const { toJSON } = render(
      <ConnectTrainerModal visible={false} onCancel={jest.fn()} />,
    );
    expect(toJSON()).toBeNull();
  });

  it('calls onCancel when Cancel is pressed', () => {
    const onCancel = jest.fn();
    render(<ConnectTrainerModal visible onCancel={onCancel} />);

    fireEvent.press(screen.getByLabelText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows connect copy and devices panel when visible', () => {
    render(<ConnectTrainerModal visible onCancel={jest.fn()} />);
    expect(screen.getByText('Connect your trainer')).toBeTruthy();
    expect(screen.getByText('DevicesPanel')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test -- --watchman=false --testPathPattern='ConnectTrainerModal-test' --coverage=false
```

Expected: FAIL (module not found).

- [ ] **Step 3: Implement the modal**

Create `components/devices/ConnectTrainerModal.tsx`:

```ts
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DevicesPanel } from '@/components/devices/DevicesPanel';
import { HUD, HUD_MONO } from '@/constants/hud';

type Props = {
  visible: boolean;
  onCancel: () => void;
};

export function ConnectTrainerModal({ visible, onCancel }: Props) {
  if (!visible) return null;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.sheet}>
        <Text style={styles.kicker}>Before you ride</Text>
        <Text style={styles.title}>Connect your trainer</Text>
        <DevicesPanel />
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          style={styles.cancel}
          hitSlop={8}
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(7,8,10,0.88)',
    justifyContent: 'center',
    paddingHorizontal: 20,
    zIndex: 50,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 20,
    gap: 12,
    maxHeight: '85%',
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  cancel: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    letterSpacing: 1.4,
    color: HUD.accent,
    textTransform: 'uppercase',
  },
});
```

If the sheet overflows on small phones, wrap `DevicesPanel` in a `ScrollView` with `style={{ flexGrow: 0 }}` — only if needed after a quick visual check; do not add unless overflow shows up.

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test -- --watchman=false --testPathPattern='ConnectTrainerModal-test' --coverage=false
```

Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add components/devices/ConnectTrainerModal.tsx components/devices/__tests__/ConnectTrainerModal-test.tsx
git commit -m "$(cat <<'EOF'
feat: add ConnectTrainerModal overlay for pairing

EOF
)"
```

---

### Task 3: Wire Home through the gate

**Files:**
- Modify: `app/(tabs)/index.tsx`

**Interfaces:**
- Consumes: `useStartRideGate` (`requestRide`, `cancel`, `modalVisible`); `ConnectTrainerModal`
- Produces: Home no longer calls `router.push('/ride', …)` directly for Start ride, Just Ride, or FTP test

- [ ] **Step 1: Replace ride navigations**

In `app/(tabs)/index.tsx`:

1. Import and use the gate:

```ts
import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';
import { useStartRideGate } from '@/hooks/useStartRideGate';

// inside HomeScreen:
const { modalVisible, requestRide, cancel } = useStartRideGate();
```

2. Replace FTP CTA:

```ts
onPress={() => requestRide({ mode: 'ftpRamp' })}
```

3. Replace Start ride CTA:

```ts
onPress={() => requestRide({ id: '2', type: 'featured' })}
```

4. Replace Just Ride CTA (same params as today):

```ts
onPress={() => requestRide({ id: '2', type: 'featured' })}
```

5. Keep `useRouter` only for non-ride pushes (Profile, History, Settings, etc.).

6. Render the modal as a sibling of `HudCard` inside the page `View` (so `absoluteFill` covers Home):

```tsx
<ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
```

Full shape of the return (only the structural change — keep existing inner Home content):

```tsx
return (
  <View style={[styles.page, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) + 56 }]}>
    <HudCard>
      {/* existing content; CTAs call requestRide */}
    </HudCard>
    <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
  </View>
);
```

- [ ] **Step 2: Typecheck**

```bash
npm run typecheck
```

Expected: no errors related to the gate / Home wiring.

- [ ] **Step 3: Run related tests**

```bash
npm test -- --watchman=false --testPathPattern='useStartRideGate-test|ConnectTrainerModal-test' --coverage=false
```

Expected: PASS.

- [ ] **Step 4: Manual smoke (device or simulator)**

1. Trainer disconnected → tap Start ride → modal opens; Home stays underneath; Cancel closes modal; no `/ride`.
2. In modal, scan + connect → app navigates to `/ride` with expected params.
3. With trainer already connected → Start ride / Just Ride / FTP go straight to `/ride` (no modal flash).
4. Settings → Devices still works unchanged.

- [ ] **Step 5: Commit**

```bash
git add app/(tabs)/index.tsx
git commit -m "$(cat <<'EOF'
feat: gate Home ride starts behind BLE connect modal

EOF
)"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|---|---|
| Block before `/ride` when disconnected | Task 1 + 3 |
| In-screen modal; stay on launcher | Task 2 + 3 |
| Auto-navigate on connect with pending params | Task 1 |
| Cancel clears; no skip path | Task 1 + 2 |
| Immediate push when already connected | Task 1 |
| Reuse `DevicesPanel` | Task 2 |
| All Home `/ride` entry points | Task 3 |
| Hook unit tests | Task 1 |
| Settings / mid-ride unchanged | (no tasks touch them) |
