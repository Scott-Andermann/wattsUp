import { Switch, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/ThemedText';
import type { useTrainer } from '@/hooks/useTrainer';

type TrainerApi = ReturnType<typeof useTrainer>;

type Props = {
  trainer: TrainerApi;
};

function chipColor(status: string): string {
  if (status === 'connected') return '#00FFA3';
  if (status === 'connecting' || status === 'scanning') return '#FFD60A';
  return '#FF3B30';
}

export function RideTrainerChrome({ trainer }: Props) {
  const {
    supported,
    status,
    connectedDevice,
    ergEnabled,
    targetWatts,
    ergError,
    errorMessage,
    reconnect,
    disconnect,
    setErgEnabled,
    setTargetWatts,
  } = trainer;

  if (!supported) {
    return null;
  }

  const label = connectedDevice?.name ?? 'No trainer';
  const connected = status === 'connected';

  return (
    <View style={styles.container}>
      <View style={styles.statusRow}>
        <View style={[styles.dot, { backgroundColor: chipColor(status) }]} />
        <ThemedText style={styles.deviceLabel} numberOfLines={1}>
          {label}
        </ThemedText>
        {connected ? (
          <Pressable onPress={() => disconnect()} hitSlop={8}>
            <ThemedText style={styles.link}>Disconnect</ThemedText>
          </Pressable>
        ) : (
          <Pressable onPress={() => reconnect()} hitSlop={8}>
            <ThemedText style={styles.link}>Reconnect</ThemedText>
          </Pressable>
        )}
      </View>

      {errorMessage && status !== 'connected' ? (
        <ThemedText style={styles.error}>{errorMessage}</ThemedText>
      ) : null}

      <View style={styles.ergRow}>
        <ThemedText style={styles.ergLabel}>ERG</ThemedText>
        <Switch
          value={ergEnabled}
          disabled={!connected}
          onValueChange={(value) => {
            setErgEnabled(value);
          }}
          trackColor={{ false: '#3A3A3C', true: '#00FFA355' }}
          thumbColor={ergEnabled ? '#00FFA3' : '#f4f3f4'}
        />
        {ergEnabled ? (
          <View style={styles.targetControls}>
            <Pressable
              style={styles.step}
              onPress={() => setTargetWatts(targetWatts - 25)}
            >
              <ThemedText style={styles.stepText}>-25</ThemedText>
            </Pressable>
            <Pressable
              style={styles.step}
              onPress={() => setTargetWatts(targetWatts - 5)}
            >
              <ThemedText style={styles.stepText}>-5</ThemedText>
            </Pressable>
            <ThemedText style={styles.targetValue}>{targetWatts} W</ThemedText>
            <Pressable
              style={styles.step}
              onPress={() => setTargetWatts(targetWatts + 5)}
            >
              <ThemedText style={styles.stepText}>+5</ThemedText>
            </Pressable>
            <Pressable
              style={styles.step}
              onPress={() => setTargetWatts(targetWatts + 25)}
            >
              <ThemedText style={styles.stepText}>+25</ThemedText>
            </Pressable>
          </View>
        ) : null}
      </View>

      {ergError ? (
        <ThemedText style={styles.error}>{ergError}</ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    marginBottom: 8,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  deviceLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  link: {
    color: '#007AFF',
    fontSize: 14,
    fontWeight: '600',
  },
  ergRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  ergLabel: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
  },
  targetControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  step: {
    backgroundColor: '#3A3A3C',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  targetValue: {
    minWidth: 64,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
  },
  error: {
    color: '#FF3B30',
    fontSize: 12,
  },
});
