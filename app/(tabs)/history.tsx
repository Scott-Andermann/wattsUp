import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { loadRideOutcomes } from '@/services/effortRecords';
import type { StoredRideOutcome } from '@/utilities/types';

function formatEndedAt(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return 'th';
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

function RideRow({
  item,
  onPress,
}: {
  item: StoredRideOutcome;
  onPress: () => void;
}) {
  const abandoned = item.endReason === 'abandoned';
  const primary = item.workoutName?.trim() || formatEndedAt(item.endedAtMs);
  const showDateSecondary = Boolean(item.workoutName?.trim());

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <ThemedView style={styles.rowText}>
        <ThemedText
          type="defaultSemiBold"
          style={abandoned ? styles.muted : undefined}
        >
          {primary}
        </ThemedText>
        <ThemedText style={[styles.secondary, abandoned && styles.muted]}>
          {showDateSecondary ? `${formatEndedAt(item.endedAtMs)} · ` : ''}
          {abandoned
            ? 'Abandoned'
            : item.raceResult
              ? `${item.raceResult.finishPosition}${ordinal(item.raceResult.finishPosition)} of ${item.raceResult.fieldSize}`
              : 'Completed'}
        </ThemedText>
      </ThemedView>
    </Pressable>
  );
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['rideOutcomes'],
    queryFn: loadRideOutcomes,
  });

  const onPressRide = useCallback(
    (rideId: string) => {
      router.push({ pathname: '/ride-detail', params: { rideId } });
    },
    [router]
  );

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <ThemedText type="title" style={styles.title}>
        History
      </ThemedText>

      {isLoading ? (
        <ActivityIndicator style={styles.centered} />
      ) : isError ? (
        <ThemedText style={styles.centered}>Could not load rides.</ThemedText>
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(item) => item.rideId}
          contentContainerStyle={
            (data?.length ?? 0) === 0 ? styles.emptyContainer : styles.listContent
          }
          ListEmptyComponent={
            <ThemedText style={styles.centered}>No rides yet</ThemedText>
          }
          refreshControl={
            <RefreshControl refreshing={isRefetching} onRefresh={refetch} />
          }
          renderItem={({ item }) => (
            <RideRow item={item} onPress={() => onPressRide(item.rideId)} />
          )}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  title: { paddingHorizontal: 16, paddingBottom: 8 },
  listContent: { paddingBottom: 100 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
  centered: { textAlign: 'center', padding: 24 },
  row: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#8884',
  },
  rowPressed: { opacity: 0.7 },
  rowText: { backgroundColor: 'transparent', gap: 4 },
  secondary: { opacity: 0.7, fontSize: 14 },
  muted: { opacity: 0.55 },
});
