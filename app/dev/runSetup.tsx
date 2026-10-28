/**
 * Dev-only run harness setup: a fixed or random seed, a start room, starting
 * cards and a time warp, then Start goes through the connect gate into
 * `/runRide` with them as route params. A run started from here is never saved.
 */

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectTrainerModal } from '@/components/devices/ConnectTrainerModal';
import { HUD, HUD_MONO } from '@/constants/hud';
import { CARD_POOL, CARD_TEXT } from '@/game/runCards';
import { DEV_START_ROOMS, DEV_TIME_WARPS } from '@/game/runDev';
import { useStartRideGate } from '@/hooks/useStartRideGate';
import { useTrainer } from '@/hooks/useTrainer';
import type { RunCardId } from '@/utilities/types';

type Warp = (typeof DEV_TIME_WARPS)[number];
type StartRoom = (typeof DEV_START_ROOMS)[number];

export default function RunSetupScreen() {
  const insets = useSafeAreaInsets();
  const { mockEnabled } = useTrainer();
  const { modalVisible, requestRide, cancel } = useStartRideGate();
  // Blank is a random seed, minted by the session as for any run.
  const [seedText, setSeedText] = useState('');
  const [warp, setWarp] = useState<Warp>(1);
  const [startRoom, setStartRoom] = useState<StartRoom>(1);
  const [cards, setCards] = useState<RunCardId[]>([]);

  if (!__DEV__) {
    return (
      <View style={styles.page}>
        <Text style={styles.hint}>The run harness is a development tool.</Text>
      </View>
    );
  }

  // Copies stack, but a run holds at most one Second Wind.
  const canAdd = (id: RunCardId) => id !== 'secondWind' || !cards.includes('secondWind');

  const start = () => {
    const params: Record<string, string> = { warp: String(warp), startRoom: String(startRoom) };
    if (seedText !== '') params.seed = seedText;
    if (cards.length > 0) params.cards = cards.join(',');
    requestRide(params, '/runRide');
  };

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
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

        <Text style={styles.label}>Start room</Text>
        <View style={styles.segments}>
          {DEV_START_ROOMS.map((room) => {
            const selected = room === startRoom;
            return (
              <Pressable
                key={room}
                onPress={() => setStartRoom(room)}
                accessibilityRole="button"
                accessibilityLabel={`Start room ${room}`}
                accessibilityState={{ selected }}
                style={[styles.segment, selected && styles.segmentSelected]}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                  {String(room)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Starting cards</Text>
        <View style={styles.grid}>
          {CARD_POOL.map((id) => {
            const disabled = !canAdd(id);
            return (
              <Pressable
                key={id}
                onPress={() => setCards([...cards, id])}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`Add ${CARD_TEXT[id].name}`}
                accessibilityState={{ disabled }}
                style={[styles.chip, disabled && styles.chipDisabled]}
              >
                <Text style={styles.chipText}>{CARD_TEXT[id].name}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {cards.length === 0 ? 'None. Tap a card to add a copy.' : 'Held. Tap one to remove it.'}
        </Text>
        {cards.length === 0 ? null : (
          <View style={styles.grid}>
            {cards.map((id, i) => (
              <Pressable
                key={`${id}-${i}`}
                onPress={() => setCards(cards.filter((_, j) => j !== i))}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${CARD_TEXT[id].name}`}
                style={[styles.chip, styles.chipChosen]}
              >
                <Text style={[styles.chipText, styles.segmentTextSelected]}>
                  {CARD_TEXT[id].name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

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
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg },
  content: { paddingHorizontal: 16, gap: 10 },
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HUD.hairline,
  },
  chipDisabled: { opacity: 0.35 },
  chipChosen: { backgroundColor: HUD.accent, borderColor: HUD.accent },
  chipText: { fontSize: 14, color: HUD.text },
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
