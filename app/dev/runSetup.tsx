/**
 * Dev-only run harness setup: a fixed or random seed and a time warp, then
 * Start goes through the connect gate into `/runRide` with them as route
 * params. A run started from here is never saved.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';
import { HUD, HUD_MONO } from '@/constants/hud';
import { DEV_TIME_WARPS } from '@/game/runDev';
import { useStartRideGate } from '@/hooks/useStartRideGate';
import { useTrainer } from '@/hooks/useTrainer';

type Warp = (typeof DEV_TIME_WARPS)[number];

export default function RunSetupScreen() {
  const insets = useSafeAreaInsets();
  const { mockEnabled } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();
  // Blank is a random seed, minted by the session as for any run.
  const [seedText, setSeedText] = useState('');
  const [warp, setWarp] = useState<Warp>(1);

  if (!__DEV__) {
    return (
      <View style={styles.page}>
        <Text style={styles.hint}>The run harness is a development tool.</Text>
      </View>
    );
  }

  const start = () => {
    const params: Record<string, string> = { warp: String(warp) };
    if (seedText !== '') params.seed = seedText;
    requestRide(params, '/runRide');
  };

  return (
    <View
      style={[
        styles.page,
        { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 },
      ]}
    >
      <Text style={styles.title}>Run harness</Text>
      <Text style={styles.hint}>Nothing ridden from here is saved.</Text>

      <Text style={styles.label}>Seed</Text>
      <TextInput
        value={seedText}
        onChangeText={(text) => setSeedText(text.replace(/\D/g, ''))}
        placeholder="random"
        placeholderTextColor={HUD.muted}
        keyboardType="number-pad"
        accessibilityLabel="Seed"
        style={styles.input}
      />

      <Text style={styles.label}>Time warp</Text>
      <View style={styles.segments}>
        {DEV_TIME_WARPS.map((w) => {
          const selected = w === warp;
          return (
            <Pressable
              key={w}
              onPress={() => setWarp(w)}
              accessibilityRole="button"
              accessibilityLabel={`Warp ×${w}`}
              accessibilityState={{ selected }}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {`×${w}`}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {mockEnabled ? null : (
        <Text style={styles.hint}>
          Warp above ×1 needs the simulated trainer (Settings → Devices). Without it the run
          rides at ×1.
        </Text>
      )}

      <Pressable
        onPress={start}
        accessibilityRole="button"
        accessibilityLabel="Start run"
        style={styles.startButton}
      >
        <Text style={styles.startText}>Start</Text>
      </Pressable>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 16, gap: 10 },
  title: { fontSize: 24, fontWeight: '700', color: HUD.text },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
    marginTop: 12,
  },
  hint: { fontSize: 13, color: HUD.muted },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.sunken,
    paddingHorizontal: 12,
    fontFamily: HUD_MONO,
    fontSize: 16,
    color: HUD.text,
  },
  segments: { flexDirection: 'row', gap: 8 },
  segment: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HUD.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSelected: { backgroundColor: HUD.accent, borderColor: HUD.accent },
  segmentText: { fontFamily: HUD_MONO, fontSize: 15, color: HUD.text },
  segmentTextSelected: { color: HUD.ink },
  startButton: {
    marginTop: 24,
    height: 52,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startText: { fontSize: 17, fontWeight: '700', letterSpacing: 0.5, color: HUD.ink },
});
