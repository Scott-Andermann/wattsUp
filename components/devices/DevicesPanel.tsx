import { useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { useTrainer } from '@/hooks/useTrainer';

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

export function DevicesPanel() {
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
      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Devices</ThemedText>
        <ThemedText style={styles.hint}>
          Connect trainers on iOS or Android. Bluetooth LE is not available on
          web.
        </ThemedText>
      </ThemedView>
    );
  }

  const busy = status === 'scanning' || status === 'connecting';

  return (
    <ThemedView style={styles.card}>
      <View style={styles.headerRow}>
        <ThemedText type="subtitle">Devices</ThemedText>
        <ThemedText style={styles.status}>{statusLabel(status)}</ThemedText>
      </View>

      {errorMessage ? (
        <ThemedText style={styles.error}>{errorMessage}</ThemedText>
      ) : null}

      {connectedDevice ? (
        <View style={styles.connectedBox}>
          <ThemedText style={styles.connectedName}>
            {connectedDevice.name}
          </ThemedText>
          <View style={styles.row}>
            <Pressable
              style={[styles.button, styles.secondary]}
              onPress={() => disconnect()}
            >
              <ThemedText style={styles.buttonText}>Disconnect</ThemedText>
            </Pressable>
            <Pressable
              style={[styles.button, styles.danger]}
              onPress={() => forget()}
            >
              <ThemedText style={styles.buttonText}>Forget</ThemedText>
            </Pressable>
          </View>
        </View>
      ) : (
        <ThemedText style={styles.hint}>No trainer connected</ThemedText>
      )}

      <View style={styles.row}>
        {status === 'scanning' ? (
          <Pressable
            style={[styles.button, styles.secondary]}
            onPress={stopScan}
          >
            <ThemedText style={styles.buttonText}>Stop scan</ThemedText>
          </Pressable>
        ) : (
          <Pressable
            style={[styles.button, styles.primary]}
            onPress={() => scan()}
            disabled={busy}
          >
            <ThemedText style={styles.buttonText}>Scan for trainers</ThemedText>
          </Pressable>
        )}
        {busy ? <ActivityIndicator color="#007AFF" /> : null}
      </View>

      {devices.map((device) => (
        <View key={device.id} style={styles.deviceRow}>
          <View style={styles.deviceInfo}>
            <ThemedText style={styles.deviceName}>{device.name}</ThemedText>
            <ThemedText style={styles.meta}>
              {device.rssi != null ? `${device.rssi} dBm` : 'Signal n/a'}
            </ThemedText>
          </View>
          <Pressable
            style={[styles.button, styles.primary, styles.small]}
            onPress={() => connect(device.id, device.name)}
            disabled={busy || status === 'connected'}
          >
            <ThemedText style={styles.buttonText}>Connect</ThemedText>
          </Pressable>
        </View>
      ))}

      <View style={[styles.deviceRow, styles.disabledRow]}>
        <View style={styles.deviceInfo}>
          <ThemedText style={styles.deviceName}>Heart Rate</ThemedText>
          <ThemedText style={styles.meta}>Coming soon</ThemedText>
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
    marginVertical: 12,
    paddingVertical: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  status: {
    fontSize: 13,
    color: '#888',
  },
  hint: {
    fontSize: 14,
    color: '#888',
  },
  error: {
    color: '#FF3B30',
    fontSize: 14,
  },
  connectedBox: {
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#007AFF15',
  },
  connectedName: {
    fontSize: 16,
    fontWeight: '600',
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
    borderRadius: 10,
  },
  small: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  primary: {
    backgroundColor: '#007AFF',
  },
  secondary: {
    backgroundColor: '#3A3A3C',
  },
  danger: {
    backgroundColor: '#FF3B30',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333',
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
  },
  meta: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
});
