import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { deriveMetadata } from "@/workouts/derive";
import { expandWorkout } from "@/workouts/expand";
import { isGeneratedWorkout } from "@/workouts/types";
import type { Workout } from "@/workouts/types";
import type { Zone } from "@/workouts/zones";

export const ZONE_LABELS: Record<Zone, string> = {
  recovery: "Recovery",
  endurance: "Endurance",
  tempo: "Tempo",
  sweetSpot: "Sweet Spot",
  threshold: "Threshold",
  vo2max: "VO2 Max",
  anaerobic: "Anaerobic",
};

export function formatDuration(totalSec: number): string {
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.round((totalSec % 3600) / 60);

  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

interface Props {
  workout: Workout;
  ftp: number;
  onPress: () => void;
}

export function WorkoutCard({ workout, ftp, onPress }: Props) {
  const meta = useMemo(() => deriveMetadata(workout, ftp), [workout, ftp]);
  const intervals = useMemo(() => expandWorkout(workout), [workout]);

  if (isGeneratedWorkout(workout)) {
    return (
      <Pressable
        onPress={onPress}
        testID={`workout-card-${workout.id}`}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        <Text style={styles.name} numberOfLines={1}>
          {workout.name}
        </Text>
        <Text style={styles.stat}>{workout.description}</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      testID={`workout-card-${workout.id}`}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <Text style={styles.name} numberOfLines={1}>
        {workout.name}
      </Text>

      <View style={styles.statsRow}>
        <Text style={styles.stat}>{formatDuration(meta.totalDurationSec)}</Text>
        <View style={styles.dot} />
        <Text style={styles.stat}>{ZONE_LABELS[meta.primaryType]}</Text>
        <View style={styles.dot} />
        <Text style={styles.stat} testID="workout-card-tss">
          {`${Math.round(meta.tss)} TSS`}
        </Text>
      </View>

      <WorkoutProfileChart intervals={intervals} ftp={ftp} height={56} width={300} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    marginBottom: 12,
  },
  cardPressed: {
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  name: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.2,
    color: HUD.text,
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stat: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
});

export default WorkoutCard;
