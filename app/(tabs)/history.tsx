import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useCallback } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatTime } from "@/components/ride/formatTime";
import { HUD, HUD_MONO } from "@/constants/hud";
import { loadRideOutcomes } from "@/services/effortRecords";
import type { StoredRideOutcome } from "@/utilities/types";

function formatEndedAt(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function RideCard({
  item,
  onPress,
}: {
  item: StoredRideOutcome;
  onPress: () => void;
}) {
  const abandoned = item.endReason === "abandoned";
  // Every ride has a name on screen: rides committed before names existed, and
  // free rides, fall back to the generic label rather than a blank line.
  const name = item.workoutName?.trim() || "Ride";

  return (
    <Pressable
      onPress={onPress}
      testID={`ride-card-${item.rideId}`}
      accessibilityRole="button"
      accessibilityLabel={name}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.date}>{formatEndedAt(item.endedAtMs)}</Text>
        {abandoned ? <Text style={styles.badge}>Abandoned</Text> : null}
      </View>

      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>

      <View style={styles.statsRow}>
        {/* Absent on every ride recorded before the sample recorder existed. */}
        {item.distanceM === undefined ? null : (
          <>
            <Text style={styles.stat}>
              {`${(item.distanceM / 1000).toFixed(1)} km`}
            </Text>
            <View style={styles.dot} />
          </>
        )}
        <Text style={styles.stat}>{formatTime(item.elapsedSec)}</Text>
      </View>
    </Pressable>
  );
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ["rideOutcomes"],
    queryFn: loadRideOutcomes,
  });

  const onPressRide = useCallback(
    (rideId: string) => {
      router.push({ pathname: "/ride-detail", params: { rideId } });
    },
    [router]
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24 }]}>
      <Text style={styles.title}>History</Text>

      {isLoading ? (
        <ActivityIndicator style={styles.centered} color={HUD.accent} />
      ) : isError ? (
        <Text style={styles.message}>Could not load rides.</Text>
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(item) => item.rideId}
          contentContainerStyle={[
            (data?.length ?? 0) === 0 ? styles.emptyContent : styles.listContent,
            { paddingBottom: insets.bottom + 90 },
          ]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={<Text style={styles.message}>No rides yet</Text>}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor={HUD.muted}
            />
          }
          renderItem={({ item }) => (
            <RideCard item={item} onPress={() => onPressRide(item.rideId)} />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 24 },
  title: {
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -0.6,
    color: HUD.text,
    paddingBottom: 24,
  },
  listContent: { gap: 12 },
  emptyContent: { flexGrow: 1, justifyContent: "center" },
  centered: { padding: 24 },
  message: { textAlign: "center", padding: 24, color: HUD.muted, fontSize: 15 },
  card: {
    backgroundColor: HUD.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    padding: 16,
    gap: 8,
  },
  cardPressed: {
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  date: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  badge: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.over,
    textTransform: "uppercase",
  },
  name: { fontSize: 20, fontWeight: "700", letterSpacing: -0.2, color: HUD.text },
  statsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  stat: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 1.2,
    color: HUD.text,
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: "rgba(255,255,255,0.25)",
  },
});
