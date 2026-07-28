import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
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

import { ExitPrompt } from "@/components/ride/ExitPrompt";
import { FlavorToast } from "@/components/ride/FlavorToast";
import { formatTime } from "@/components/ride/formatTime";
import { HudCard } from "@/components/ride/HudCard";
import { PowerRing } from "@/components/ride/PowerRing";
import { RideSummary } from "@/components/ride/RideSummary";
import { HUD, HUD_MONO } from "@/constants/hud";
import { SAMPLE_STALE_MS } from "@/game/rideClock";
import { useFlavorToast } from "@/hooks/useFlavorToast";
import { useRideBackgroundGapNotice } from "@/hooks/useRideBackgroundGapNotice";
import { useRideKeepAwake } from "@/hooks/useRideKeepAwake";
import { useRideSession, type RideMode } from "@/hooks/useRideSession";
import { useTrainer } from "@/hooks/useTrainer";
import { loadRideIntervals } from "@/workouts/handoff";
import type { RideInterval } from "@/workouts/types";

const TARGET_STEP_WATTS = 5;

/** Coarse zone name for the power currently being held, relative to FTP. */
function zoneLabel(watts: number, ftp: number): string {
  const pct = watts / Math.max(ftp, 1);
  if (pct < 0.55) return "Endurance";
  if (pct < 0.75) return "Tempo";
  if (pct < 0.9) return "Threshold";
  if (pct < 1.05) return "VO2";
  return "Anaerobic";
}

function statusColor(status: string): string {
  if (status === "connected") return "#4ADE80";
  if (status === "connecting" || status === "scanning") return HUD.accent;
  return HUD.over;
}

function resolveMode(raw: string | string[] | undefined): RideMode {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "ftpRamp" ? "ftpRamp" : "standard";
}

/** `useLocalSearchParams` returns `string | string[] | undefined` for any param. */
function resolveWorkoutId(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Resolves params and loads the picked workout's intervals, then hands off to
 * the running session only once they have arrived.
 *
 * `useRideSession` seeds its ride reducer from a lazy `useReducer` initializer,
 * which React runs exactly once at mount — so mounting the session before an
 * async `loadRideIntervals` resolves would freeze the ride on `DEFAULT_WORKOUT`
 * even after the real intervals load. Rendering `RideSession` only once the
 * query has settled guarantees it always mounts with its final intervals.
 */
const RideScreen = () => {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string; workoutId?: string }>();
  const mode = resolveMode(params.mode);
  const isFtpRamp = mode === "ftpRamp";
  const workoutId = resolveWorkoutId(params.workoutId);

  const {
    data: loadedIntervals,
    isPending,
    isError,
  } = useQuery({
    queryKey: ["rideIntervals", workoutId],
    queryFn: () => loadRideIntervals(workoutId as string),
    // ftpRamp ignores `intervals` entirely, so fetching for it would be wasted.
    enabled: Boolean(workoutId) && !isFtpRamp,
  });

  useEffect(() => {
    if (isError) {
      Alert.alert(
        "Couldn't load that workout",
        "Starting the ride with the default plan instead.",
      );
    }
  }, [isError]);

  const waitingForWorkout = Boolean(workoutId) && !isFtpRamp && isPending;

  if (waitingForWorkout) {
    return (
      <View
        style={[styles.page, styles.centered, { paddingTop: insets.top + 8 }]}
      >
        <ActivityIndicator testID="ride-loading-spinner" color={HUD.accent} />
      </View>
    );
  }

  return (
    <RideSession
      mode={mode}
      isFtpRamp={isFtpRamp}
      intervals={loadedIntervals ?? undefined}
    />
  );
};

type RideSessionProps = {
  mode: RideMode;
  isFtpRamp: boolean;
  intervals: RideInterval[] | undefined;
};

