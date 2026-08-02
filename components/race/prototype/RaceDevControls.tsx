import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";

const EXAGGERATIONS = [1, 2, 4];

function Chip({ label, onPress, active }: { label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

/** Throwaway rig. Faults on the left, the pack-spread toggle on the right. */
export function RaceDevControls({
  running,
  exaggeration,
  onToggleRunning,
  onLateTick,
  onDroppedTick,
  onJump,
  onExaggeration,
}: {
  running: boolean;
  exaggeration: number;
  onToggleRunning: () => void;
  onLateTick: () => void;
  onDroppedTick: () => void;
  onJump: () => void;
  onExaggeration: (value: number) => void;
}) {
  return (
    <View style={styles.row}>
      <Chip label={running ? "pause" : "play"} onPress={onToggleRunning} />
      <Chip label="late" onPress={onLateTick} />
      <Chip label="drop" onPress={onDroppedTick} />
      <Chip label="jump" onPress={onJump} />
      <View style={styles.spacer} />
      {EXAGGERATIONS.map((value) => (
        <Chip
          key={value}
          label={`×${value}`}
          active={exaggeration === value}
          onPress={() => onExaggeration(value)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  spacer: { flex: 1 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { borderColor: HUD.accent, backgroundColor: HUD.track },
  chipText: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  chipTextActive: { color: HUD.accent },
});
