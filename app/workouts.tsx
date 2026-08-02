import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { WorkoutCard, ZONE_LABELS } from "@/components/WorkoutCard";
import { HUD, HUD_MONO } from "@/constants/hud";
import { getUserProfile } from "@/services/firestore";
import { listUserWorkouts } from "@/services/workouts";
import type { Workout, Zone } from "@/utilities/types";
import { loadCatalog } from "@/workouts/catalog";
import { deriveMetadata } from "@/workouts/derive";
import { isGeneratedWorkout } from "@/workouts/types";
import { FILTERABLE_ZONES } from "@/workouts/zones";
import Ionicons from "@expo/vector-icons/build/Ionicons";

const DURATION_FILTERS = [
  { label: "Any", maxSec: Infinity },
  { label: "< 45m", maxSec: 2700 },
  { label: "< 1h", maxSec: 3600 },
  { label: "< 1h 30m", maxSec: 5400 },
];

type Tab = "library" | "mine";

export default function WorkoutsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("library");
  const [zone, setZone] = useState<Zone | null>(null);
  const [durationIndex, setDurationIndex] = useState(0);

  const { data: profile } = useQuery({
    queryKey: ["userProfile"],
    queryFn: getUserProfile,
  });
  const ftp = profile?.ftp || 200;

  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: loadCatalog,
    staleTime: Infinity,
  });
  const mine = useQuery({
    queryKey: ["userWorkouts"],
    queryFn: listUserWorkouts,
  });

  const source: Workout[] =
    (tab === "library" ? catalog.data : mine.data) ?? [];

  const visible = useMemo(() => {
    if (tab === "mine") return source;

    const maxSec = DURATION_FILTERS[durationIndex].maxSec;

    return source.filter((workout) => {
      // A generated workout has no segments and thus no real duration or
      // zone to filter by — it always stays visible regardless of chip state.
      if (isGeneratedWorkout(workout)) return true;

      const meta = deriveMetadata(workout, ftp);
      if (meta.totalDurationSec > maxSec) return false;
      return zone === null || meta.primaryType === zone;
    });
  }, [source, tab, zone, durationIndex, ftp]);

  const open = (workout: Workout) =>
    router.push({ pathname: "/workout/[id]", params: { id: workout.id } });

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={18} color={HUD.muted} />
        </Pressable>
        <Text style={styles.title}>Workouts</Text>
      </View>

      <View style={styles.segmented}>
        {(["library", "mine"] as Tab[]).map((value) => (
          <Pressable
            key={value}
            testID={`tab-${value}`}
            onPress={() => setTab(value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === value }}
            style={[styles.segment, tab === value && styles.segmentActive]}
          >
            <Text
              style={[
                styles.segmentText,
                tab === value && styles.segmentTextActive,
              ]}
            >
              {value === "library" ? "Library" : "My Workouts"}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === "library" ? (
        <View style={styles.filters}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {DURATION_FILTERS.map((filter, index) => (
              <Pressable
                key={filter.label}
                onPress={() => setDurationIndex(index)}
                accessibilityRole="button"
                accessibilityState={{ selected: durationIndex === index }}
                style={[
                  styles.chip,
                  durationIndex === index && styles.chipActive,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    durationIndex === index && styles.chipTextActive,
                  ]}
                >
                  {filter.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {FILTERABLE_ZONES.map((value) => (
              <Pressable
                key={value}
                testID={`zone-chip-${value}`}
                onPress={() => setZone(zone === value ? null : value)}
                accessibilityRole="button"
                accessibilityState={{ selected: zone === value }}
                style={[styles.chip, zone === value && styles.chipActive]}
              >
                <Text
                  style={[
                    styles.chipText,
                    zone === value && styles.chipTextActive,
                  ]}
                >
                  {ZONE_LABELS[value]}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        {tab === "library" ? (
          <>
            {catalog.isPending ? (
              <ActivityIndicator
                testID="workouts-spinner"
                color={HUD.accent}
                style={styles.spinner}
              />
            ) : null}

            {!catalog.isPending && visible.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  No workouts match those filters.
                </Text>
              </View>
            ) : null}
          </>
        ) : (
          <>
            {mine.isPending ? (
              <ActivityIndicator
                testID="workouts-spinner"
                color={HUD.accent}
                style={styles.spinner}
              />
            ) : null}

            {mine.isError ? (
              <Pressable
                style={styles.emptyState}
                onPress={() => mine.refetch()}
              >
                <Text style={styles.emptyText}>
                  Could not load your workouts. Tap to retry.
                </Text>
              </Pressable>
            ) : null}

            {!mine.isPending && !mine.isError && visible.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  No workouts yet. Build one, or duplicate one from the library.
                </Text>
              </View>
            ) : null}
          </>
        )}

        {visible.map((workout) => (
          <WorkoutCard
            key={workout.id}
            workout={workout}
            ftp={ftp}
            onPress={() => open(workout)}
          />
        ))}
      </ScrollView>

      <Pressable
        testID="new-workout"
        style={[styles.fab, { bottom: insets.bottom + 76 }]}
        onPress={() => router.push("/workout/edit")}
        accessibilityRole="button"
        accessibilityLabel="New workout"
      >
        <Text style={styles.fabText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
  },
  header: {
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
    marginTop: 8,
  },
  segmented: {
    flexDirection: "row",
    marginHorizontal: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    borderRadius: 12,
    overflow: "hidden",
  },
  segment: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
  },
  segmentActive: {
    backgroundColor: "rgba(245,197,24,0.12)",
  },
  segmentText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.6,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  segmentTextActive: {
    color: HUD.accent,
  },
  filters: {
    gap: 8,
    paddingTop: 12,
  },
  chipRow: {
    gap: 8,
    paddingHorizontal: 24,
  },
  chip: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: HUD.surface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  chipActive: {
    borderColor: "rgba(245,197,24,0.45)",
    backgroundColor: "rgba(245,197,24,0.10)",
  },
  chipText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  chipTextActive: {
    color: HUD.accent,
  },
  scroll: {
    flex: 1,
    marginTop: 12,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 120,
  },
  spinner: {
    marginTop: 40,
  },
  emptyState: {
    paddingVertical: 60,
    alignItems: "center",
  },
  emptyText: {
    color: HUD.muted,
    textAlign: "center",
    paddingHorizontal: 24,
  },
  fab: {
    position: "absolute",
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  fabText: {
    fontSize: 28,
    fontWeight: "700",
    color: HUD.ink,
    lineHeight: 32,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});
