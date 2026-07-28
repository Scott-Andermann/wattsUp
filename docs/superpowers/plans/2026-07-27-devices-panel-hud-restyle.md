# DevicesPanel HUD Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle `DevicesPanel` and Settings to match the home / `/ride` HUD language, and embed the same panel compactly in `ConnectTrainerModal`.

**Architecture:** One shared `DevicesPanel` uses `HUD` / `HUD_MONO` with ride-like tiles, status dots, and yellow CTAs. An optional `compact` prop omits the panel title for the modal. Settings becomes a devices-first `HudCard` page; the modal only passes `compact`.

**Tech Stack:** React Native, Expo Router, `HUD` / `HUD_MONO` / `HudCard`, `useTrainer`, Jest + `@testing-library/react-native`.

**Spec:** [`docs/superpowers/specs/2026-07-27-devices-panel-hud-restyle-design.md`](../specs/2026-07-27-devices-panel-hud-restyle-design.md)

## Global Constraints

- Visual system: existing `HUD` / `HUD_MONO` from `constants/hud.ts` — no `#007AFF`, no `ThemedText` / `ThemedView` in touched files
- Status colors match ride: connected → `#4ADE80`; scanning/connecting → `HUD.accent`; else → `HUD.over`
- Destructive actions (Forget, Sign Out): muted mono text links, not red blocks
- No `useTrainer` behavior changes
- No new HUD primitive library
- No Profile screen restyle; no modal copy/flow changes beyond `compact`
- Dual use: one panel; Settings uses full header; modal uses `compact`

## File Structure

| File | Responsibility |
|---|---|
| `components/devices/DevicesPanel.tsx` | HUD restyle + optional `compact` |
| `components/devices/__tests__/DevicesPanel-test.tsx` | Compact title, status, scan/connect actions |
| `components/devices/ConnectTrainerModal.tsx` | Pass `compact` to `DevicesPanel` |
| `app/(tabs)/settings.tsx` | Devices-first HudCard Settings page |

---

### Task 1: Restyle `DevicesPanel` with `compact`

**Files:**
- Create: `components/devices/__tests__/DevicesPanel-test.tsx`
- Modify: `components/devices/DevicesPanel.tsx`

**Interfaces:**
- Consumes: `useTrainer()` (existing API unchanged)
- Produces:
  ```ts
  export type DevicesPanelProps = {
    /** When true, omit the "Devices" title (parent already provides context). */
    compact?: boolean;
  };

  export function DevicesPanel({ compact = false }: DevicesPanelProps): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests**

Create `components/devices/__tests__/DevicesPanel-test.tsx`:

```tsx
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

const mockScan = jest.fn();
const mockStopScan = jest.fn();
const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockForget = jest.fn();

let mockTrainer: Record<string, unknown> = {};

jest.mock('@/hooks/useTrainer', () => ({
  useTrainer: () => mockTrainer,
}));

import { DevicesPanel } from '@/components/devices/DevicesPanel';

function baseTrainer(overrides: Record<string, unknown> = {}) {
  return {
    supported: true,
    status: 'idle',
    errorMessage: undefined,
    devices: [],
    connectedDevice: null,
    scan: mockScan,
    stopScan: mockStopScan,
    connect: mockConnect,
    disconnect: mockDisconnect,
    forget: mockForget,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTrainer = baseTrainer();
});

