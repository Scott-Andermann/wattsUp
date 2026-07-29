import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MockTrainerOverlay } from '@/components/devices/MockTrainerOverlay';
import { ConfirmExit } from '@/components/ride/ConfirmExit';
import { formatTime } from '@/components/ride/formatTime';
import { FreeRideSummary } from '@/components/ride/FreeRideSummary';
import { HudCard } from '@/components/ride/HudCard';
import { MetricTiles } from '@/components/ride/MetricTiles';
import { PowerRing } from '@/components/ride/PowerRing';
import { RecordingGapBanner } from '@/components/ride/RecordingGapBanner';
import { Tile } from '@/components/ride/Tile';
import { TrainerStatus } from '@/components/ride/TrainerStatus';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useFreeRideSession } from '@/hooks/useFreeRideSession';
import { useFreshTick } from '@/hooks/useFreshTick';
import { useRideBackgroundGapNotice } from '@/hooks/useRideBackgroundGapNotice';
import { useRideKeepAwake } from '@/hooks/useRideKeepAwake';
import { useTrainer } from '@/hooks/useTrainer';

/**
 * An unstructured ride. Same clock, same effort budget and same chrome as the
 * workout HUD, without the plan: no interval badge, no interval timer, no
 * progress bar, and no ERG — the ring carries intensity in its colour instead
 * of filling toward a target.
 */
const FreeRideScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const {
    supported,
    status,
    connectedDevice,
    errorMessage,
    lastTick,
    autoConnect,
    reconnect,
    releaseErg,
  } = useTrainer();

  const session = useFreeRideSession(lastTick);
  const {
    ftp,
    elapsedSec,
    avgWatts,
    matchesBurned,
    paused,
    ended,
    pause,
    resume,
    end,
  } = session;

  const connected = status === 'connected';
  const reconnectAttempted = useRef(false);

  // ERG is never enabled here, but a target left holding from an earlier
  // workout ride would keep the trainer locked — release it on the way in.
  useEffect(() => {
    autoConnect();
    releaseErg();
    return () => {
      releaseErg();
    };
  }, [autoConnect, releaseErg]);

  useEffect(() => {
    if (status === 'disconnected' && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === 'connected') {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  const { watts, cadence, speedKph } = useFreshTick(lastTick);

  useRideKeepAwake(!ended && !paused);
  const { visible: gapNoticeVisible, dismiss: dismissGapNotice } =
    useRideBackgroundGapNotice(!ended);

  const deviceLabel = !supported
    ? 'bluetooth unavailable'
    : (connectedDevice?.name ?? (connected ? 'trainer' : status));

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  if (ended) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <HudCard>
          <FreeRideSummary session={session} onDone={() => router.back()} />
        </HudCard>
      </View>
    );
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <HudCard>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => {
                Alert.alert(
                  'Back',
                  "Are you sure you want to leave the ride? You will lose any progress you've made.",
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Leave', onPress: () => router.back() },
                  ],
                );
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="chevron-back" size={18} color={HUD.muted} />
            </Pressable>
            <View>
              <Text style={styles.brand}>wattsUp</Text>
              <TrainerStatus status={status} label={deviceLabel} />
            </View>
          </View>

          <Text style={styles.title}>Just Ride</Text>

          <MockTrainerOverlay />

          {gapNoticeVisible ? (
            <RecordingGapBanner onDismiss={dismissGapNotice} />
          ) : null}

          <View style={styles.tileRow}>
            <Tile label="Total time" value={formatTime(elapsedSec)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Avg power" value={`${avgWatts}`} />
            <Tile label="Matches" value={`${matchesBurned}`} />
          </View>

          <PowerRing
            watts={watts}
            scale={{ kind: 'intensity', ftp }}
            live={connected}
          />

          <MetricTiles cadence={cadence} speedKph={speedKph} />

          {errorMessage && !connected ? (
            <Text style={styles.error}>{errorMessage}</Text>
          ) : null}

          <Pressable
            onPress={() => (paused ? resume() : pause())}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Resume ride' : 'Pause ride'}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryText}>
              {paused ? 'Resume' : 'Pause'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setExitPromptOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="End ride"
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>End ride</Text>
          </Pressable>
        </ScrollView>
      </HudCard>

      {exitPromptOpen ? (
        <ConfirmExit
          onConfirm={() => {
            setExitPromptOpen(false);
            end();
          }}
          onCancel={() => setExitPromptOpen(false)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 12,
  },
  error: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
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
  endButton: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});

export default FreeRideScreen;
