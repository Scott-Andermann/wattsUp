import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { RideDetail } from '@/components/ride/RideDetail';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useCourse } from '@/hooks/useCourseLibrary';
import { loadRideOutcome } from '@/services/effortRecords';
import { loadRideSamples } from '@/services/rideSamples';

export default function RideDetailScreen() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const id = typeof rideId === 'string' ? rideId : rideId?.[0];

  const outcome = useQuery({
    queryKey: ['rideOutcome', id],
    queryFn: () => loadRideOutcome(id!),
    enabled: Boolean(id),
  });

  // The recording is supplementary: a ride from before the sample recorder
  // existed has none, and one whose sample write failed still has an outcome.
  // Failing to load it costs the chart, never the screen.
  const samples = useQuery({
    queryKey: ['rideSamples', id],
    queryFn: () => loadRideSamples(id!),
    enabled: Boolean(id),
    retry: false,
  });

  const { course } = useCourse(outcome.data?.courseResult?.courseId ?? '');

  return (
    <>
      <Stack.Screen options={{ headerShown: true }} />
      <View style={styles.container}>
        {outcome.isLoading ? (
          <ActivityIndicator style={styles.centered} color={HUD.accent} />
        ) : outcome.isError || !outcome.data ? (
          <Text style={styles.centered}>Ride not found</Text>
        ) : (
          <RideDetail
            outcome={outcome.data}
            recording={samples.data ?? null}
            course={course}
          />
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: HUD.bg },
  centered: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.muted,
    textAlign: 'center',
    padding: 24,
  },
});