describe('DevicesPanel', () => {
  it('shows Devices title by default', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Devices')).toBeTruthy();
  });

  it('hides Devices title when compact', async () => {
    const view = await render(<DevicesPanel compact />);
    expect(view.queryByText('Devices')).toBeNull();
  });

  it('shows disconnected empty state and scan CTA', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('No trainer connected')).toBeTruthy();
    expect(view.getByText('Scan for trainers')).toBeTruthy();
  });

  it('calls scan when Scan for trainers is pressed', async () => {
    const view = await render(<DevicesPanel />);
    fireEvent.press(view.getByText('Scan for trainers'));
    expect(mockScan).toHaveBeenCalledTimes(1);
  });

  it('shows Stop scan while scanning and calls stopScan', async () => {
    mockTrainer = baseTrainer({ status: 'scanning' });
    const view = await render(<DevicesPanel />);
    fireEvent.press(view.getByText('Stop scan'));
    expect(mockStopScan).toHaveBeenCalledTimes(1);
  });

  it('shows connected device and disconnect/forget actions', async () => {
    mockTrainer = baseTrainer({
      status: 'connected',
      connectedDevice: { id: 'abc', name: 'Kickr Core' },
    });
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Kickr Core')).toBeTruthy();

    fireEvent.press(view.getByText('Disconnect'));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);

    fireEvent.press(view.getByText('Forget'));
    expect(mockForget).toHaveBeenCalledTimes(1);
  });

  it('lists scanned devices and connects on press', async () => {
    mockTrainer = baseTrainer({
      devices: [{ id: 'd1', name: 'Neo 2T', rssi: -60 }],
    });
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Neo 2T')).toBeTruthy();
    fireEvent.press(view.getByText('Connect'));
    expect(mockConnect).toHaveBeenCalledWith('d1', 'Neo 2T');
  });

  it('shows Heart Rate coming soon placeholder', async () => {
    const view = await render(<DevicesPanel />);
    expect(view.getByText('Heart Rate')).toBeTruthy();
    expect(view.getByText('Coming soon')).toBeTruthy();
  });

  it('shows unsupported copy when BLE is not supported', async () => {
    mockTrainer = baseTrainer({ supported: false });
    const view = await render(<DevicesPanel />);
    expect(
      view.getByText(/Bluetooth LE is not available on/),
    ).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --watchman=false components/devices/__tests__/DevicesPanel-test.tsx`

Expected: FAIL (missing export shape / old UI copy / no `compact` support — exact message may vary).

- [ ] **Step 3: Implement HUD `DevicesPanel`**

Replace `components/devices/DevicesPanel.tsx` with:

```tsx
import { useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';
import { useTrainer } from '@/hooks/useTrainer';

export type DevicesPanelProps = {
  /** When true, omit the "Devices" title (parent already provides context). */
  compact?: boolean;
};

function statusLabel(status: string): string {
  switch (status) {
    case 'scanning':
      return 'Scanning…';
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return 'Connected';
    case 'disconnected':
      return 'Disconnected';
    case 'bluetoothOff':
      return 'Bluetooth off';
    case 'permissionDenied':
      return 'Permission denied';
    case 'error':
      return 'Error';
    default:
      return 'Idle';
  }
}

function statusColor(status: string): string {
  if (status === 'connected') return '#4ADE80';
  if (status === 'connecting' || status === 'scanning') return HUD.accent;
  return HUD.over;
}

export function DevicesPanel({ compact = false }: DevicesPanelProps) {
  const {
    supported,
    status,
    errorMessage,
    devices,
    connectedDevice,
    scan,
    stopScan,
    connect,
    disconnect,
    forget,
  } = useTrainer();

  useEffect(() => {
    return () => {
      stopScan();
    };
  }, [stopScan]);

  if (!supported || Platform.OS === 'web') {
    return (
      <View style={styles.root}>
        {!compact ? <Text style={styles.title}>Devices</Text> : null}
        <Text style={styles.hint}>
          Connect trainers on iOS or Android. Bluetooth LE is not available on
          web.
        </Text>
      </View>
    );
  }

  const busy = status === 'scanning' || status === 'connecting';

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        {!compact ? <Text style={styles.title}>Devices</Text> : <View />}
        <View style={styles.statusRow}>
          <View
            style={[styles.dot, { backgroundColor: statusColor(status) }]}
          />
          <Text style={styles.status}>{statusLabel(status)}</Text>
        </View>
      </View>

      {errorMessage ? (
        <Text style={styles.error}>{errorMessage}</Text>
      ) : null}

      {connectedDevice ? (
        <View style={styles.connectedBox}>
          <Text style={styles.connectedName}>{connectedDevice.name}</Text>
          <View style={styles.row}>
            <Pressable
              style={[styles.button, styles.secondary]}
              onPress={() => disconnect()}
              accessibilityRole="button"
              accessibilityLabel="Disconnect"
            >
              <Text style={styles.secondaryButtonText}>Disconnect</Text>
            </Pressable>
            <Pressable
              onPress={() => forget()}
              accessibilityRole="button"
              accessibilityLabel="Forget"
              hitSlop={8}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Forget</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={styles.hint}>No trainer connected</Text>
      )}

      <View style={styles.row}>
        {status === 'scanning' ? (
          <Pressable
            style={[styles.primaryButton, styles.secondary]}
            onPress={stopScan}
            accessibilityRole="button"
            accessibilityLabel="Stop scan"
          >
            <Text style={styles.secondaryButtonText}>Stop scan</Text>
          </Pressable>
        ) : (
          <Pressable
            style={styles.primaryButton}
            onPress={() => scan()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Scan for trainers"
          >
            <Text style={styles.primaryButtonText}>Scan for trainers</Text>
          </Pressable>
        )}
        {busy ? <ActivityIndicator color={HUD.accent} /> : null}
      </View>

      {devices.map((device) => (
        <View key={device.id} style={styles.deviceRow}>
          <View style={styles.deviceInfo}>
            <Text style={styles.deviceName}>{device.name}</Text>
            <Text style={styles.meta}>
              {device.rssi != null ? `${device.rssi} dBm` : 'Signal n/a'}
            </Text>
          </View>
          <Pressable
            style={[styles.connectButton, (busy || status === 'connected') && styles.disabled]}
            onPress={() => connect(device.id, device.name)}
            disabled={busy || status === 'connected'}
            accessibilityRole="button"
            accessibilityLabel={`Connect ${device.name}`}
          >
            <Text style={styles.connectButtonText}>Connect</Text>
          </Pressable>
        </View>
      ))}

      <View style={[styles.deviceRow, styles.disabledRow]}>
        <View style={styles.deviceInfo}>
          <Text style={styles.deviceName}>Heart Rate</Text>
          <Text style={styles.meta}>Coming soon</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: HUD.text,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  status: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.6,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  hint: {
    fontSize: 14,
    lineHeight: 20,
    color: HUD.muted,
  },
  error: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  connectedBox: {
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
  },
  connectedName: {
    fontSize: 16,
    fontWeight: '600',
    color: HUD.text,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  button: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  primaryButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: HUD.ink,
  },
  secondary: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  secondaryButtonText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    letterSpacing: 1.4,
    color: HUD.text,
    textTransform: 'uppercase',
  },
  linkButton: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  linkText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.6,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  connectButton: {
    borderRadius: 999,
    backgroundColor: HUD.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  connectButtonText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: HUD.ink,
    textTransform: 'uppercase',
  },
  disabled: {
    opacity: 0.35,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HUD.hairline,
  },
  disabledRow: {
    opacity: 0.45,
  },
  deviceInfo: {
    flex: 1,
    paddingRight: 12,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: '500',
    color: HUD.text,
  },
  meta: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.2,
    color: HUD.muted,
    marginTop: 2,
    textTransform: 'uppercase',
  },
});
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --watchman=false components/devices/__tests__/DevicesPanel-test.tsx`

Expected: PASS (all cases green).

- [ ] **Step 5: Commit**

```bash
git add components/devices/DevicesPanel.tsx components/devices/__tests__/DevicesPanel-test.tsx
git commit -m "$(cat <<'EOF'
feat: restyle DevicesPanel to match HUD home and ride

EOF
)"
```

---

### Task 2: Pass `compact` from `ConnectTrainerModal`

**Files:**
- Modify: `components/devices/ConnectTrainerModal.tsx`
- Modify: `components/devices/__tests__/ConnectTrainerModal-test.tsx` (only if needed)

**Interfaces:**
- Consumes: `DevicesPanel` with `compact?: boolean` from Task 1
- Produces: modal renders `<DevicesPanel compact />`

- [ ] **Step 1: Write / update the failing assertion**

Update the DevicesPanel mock in `components/devices/__tests__/ConnectTrainerModal-test.tsx` so it surfaces the `compact` prop, and assert the modal passes it:

```tsx
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

