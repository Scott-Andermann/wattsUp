import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { HUD, HUD_MONO } from "@/constants/hud";
import { WARMUP_OPTIONS_MIN } from "@/game/neutralZone";
import {
  DIFFICULTY_TABLE,
  RACE_FIELD_SIZE,
  RACE_LAPS,
} from "@/game/raceFormat";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import {
  getRaceDifficulty,
  getRaceWarmupMin,
  saveRaceDifficulty,
  saveRaceWarmupMin,
} from "@/services/storage";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty } from "@/utilities/types";

const DIFFICULTIES = Object.keys(DIFFICULTY_TABLE) as RaceDifficulty[];

const DIFFICULTY_LABELS: Record<RaceDifficulty, string> = {
  easy: "Easy",
  standard: "Standard",
  hard: "Hard",
};

const warmupLabel = (minutes: number): string =>
  minutes === 0 ? "None" : `${minutes} min`;

const RaceSetupScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { modalVisible, requestRide, cancel } = useStartRideGate();
  const [difficulty, setDifficulty] = useState<RaceDifficulty>("standard");
  const [warmupMin, setWarmupMin] = useState(0);

  useEffect(() => {
    getRaceDifficulty().then((saved) => {
      if (saved) setDifficulty(saved);
    });
  }, []);

  useEffect(() => {
    getRaceWarmupMin().then((saved) => {
      if (saved !== null) setWarmupMin(saved);
    });
  }, []);

  const selectDifficulty = (next: RaceDifficulty) => {
    setDifficulty(next);
    saveRaceDifficulty(next);
  };

  const selectWarmup = (next: number) => {
    setWarmupMin(next);
    saveRaceWarmupMin(next);
  };

  const start = () => {
    const seed = Math.floor(Math.random() * 2 ** 31);
    requestRide(
      {
        trackId: THE_BLOCK.slug,
        difficulty,
        seed: String(seed),
        warmupMin: String(warmupMin),
      },
      "/raceRide",
    );
  };

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={18} color={HUD.muted} />
          </Pressable>
          <Text style={styles.kicker}>Race</Text>
        </View>

        <Text style={styles.title}>{THE_BLOCK.name}</Text>
        <Text style={styles.stats}>
          {RACE_LAPS} laps · {RACE_FIELD_SIZE} riders
        </Text>
        <Text style={styles.blurb}>{THE_BLOCK.description}</Text>

        <Text style={styles.sectionLabel}>Difficulty</Text>
        <View style={styles.difficultyRow}>
          {DIFFICULTIES.map((level) => {
            const selected = level === difficulty;
            return (
              <Pressable
                key={level}
                onPress={() => selectDifficulty(level)}
                accessibilityRole="button"
                accessibilityLabel={`Difficulty ${DIFFICULTY_LABELS[level]}`}
                style={[
                  styles.difficultyButton,
                  selected && styles.difficultySelected,
                ]}
              >
                <Text
                  style={[
                    styles.difficultyText,
                    selected && styles.difficultyTextSelected,
                  ]}
                >
                  {DIFFICULTY_LABELS[level]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>Warm-up</Text>
        <View style={styles.difficultyRow}>
          {WARMUP_OPTIONS_MIN.map((minutes) => {
            const selected = minutes === warmupMin;
            return (
              <Pressable
                key={minutes}
                onPress={() => selectWarmup(minutes)}
                accessibilityRole="button"
                accessibilityLabel={`Warm-up ${warmupLabel(minutes)}`}
                style={[
                  styles.difficultyButton,
                  selected && styles.difficultySelected,
                ]}
              >
                <Text
                  style={[
                    styles.difficultyText,
                    selected && styles.difficultyTextSelected,
                  ]}
                >
                  {warmupLabel(minutes)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.note}>
          Six laps of The Block against seven riders. Cornering is a grade
          spike, drafting is a tow. Every race opens with a 30-second neutral
          roll to the line.
        </Text>

        <Pressable
          onPress={start}
          accessibilityRole="button"
          accessibilityLabel="Start"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Start</Text>
        </Pressable>
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18 },
  scroll: { gap: 12, paddingTop: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, height: 40 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, color: HUD.text },
  stats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  blurb: { fontSize: 14, lineHeight: 21, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  difficultyRow: { flexDirection: "row", gap: 10 },
  difficultyButton: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  difficultySelected: {
    borderColor: HUD.accent,
    backgroundColor: "rgba(245,197,24,0.12)",
  },
  difficultyText: { fontSize: 15, fontWeight: "600", color: HUD.text },
  difficultyTextSelected: { color: HUD.accent },
  note: { fontSize: 12, lineHeight: 18, color: HUD.muted, marginTop: 8 },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default RaceSetupScreen;
