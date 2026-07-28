import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { loadRideOutcome } from '@/services/effortRecords';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <ThemedView style={styles.field}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <ThemedText>{value}</ThemedText>
    </ThemedView>
  );
}

export default function RideDetailScreen() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const id = typeof rideId === 'string' ? rideId : rideId?.[0];

  const { data, isLoading, isError } = useQuery({
    queryKey: ['rideOutcome', id],
    queryFn: () => loadRideOutcome(id!),
    enabled: Boolean(id),
  });

  const title = data?.workoutName?.trim() || 'Ride';

  return (
    <>
      <Stack.Screen options={{ title, headerShown: true }} />
      <ThemedView style={styles.container}>
        {isLoading ? (
          <ActivityIndicator style={styles.centered} />
        ) : isError || !data ? (
          <ThemedText style={styles.centered}>Ride not found</ThemedText>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <Field label="Name" value={data.workoutName?.trim() || '—'} />
            <Field
              label="Date"
              value={new Date(data.endedAtMs).toLocaleString()}
            />
            <Field label="End reason" value={data.endReason} />
            <Field label="FTP" value={`${data.ftpAtRide} W`} />
            <Field
              label="Total burn"
              value={`${Math.round(data.totalBurnJ)} J`}
            />
            <Field
              label="Peak burn"
              value={`${Math.round(data.peakBurnJ)} J`}
            />
            {/* A free ride has no targets, so it can never have cracked and
                its signature is a fixed sentinel — all four read as noise. */}
            {data.freeRide ? null : (
              <>
                <Field label="Cracked" value={data.cracked ? 'Yes' : 'No'} />
                <Field
                  label="Burn at crack"
                  value={
                    data.burnAtCrackJ == null
                      ? '—'
                      : `${Math.round(data.burnAtCrackJ)} J`
                  }
                />
                <Field
                  label="Crack at"
                  value={
                    data.crackAtElapsedSec == null
                      ? '—'
                      : `${data.crackAtElapsedSec}s`
                  }
                />
              </>
            )}
            <Field label="Paused" value={`${data.pausedSec}s`} />
            {data.freeRide ? null : (
              <Field label="Workout signature" value={data.workoutSignature} />
            )}
            <Field label="Ride ID" value={data.rideId} />
          </ScrollView>
        )}
      </ThemedView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  field: { backgroundColor: 'transparent', gap: 2 },
  label: { opacity: 0.6, fontSize: 13 },
  centered: { textAlign: 'center', padding: 24 },
});
