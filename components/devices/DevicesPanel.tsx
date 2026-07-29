import { useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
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
    mockEnabled,
    scan,
    stopScan,
    connect,
    disconnect,
    forget,
    setMockEnabled,
  } = useTrainer();

  useEffect(() => {
    return () => {
      stopScan();
    };
  }, [stopScan]);

  // Dev-only. The row must be built before the unsupported-platform early
  // return below, or it would be unreachable exactly where it is most useful.
  const mockRow = __DEV__ ? (
    <View style={styles.mockRow}>
      <View style={styles.deviceInfo}>
        <Text style={styles.deviceName}>Simulated trainer</Text>
        <Text style={styles.meta}>Mocked data stream for debugging</Text>
      </View>
      <Switch
        value={mockEnabled}
        onValueChange={(value) => {
          setMockEnabled(value);
        }}
        accessibilityLabel="Simulated trainer"
        trackColor={{ false: '#3A3A3C', true: `${HUD.accent}55` }}
        thumbColor={mockEnabled ? HUD.accent : '#f4f3f4'}
      />
    </View>
  ) : null;

  if (!supported || Platform.OS === 'web') {
    return (
      <View style={styles.root}>
        {!compact ? <Text style={styles.title}>Devices</Text> : null}
        {mockRow}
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

      {mockRow}

      {errorMessage ? (
        <Text style={styles.error}>{errorMessage}</Text>
      ) : null}

      {connectedDevice ? (
        <View style={styles.connectedBox}>
          <Text style={styles.connectedName}>{connectedDevice.name}</Text>
          <View style={styles.row}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                styles.secondary,
                pressed && styles.secondaryPressed,
              ]}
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
              style={({ pressed }) => [
                styles.linkButton,
                pressed && styles.linkPressed,
              ]}
            >
              <Text style={styles.linkText}>Forget</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={styles.hint}>No trainer connected</Text>
      )}

      {mockEnabled ? null : (
        <View style={styles.row}>
          {status === 'scanning' ? (
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                styles.secondary,
                pressed && styles.secondaryPressed,
              ]}
              onPress={stopScan}
              accessibilityRole="button"
              accessibilityLabel="Stop scan"
            >
              <Text style={styles.secondaryButtonText}>Stop scan</Text>
            </Pressable>
          ) : (
            <Pressable
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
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
      )}

      {devices.map((device) => (
        <View key={device.id} style={styles.deviceRow}>
          <View style={styles.deviceInfo}>
            <Text style={styles.deviceName}>{device.name}</Text>
            <Text style={styles.meta}>
              {device.rssi != null ? `${device.rssi} dBm` : 'Signal n/a'}
            </Text>
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.connectButton,
              (busy || status === 'connected') && styles.disabled,
              pressed &&
                !(busy || status === 'connected') &&
                styles.connectButtonPressed,
            ]}
            onPress={() => connect(device.id, device.name)}
            disabled={busy || status === 'connected'}
            accessibilityRole="button"
            accessibilityLabel={`Connect ${device.name}`}
            hitSlop={8}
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
  mockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HUD.hairline,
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
  primaryButtonPressed: {
    backgroundColor: HUD.accentBright,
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
  secondaryPressed: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderColor: 'rgba(255,255,255,0.15)',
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
  linkPressed: {
    opacity: 0.7,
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
  connectButtonPressed: {
    backgroundColor: HUD.accentBright,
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