jest.mock('@/components/devices/DevicesPanel', () => ({
  DevicesPanel: ({ compact }: { compact?: boolean }) => {
    const { Text } = require('react-native');
    return <Text>{compact ? 'DevicesPanelCompact' : 'DevicesPanel'}</Text>;
  },
}));

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';

describe('ConnectTrainerModal', () => {
  it('renders nothing when not visible', async () => {
    const view = await render(
      <ConnectTrainerModal visible={false} onCancel={jest.fn()} />,
    );
    expect(view.toJSON()).toBeNull();
  });

  it('calls onCancel when Cancel is pressed', async () => {
    const onCancel = jest.fn();
    const view = await render(<ConnectTrainerModal visible onCancel={onCancel} />);

    fireEvent.press(view.getByLabelText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows connect copy and compact devices panel when visible', async () => {
    const view = await render(<ConnectTrainerModal visible onCancel={jest.fn()} />);
    expect(view.getByText('Connect your trainer')).toBeTruthy();
    expect(view.getByText('DevicesPanelCompact')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --watchman=false components/devices/__tests__/ConnectTrainerModal-test.tsx`

Expected: FAIL on `DevicesPanelCompact` (still renders non-compact mock label).

- [ ] **Step 3: Pass `compact`**

In `components/devices/ConnectTrainerModal.tsx`, change the embed from:

```tsx
<DevicesPanel />
```

to:

```tsx
<DevicesPanel compact />
```

Leave backdrop, sheet, kicker, title, and Cancel styles unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --watchman=false components/devices/__tests__/ConnectTrainerModal-test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/devices/ConnectTrainerModal.tsx components/devices/__tests__/ConnectTrainerModal-test.tsx
git commit -m "$(cat <<'EOF'
fix: embed compact DevicesPanel in connect trainer modal

EOF
)"
```

---

### Task 3: Devices-first HUD Settings screen

**Files:**
- Modify: `app/(tabs)/settings.tsx`

**Interfaces:**
- Consumes: `DevicesPanel` (default, non-compact), `HudCard`, `HUD` / `HUD_MONO`, `useSafeAreaInsets`, existing `signOut(getAuth())` + `/profile` navigation
- Produces: Settings page with kicker “Settings”, title “Your gear”, primary `DevicesPanel`, Profile pill, Sign Out mono link

- [ ] **Step 1: Replace Settings screen implementation**

Replace `app/(tabs)/settings.tsx` with:

```tsx
import { getAuth, signOut } from '@react-native-firebase/auth';
import { useRouter } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DevicesPanel } from '@/components/devices/DevicesPanel';
import { HudCard } from '@/components/ride/HudCard';
import { HUD, HUD_MONO } from '@/constants/hud';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.page,
        {
          paddingTop: insets.top + 8,
          paddingBottom: Math.max(insets.bottom, 12) + 56,
        },
      ]}
    >
      <HudCard>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Text style={styles.kicker}>Settings</Text>
            <Text style={styles.title}>Your gear</Text>
          </View>

          <DevicesPanel />

          <Pressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Profile"
            style={({ pressed }) => [
              styles.profilePill,
              pressed && styles.profilePillPressed,
            ]}
          >
            <Text style={styles.profilePillText}>Profile</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              signOut(getAuth()).catch((err) =>
                Alert.alert('Error', err.message),
              );
            }}
            accessibilityRole="button"
            accessibilityLabel="Sign Out"
            style={styles.signOut}
            hitSlop={8}
          >
            <Text style={styles.signOutText}>Sign Out</Text>
          </Pressable>
        </ScrollView>
      </HudCard>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 24,
    gap: 20,
  },
  header: {
    gap: 4,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  profilePill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  profilePillPressed: {
    borderColor: 'rgba(245,197,24,0.35)',
  },
  profilePillText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  signOut: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  signOutText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`

Expected: PASS (no errors in `settings.tsx` / devices files).

- [ ] **Step 3: Run related tests**

Run: `npm test -- --watchman=false components/devices/__tests__/DevicesPanel-test.tsx components/devices/__tests__/ConnectTrainerModal-test.tsx`

Expected: PASS.

- [ ] **Step 4: Manual smoke checklist**

On device/simulator:
1. Open Settings — dark HudCard, “Your gear”, Devices panel with status dot, yellow Scan CTA
2. Profile pill opens `/profile`
3. Sign Out still signs out (error Alert on failure only)
4. From Home, trigger connect modal — no duplicate “Devices” title; scan/connect still works
5. Confirm no blue `#007AFF` chrome remains on these surfaces

- [ ] **Step 5: Commit**

```bash
git add app/(tabs)/settings.tsx
git commit -m "$(cat <<'EOF'
feat: restyle Settings as devices-first HUD page

EOF
)"
```

---

## Self-Review

| Spec requirement | Task |
|---|---|
| HUD visual language / no Themed*/blue | Task 1 + 3 |
| Status dot colors match ride | Task 1 (`statusColor`) |
| Connected tile + Forget as mono link | Task 1 |
| Yellow primary Scan CTA | Task 1 |
| Device rows + HR coming soon | Task 1 |
| `compact` omits Devices title | Task 1 + 2 |
| Modal passes `compact` only | Task 2 |
| Settings HudCard devices-first (“Your gear”) | Task 3 |
| Profile pill + Sign Out mono link | Task 3 |
| No useTrainer behavior change | All tasks (presentation only) |
