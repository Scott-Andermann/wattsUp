import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { formatDuration, ZONE_LABELS } from "@/components/WorkoutCard";
import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { useStartRideGate } from "@/hooks/useStartRideGate";
import { getUserProfile } from "@/services/firestore";
import { deleteUserWorkout } from "@/services/workouts";
import { deriveMetadata } from "@/workouts/derive";
import { expandWorkout } from "@/workouts/expand";
import { isCatalogId, resolveWorkout } from "@/workouts/resolve";
import { isGeneratedWorkout } from "@/workouts/types";

/** `useLocalSearchParams` returns `string | string[] | undefined` for any param. */
function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

export default function WorkoutDetailScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = paramId(rawId);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });
  const ftp = profile?.ftp || 200;

  const { data: workout, isPending } = useQuery({
    queryKey: ["workout", id],
    queryFn: () => resolveWorkout(id),
    enabled: Boolean(id),
  });

  const remove = useMutation({
    mutationFn: () => deleteUserWorkout(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["userWorkouts"] });
      router.back();
    },
    onError: () =>
      Alert.alert("Could not delete", "Check your connection and try again."),
  });

  const intervals = useMemo(
    () => (workout ? expandWorkout(workout) : []),
    [workout],
  );
  const meta = useMemo(
    () => (workout ? deriveMetadata(workout, ftp) : null),
    [workout, ftp],
  );

  const goBack = () => router.back();

  if (isPending) {
    return (
      <View
        style={[styles.page, styles.centered, { paddingTop: insets.top + 8 }]}
      >
        <ActivityIndicator testID="workout-detail-spinner" color={HUD.accent} />
      </View>
    );
  }

  if (!workout || !meta) {
    return (
      <View
        style={[styles.page, styles.centered, { paddingTop: insets.top + 8 }]}
      >
        <Text style={styles.emptyText}>That workout no longer exists.</Text>
        <Pressable
          testID="detail-back-notfound"
          style={styles.secondaryButton}
          onPress={goBack}
        >
          <Text style={styles.secondaryButtonText}>Back</Text>
        </Pressable>
      </View>
    );
  }

  const generated = isGeneratedWorkout(workout);
  const fromCatalog = isCatalogId(workout.id);
  const readOnly = generated || fromCatalog;

  const confirmDelete = () =>
    Alert.alert("Delete workout", `Delete "${workout.name}"?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
    ]);

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
          testID="detail-back"
        >
          <Ionicons name="chevron-back" size={22} color={HUD.muted} />
        </Pressable>
        <Text style={styles.eyebrow}>
          {readOnly ? "Library" : "My Workout"}
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <Text style={styles.title}>{workout.name}</Text>
        {workout.description ? (
          <Text style={styles.description}>{workout.description}</Text>
        ) : null}

        {generated ? null : (
          <>
            <View style={styles.chartWrap}>
              <WorkoutProfileChart
                intervals={intervals}
                ftp={ftp}
                height={140}
                width={320}
              />
            </View>

            <View style={styles.statsRow}>
              <Stat
                label="Duration"
                value={formatDuration(meta.totalDurationSec)}
              />
              <Stat label="IF" value={meta.intensityFactor.toFixed(2)} />
              <Stat label="TSS" value={String(Math.round(meta.tss))} />
              <Stat label="Type" value={ZONE_LABELS[meta.primaryType]} />
            </View>

            <View style={styles.segmentList}>
              {intervals.map((interval) => (
                <View key={interval.id} style={styles.segmentRow}>
                  <Text style={styles.segmentText}>
                    {formatDuration(interval.duration)}
                  </Text>
                  <Text style={styles.segmentText}>
                    {interval.powerEndValue === undefined
                      ? `${interval.powerValue}${interval.powerType === "percent" ? "%" : "W"}`
                      : `${interval.powerValue} → ${interval.powerEndValue}${
                          interval.powerType === "percent" ? "%" : "W"
                        }`}
                  </Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable
          testID="start-ride"
          style={styles.primaryButton}
          onPress={() =>
            requestRide(
              generated ? { mode: workout.mode as string } : { workoutId: workout.id }
            )
          }
          accessibilityRole="button"
          accessibilityLabel="Start Ride"
          hitSlop={12}
        >
          <Text style={styles.primaryButtonText}>Start Ride</Text>
        </Pressable>

        {generated ? null : fromCatalog ? (
          <Pressable
            testID="duplicate-and-edit"
            style={styles.secondaryButton}
            onPress={() =>
              router.push({
                pathname: "/workout/edit",
                params: { duplicateFrom: workout.id },
              })
            }
          >
            <Text style={styles.secondaryButtonText}>Duplicate & Edit</Text>
          </Pressable>
        ) : (
          <View style={styles.ownerActions}>
            <Pressable
              testID="edit-workout"
              style={[styles.secondaryButton, styles.halfButton]}
              onPress={() =>
                router.push({
                  pathname: "/workout/edit",
                  params: { id: workout.id },
                })
              }
            >
              <Text style={styles.secondaryButtonText}>Edit</Text>
            </Pressable>
            <Pressable
              testID="delete-workout"
              style={[styles.secondaryButton, styles.halfButton]}
              onPress={confirmDelete}
            >
              <Text style={styles.deleteButtonText}>Delete</Text>
            </Pressable>
          </View>
        )}
      </View>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
  },
  centered: {
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingHorizontal: 24,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  eyebrow: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.6,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 40,
    gap: 16,
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  description: {
    color: HUD.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  emptyText: {
    color: HUD.text,
    textAlign: "center",
    fontSize: 15,
  },
  chartWrap: {
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
  },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 16,
    padding: 16,
  },
  stat: {
    alignItems: "flex-start",
    gap: 4,
  },
  statLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  statValue: {
    fontSize: 16,
    fontWeight: "700",
    color: HUD.text,
  },
  segmentList: {
    gap: 6,
  },
  segmentRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  segmentText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.text,
  },
  actions: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 12,
  },
  primaryButton: {
    height: 52,
    borderRadius: 14,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    color: HUD.ink,
    fontSize: 16,
    fontWeight: "700",
  },
  secondaryButton: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    color: HUD.text,
    fontSize: 15,
    fontWeight: "600",
  },
  deleteButtonText: {
    color: HUD.over,
    fontSize: 15,
    fontWeight: "600",
  },
  halfButton: {
    flex: 1,
  },
  ownerActions: {
    flexDirection: "row",
    gap: 12,
  },
});