const RideSession = ({ mode, isFtpRamp, intervals }: RideSessionProps) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const trainer = useTrainer();
  const {
    supported,
    status,
    connectedDevice,
    errorMessage,
    lastTick,
    ergEnabled,
    targetWatts: ergTarget,
    ergError,
    autoConnect,
    reconnect,
    setErgEnabled,
    setTargetWatts,
    releaseErg,
  } = trainer;

  const session = useRideSession(lastTick, intervals, {
    mode,
  });
  const {
    landmark,
    landmarkIndex,
    landmarkCount,
    landmarkElapsedSec,
    landmarkRemainingSec,
    landmarkProgressPct,
    elapsedSec,
    ftp,
    paused,
    ended,
    pause,
    resume,
    end,
    state,
  } = session;

  const flavorsVersion =
    !isFtpRamp &&
    state.stage.landmarks.length > 0 &&
    state.stage.landmarks.every((entry) => typeof entry.flavor === "string")
      ? 1
      : 0;
  const flavorToastMessage = useFlavorToast(
    landmarkIndex,
    landmark?.flavor,
    flavorsVersion,
  );

  const connected = status === "connected";
  const reconnectAttempted = useRef(false);
  const ergDefaulted = useRef(false);

  useEffect(() => {
    autoConnect();
    return () => {
      releaseErg();
    };
  }, [autoConnect, releaseErg]);

  // Ramp steps need ERG locked to each minute's target.
  useEffect(() => {
    if (!isFtpRamp || ergDefaulted.current || !connected) return;
    ergDefaulted.current = true;
    setErgEnabled(true);
  }, [isFtpRamp, connected, setErgEnabled]);

  useEffect(() => {
    if (status === "disconnected" && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === "connected") {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  // Trainers go quiet when the rider stops pedalling, so a reading is only
  // shown while it is recent — a held-over number would read as still riding.
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);
  const fresh =
    lastTick != null && Date.now() - lastSampleAt.current <= SAMPLE_STALE_MS;

  const watts = fresh ? lastTick!.watts : 0;
  const cadence = fresh ? lastTick!.cadence : undefined;
  const speedKph = fresh ? lastTick!.speedKph : undefined;

  const landmarkTarget = landmark?.targetWatts ?? 0;
  const target = ergEnabled ? ergTarget : landmarkTarget;

  // In ERG the trainer holds the interval's target, and re-locks onto the next
  // one when it starts — which also drops any nudge made during this interval.
  const syncedIndex = useRef<number | null>(null);
  useEffect(() => {
    if (!ergEnabled || !landmark) {
      syncedIndex.current = null;
      return;
    }
    if (syncedIndex.current === landmark.index) return;
    syncedIndex.current = landmark.index;
    setTargetWatts(landmark.targetWatts);
  }, [ergEnabled, landmark, setTargetWatts]);

  const zone = useMemo(() => zoneLabel(watts, ftp), [watts, ftp]);

  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  useRideKeepAwake(!ended && !paused);
  const { visible: gapNoticeVisible, dismiss: dismissGapNotice } =
    useRideBackgroundGapNotice(!ended);

  // The trainer must not keep holding a target for a ride that is over, so ERG
  // is released the moment the reducer ends — not just on unmount.
  useEffect(() => {
    if (ended) releaseErg();
  }, [ended, releaseErg]);

  if (ended) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <HudCard>
          <RideSummary session={session} onDone={() => router.back()} />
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
            <View style={styles.headerLeft}>
              <View style={styles.brandRow}>
                <Pressable
                  onPress={() => {
                    Alert.alert(
                      "Back",
                      "Are you sure you want to leave the ride? You will lose any progress you've made.",
                      [
                        { text: "Cancel", style: "cancel" },
                        { text: "Leave", onPress: () => router.back() },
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
                  <View style={styles.statusRow}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: statusColor(status) },
                      ]}
                    />
                    <Text style={styles.brand} numberOfLines={1}>
                      {deviceLabel}
                    </Text>
                  </View>
                </View>
              </View>

              <Pressable
                onPress={() => setErgEnabled(!ergEnabled)}
                disabled={!connected}
                accessibilityRole="switch"
                accessibilityState={{
                  checked: ergEnabled,
                  disabled: !connected,
                }}
                accessibilityLabel="ERG Mode"
                style={[styles.ergPill, !connected && styles.ergPillDisabled]}
              >
                <Text style={styles.ergText}>ERG Mode</Text>
                <View
                  style={[styles.ergTrack, ergEnabled && styles.ergTrackOn]}
                >
                  <View
                    style={[styles.ergKnob, ergEnabled && styles.ergKnobOn]}
                  />
                </View>
              </Pressable>

              <Text style={styles.title} numberOfLines={1}>
                {isFtpRamp
                  ? (landmark?.name ?? "FTP Ramp")
                  : (landmark?.name ?? "Ride complete")}
              </Text>
            </View>

            <View style={styles.intervalBadge}>
              <Text style={styles.intervalBadgeLabel}>
                {isFtpRamp ? "Step" : "Interval"}
              </Text>
              <Text style={styles.intervalBadgeValue}>
                {Math.min(landmarkIndex + 1, landmarkCount)}
                <Text style={styles.intervalBadgeTotal}>/{landmarkCount}</Text>
              </Text>
            </View>
          </View>

          <View style={styles.tileRow}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Total time</Text>
              <Text style={styles.tileValue}>{formatTime(elapsedSec)}</Text>
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Interval time</Text>
              <Text style={styles.tileValue}>
                {formatTime(landmarkElapsedSec)}
              </Text>
              <Text style={styles.tileSub}>
                {formatTime(landmarkRemainingSec)} left
              </Text>
            </View>
          </View>

          <PowerRing watts={watts} target={target} live={connected} />

          <View style={styles.progressBlock}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>Interval progress</Text>
              <Text style={styles.zone}>{zone}</Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${landmarkProgressPct}%` },
                ]}
              />
            </View>
          </View>

          <View style={styles.tileRow}>
            <View style={styles.metricTile}>
              <Text style={styles.tileLabel}>Cadence</Text>
              <Text style={styles.metricValue}>
                {cadence != null ? Math.round(cadence) : "--"}
                <Text style={styles.metricUnit}> rpm</Text>
              </Text>
            </View>
            <View style={styles.metricTile}>
              <Text style={styles.tileLabel}>Speed</Text>
              <Text style={styles.metricValue}>
                {speedKph != null ? speedKph.toFixed(1) : "--"}
                <Text style={styles.metricUnit}> kph</Text>
              </Text>
            </View>
          </View>

          {ergError || (errorMessage && !connected) ? (
            <Text style={styles.error}>{ergError ?? errorMessage}</Text>
          ) : null}

          <View style={styles.controls}>
            <Pressable
              onPress={() => setTargetWatts(ergTarget - TARGET_STEP_WATTS)}
              disabled={!ergEnabled}
              accessibilityRole="button"
              accessibilityLabel="Decrease target power by 5 watts"
              style={[styles.stepButton, !ergEnabled && styles.disabled]}
            >
              <Text style={styles.stepText}>-{TARGET_STEP_WATTS}W</Text>
            </Pressable>

            <Pressable
              onPress={() => (paused ? resume() : pause())}
              accessibilityRole="button"
              accessibilityLabel={paused ? "Resume workout" : "Pause workout"}
              style={styles.primaryButton}
            >
              <Text style={styles.primaryText}>
                {paused ? "Resume" : "Pause"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setTargetWatts(ergTarget + TARGET_STEP_WATTS)}
              disabled={!ergEnabled}
              accessibilityRole="button"
              accessibilityLabel="Increase target power by 5 watts"
              style={[styles.stepButton, !ergEnabled && styles.disabled]}
            >
              <Text style={styles.stepText}>+{TARGET_STEP_WATTS}W</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() =>
              isFtpRamp ? end("cooked") : setExitPromptOpen(true)
            }
            accessibilityRole="button"
            accessibilityLabel={isFtpRamp ? "End FTP test" : "End ride"}
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>
              {isFtpRamp ? "I'm done" : "End ride"}
            </Text>
          </Pressable>
        </ScrollView>
      </HudCard>

      {flavorToastMessage ? (
        <View
          style={[styles.flavorToastSlot, { top: insets.top + 64 }]}
          pointerEvents="box-none"
        >
          <FlavorToast message={flavorToastMessage} />
        </View>
      ) : null}

      {exitPromptOpen && !isFtpRamp ? (
        <ExitPrompt
          onExit={(reason) => {
            setExitPromptOpen(false);
            end(reason);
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
  flavorToastSlot: {
    position: "absolute",
    left: 24,
    right: 24,
    zIndex: 20,
  },
  centered: {
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    gap: 8,
    alignItems: "flex-start",
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  ergPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,197,24,0.25)",
    backgroundColor: "rgba(245,197,24,0.10)",
    paddingVertical: 4,
    paddingLeft: 10,
    paddingRight: 6,
  },
  ergPillDisabled: {
    opacity: 0.4,
  },
  ergText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.6,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  ergTrack: {
    width: 28,
    height: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(0,0,0,0.4)",
    padding: 2,
    justifyContent: "center",
  },
  ergTrackOn: {
    borderColor: "rgba(245,197,24,0.4)",
    backgroundColor: HUD.accent,
  },
  ergKnob: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: HUD.muted,
  },
  ergKnobOn: {
    transform: [{ translateX: 12 }],
    backgroundColor: HUD.ink,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  intervalBadge: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(245,197,24,0.10)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: "center",
  },
  intervalBadgeLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  intervalBadgeValue: {
    fontSize: 20,
    fontWeight: "700",
    color: HUD.text,
    fontVariant: ["tabular-nums"],
  },
  intervalBadgeTotal: {
    fontSize: 14,
    color: HUD.muted,
  },
  tileRow: {
    flexDirection: "row",
    gap: 12,
  },
  tile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  metricTile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.sunken,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  tileLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  tileValue: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: "700",
    color: HUD.text,
    fontVariant: ["tabular-nums"],
  },
  tileSub: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
  metricValue: {
    marginTop: 2,
    fontSize: 30,
    fontWeight: "700",
    color: HUD.text,
    fontVariant: ["tabular-nums"],
  },
  metricUnit: {
    fontSize: 14,
    fontWeight: "400",
    color: HUD.muted,
  },
  progressBlock: {
    gap: 6,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  zone: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.6,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.10)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: HUD.accent,
  },
  error: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.over,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  stepButton: {
    height: 48,
    minWidth: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(255,255,255,0.05)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  disabled: {
    opacity: 0.35,
  },
  stepText: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    color: HUD.text,
  },
  primaryButton: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  endButton: {
    alignSelf: "center",
    paddingVertical: 4,
  },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});

export default RideScreen;
