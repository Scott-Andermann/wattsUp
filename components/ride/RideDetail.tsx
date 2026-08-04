import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatTime } from "@/components/ride/formatTime";
import { PowerTraceChart } from "@/components/ride/PowerTraceChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { defaultBudgetConfig, toMatches } from "@/game/effortBudget";
import { recordingStats } from "@/game/rideRecorder";
import { HudTile } from "./HudTile";
import type {
  Course,
  RideRecording,
  StoredRideOutcome,
} from "@/utilities/types";

/** Chart width. The screen is padded 18 either side. */
const CHART_WIDTH = 320;

export function formatRideDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

interface Props {
  outcome: StoredRideOutcome;
  /** Null for a ride recorded before the sample recorder, or a failed write. */
  recording: RideRecording | null;
  /** The course this ride was over, when it was one and is still in the library. */
  course: Course | null;
}

/**
 * A finished ride, as the rider wants to look at it: what it was, how long it
 * took, what the power did, and what it earned. The debugging fields the first
 * version of this screen printed — signature, ride id, raw joules — are gone.
 */
export function RideDetail({ outcome, recording }: Props) {
  const insets = useSafeAreaInsets();

  const stats = useMemo(
    () => (recording ? recordingStats(recording) : null),
    [recording],
  );

  const matches = toMatches(
    outcome.totalBurnJ,
    defaultBudgetConfig(outcome.ftpAtRide),
  );

  const title = outcome.workoutName?.trim() || "Ride";
  const kicker = outcome.endReason === "abandoned" ? "Ended early" : null;
  // A free ride has no targets, so `cracked` is structurally false and a
  // verdict would be a claim the data cannot support.
  const showVerdict = !outcome.freeRide;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insets.bottom + 32 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.date}>{formatRideDate(outcome.endedAtMs)}</Text>
      </View>

      <View>
        <Text style={styles.time}>{formatTime(outcome.elapsedSec)}</Text>
        {outcome.pausedSec >= 1 ? (
          <Text style={styles.note}>{formatTime(outcome.pausedSec)} paused</Text>
        ) : null}
      </View>

      {recording ? (
        <PowerTraceChart
          samples={recording.samples}
          ftp={outcome.ftpAtRide}
          width={CHART_WIDTH}
        />
      ) : null}

      <View style={styles.grid}>
        {stats ? (
          <>
            <HudTile
              label="Avg power"
              value={`${stats.avgWatts}`}
              unit="W"
              width="grid"
            />
            <HudTile
              label="Max power"
              value={`${stats.maxWatts}`}
              unit="W"
              width="grid"
            />
          </>
        ) : null}
        {outcome.distanceM !== undefined ? (
          <HudTile
            label="Distance"
            value={(outcome.distanceM / 1000).toFixed(1)}
            unit="km"
            width="grid"
          />
        ) : null}
        <HudTile label="Matches" value={`${matches}`} width="grid" />
      </View>

      {showVerdict ? (
        <View
          style={[
            styles.verdict,
            outcome.cracked ? styles.verdictCracked : styles.verdictClean,
          ]}
        >
          <Text
            style={[
              styles.verdictText,
              outcome.cracked && styles.verdictTextCracked,
            ]}
          >
            {outcome.cracked
              ? outcome.crackAtElapsedSec != null
                ? `You cracked at ${formatTime(outcome.crackAtElapsedSec)}`
                : "You cracked"
              : "Held it together"}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HUD.bg },
  scroll: { paddingHorizontal: 18, paddingTop: 8, gap: 20 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  date: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  time: {
    fontFamily: HUD_MONO,
    fontSize: 44,
    letterSpacing: -1,
    color: HUD.accent,
  },
  note: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  verdict: {
    alignSelf: "flex-start",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  verdictClean: {
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(245,197,24,0.10)",
  },
  verdictCracked: {
    borderColor: "rgba(255,107,61,0.4)",
    backgroundColor: "rgba(255,107,61,0.12)",
  },
  verdictText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  verdictTextCracked: { color: HUD.over },
});

export default RideDetail;
