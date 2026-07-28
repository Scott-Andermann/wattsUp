import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';
import { TrainerStatus } from '@/components/ride/TrainerStatus';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useStartRideGate } from '@/hooks/useStartRideGate';
import { useTrainer } from '@/hooks/useTrainer';

/**
 * The way into a free ride. A launcher rather than the ride itself: selecting a
 * tab by accident must not start recording, and the connect gate needs somewhere
 * to put its modal.
 */
const JustRideScreen = () => {
  const insets = useSafeAreaInsets();
  const { supported, status, connectedDevice } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const connected = status === 'connected';
  const deviceLabel = !supported
    ? 'bluetooth unavailable'
    : (connectedDevice?.name ?? (connected ? 'trainer' : status));

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24 }]}>
      <View style={styles.body}>
        <Text style={styles.kicker}>Free ride</Text>
        <Text style={styles.title}>Just Ride</Text>
        <Text style={styles.blurb}>
          No plan and no targets. The ring turns from blue through yellow at your
          FTP to red as you push.
        </Text>
        <TrainerStatus status={status} label={deviceLabel} />
      </View>

      <Pressable
        onPress={() => requestRide({}, '/freeRide')}
        accessibilityRole="button"
        accessibilityLabel="Start riding"
        style={[styles.primaryButton, { marginBottom: insets.bottom + 90 }]}
      >
        <Text style={styles.primaryText}>Start riding</Text>
      </Pressable>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: 12,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: HUD.text,
  },
  blurb: {
    fontSize: 15,
    lineHeight: 22,
    color: HUD.muted,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default JustRideScreen;
