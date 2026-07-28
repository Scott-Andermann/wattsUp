import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatTime } from '@/components/ride/formatTime';
import { Stat } from '@/components/ride/SummaryStats';
import { HUD, HUD_MONO } from '@/constants/hud';
import type { FreeRideSession } from '@/hooks/useFreeRideSession';

type Props = {
  session: FreeRideSession;
  onDone: () => void;
};

/**
 * What a free ride came to. Deliberately shorter than `RideSummary`: with no
 * plan there is no verdict to render, no on-target percentage to compute and no
 * effort set to have set a record.
 */
export function FreeRideSummary({ session, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const {
    elapsedSec,
    pausedSec,
    avgWatts,
    maxWatts,
    matchesBurned,
    commitStatus,
    commitError,
    retryCommit,
  } = session;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insets.bottom + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <Text style={styles.kicker}>Ride complete</Text>
        <Text style={styles.title}>Just Ride</Text>
      </View>

      <View style={styles.grid}>
        <Stat label="Total time" value={formatTime(elapsedSec)} />
        <Stat label="Avg power" value={`${avgWatts}`} unit="W" />
        <Stat label="Max power" value={`${maxWatts}`} unit="W" />
        <Stat label="Matches" value={`${matchesBurned}`} />
      </View>

      {pausedSec >= 1 ? (
        <Text style={styles.note}>{formatTime(pausedSec)} paused</Text>
      ) : null}

      <View style={styles.footer}>
        <SaveStatus
          status={commitStatus}
          error={commitError}
          onRetry={retryCommit}
        />
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          accessibilityLabel="Done"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Done</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function SaveStatus({
  status,
  error,
  onRetry,
}: {
  status: FreeRideSession['commitStatus'];
  error: string | null;
  onRetry: () => void;
}) {
  if (status === 'saved') {
    return <Text style={styles.note}>Saved to your records</Text>;
  }
  if (status === 'error') {
    return (
      <View style={styles.errorRow}>
        <Text style={styles.error} numberOfLines={2}>
          {error ?? 'Could not save this ride'}
        </Text>
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry saving this ride"
          hitSlop={8}
        >
          <Text style={styles.retry}>Retry</Text>
        </Pressable>
      </View>
    );
  }
  return <Text style={styles.note}>Saving…</Text>;
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 24,
    gap: 18,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  note: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
  footer: {
    gap: 12,
    marginTop: 4,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  error: {
    flex: 1,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  retry: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.accent,
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});
