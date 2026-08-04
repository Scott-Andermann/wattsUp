import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { formatTime } from "@/components/ride/formatTime";
import { PowerTraceChart } from "@/components/ride/PowerTraceChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { courseTotalDistanceM } from "@/game/courseTracker";
import { defaultBudgetConfig, toMatches } from "@/game/effortBudget";
import { formatPatternKey } from "@/game/effortSets";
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

/**
 * Every record this ride set, as one flat list of chips. Effort records and
 * course records are the same thing to the rider, so they are not separated.
 */
function medalLabels(outcome: StoredRideOutcome): string[] {
  const labels = (outcome.records ?? []).map(
    (record) =>
      `${formatPatternKey(record.patternKey)} — ${record.bestAvgWatts} W`,
  );

  const courseRecord = outcome.courseRecord;
  if (!courseRecord) return labels;

  if (courseRecord.finishTimeIsPR) {
    labels.push(
      courseRecord.previousFinishTimeSec !== null
        ? `Course record — ${formatTime(courseRecord.previousFinishTimeSec)} before`
        : "Course record",
    );
  }

  const splits = outcome.courseResult?.splits ?? [];
  for (const segmentId of courseRecord.segmentPRs) {
    // An id with no split is not possible from a live ride, but a stored
    // document is not something this screen gets to assume about.
    labels.push(
      splits.find((split) => split.segmentId === segmentId)?.name ?? segmentId,
    );
  }

  return labels;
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
export function RideDetail({ outcome, recording, course }: Props) {
  const insets = useSafeAreaInsets();

  const stats = useMemo(
    () => (recording ? recordingStats(recording) : null),
    [recording],
  );

  const matches = toMatches(
    outcome.totalBurnJ,
    defaultBudgetConfig(outcome.ftpAtRide),
  );

  const medals = useMemo(() => medalLabels(outcome), [outcome]);

  const courseResult = outcome.courseResult;
  const segments = useMemo(
    () => (course ? expandCourse(course) : null),
    [course],
  );
  const segmentPRs = new Set(outcome.courseRecord?.segmentPRs ?? []);

  const title = outcome.workoutName?.trim() || "Ride";
  const kicker =
    courseResult && !courseResult.completed
      ? "Did not finish"
      : outcome.endReason === "abandoned"
        ? "Ended early"
        : null;
  // A free ride has no targets, and a course ride has none either, so `cracked`
  // is structurally false for both and a verdict would be a claim the data
  // cannot support.
  const showVerdict = !outcome.freeRide && !courseResult;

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

      {medals.length > 0 ? (
        <View style={styles.medals} testID="ride-medals">
          {medals.map((label) => (
            <View key={label} style={styles.medal}>
              {/* The star is its own node so the label stays addressable on
                  its own — a fused `★ ${label}` string would not be. */}
              <Text style={styles.medalText}>★ </Text>
              <Text style={styles.medalText}>{label}</Text>
            </View>
          ))}
        </View>
      ) : null}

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
        {courseResult ? (
          <HudTile
            label="Ascent"
            value={`${Math.round(courseResult.elevationGainM)}`}
            unit="m"
            width="grid"
          />
        ) : null}
      </View>

      {segments && segments.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Terrain</Text>
          <CourseProfileChart segments={segments} width={CHART_WIDTH} />
          <Text style={styles.note}>
            {`${formatKm(courseTotalDistanceM(segments))} · ${Math.round(
              courseResult?.elevationGainM ?? 0,
            )} m ascent`}
          </Text>
        </View>
      ) : null}

      {courseResult && courseResult.splits.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Splits</Text>
          {courseResult.splits.map((split) => (
            <View
              key={`${split.segmentId}-${split.lap}`}
              testID={`split-${split.segmentId}-${split.lap}`}
              style={styles.splitRow}
            >
              <Text style={styles.splitName}>
                {segmentPRs.has(split.segmentId)
                  ? `${split.name} ★`
                  : split.name}
              </Text>
              <Text style={styles.splitStats}>
                {`${formatTime(Math.round(split.elapsedSec))} · ${split.avgWatts} W`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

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
  medals: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  medal: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(245,197,24,0.10)",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  medalText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.accentBright,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  block: { gap: 8 },
  blockLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  splitRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  splitName: { flex: 1, fontSize: 14, color: HUD.text },
  splitStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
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
