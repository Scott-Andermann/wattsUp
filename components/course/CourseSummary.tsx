import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { HUD, HUD_MONO } from "@/constants/hud";
import { splitAvgWatts } from "@/game/courseSplits";
import type { CourseSession } from "@/hooks/useCourseSession";

interface Props {
  session: CourseSession;
  onDone: () => void;
}

/**
 * What the rider gets for finishing. A course has a fixed length, so elapsed
 * time is a real result — that is the headline, with the splits underneath it
 * as the answer to "where did it go wrong".
 */
export function CourseSummary({ session, onDone }: Props) {
  const {
    course,
    elapsedSec,
    avgWatts,
    matchesBurned,
    distanceM,
    elevationGainM,
    completed,
    commitStatus,
    commitError,
    sampleError,
    recordDelta,
    retryCommit,
    state,
  } = session;

  const segmentPRs = new Set(recordDelta?.segmentPRs ?? []);

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.kicker}>
        {completed ? "Course complete" : "Did not finish"}
      </Text>
      <Text style={styles.title}>{course.name}</Text>

      <Text style={styles.time}>{formatTime(Math.round(elapsedSec))}</Text>

      {completed && recordDelta?.finishTimeIsPR ? (
        <Text style={styles.pr}>
          New course record
          {recordDelta.previousFinishTimeSec !== null
            ? ` — ${formatTime(recordDelta.previousFinishTimeSec)} before`
            : ""}
        </Text>
      ) : null}

      <Text style={styles.stats}>
        {(distanceM / 1000).toFixed(1)} km · {Math.round(elevationGainM)} m ·{" "}
        {avgWatts} W avg · {matchesBurned} matches
      </Text>

      <Text style={styles.sectionLabel}>Splits</Text>
      {state.splits
        .filter((split) => split.elapsedSec > 0)
        .map((split) => (
          <View
            key={`${split.segmentId}-${split.lap}`}
            testID={`split-${split.segmentId}-${split.lap}`}
            style={styles.splitRow}
          >
            <Text style={styles.splitName}>
              {split.name}
              {segmentPRs.has(split.segmentId) ? " ★" : ""}
            </Text>
            <Text style={styles.splitStats}>
              {formatTime(Math.round(split.elapsedSec))} ·{" "}
              {splitAvgWatts(split)} W
            </Text>
          </View>
        ))}

      {commitStatus === "error" ? (
        <View style={styles.errorBlock}>
          <Text style={styles.error}>{commitError ?? "Could not save"}</Text>
          <Pressable
            onPress={retryCommit}
            accessibilityRole="button"
            accessibilityLabel="Retry save"
            hitSlop={8}
          >
            <Text style={styles.retry}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {sampleError ? (
        <Text style={styles.error}>
          Ride saved, but its recording did not: {sampleError}
        </Text>
      ) : null}

      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Done"
        style={styles.primaryButton}
      >
        <Text style={styles.primaryText}>Done</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 16, gap: 10 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5, color: HUD.text },
  time: {
    fontFamily: HUD_MONO,
    fontSize: 44,
    letterSpacing: -1,
    color: HUD.accent,
  },
  pr: { fontFamily: HUD_MONO, fontSize: 11, letterSpacing: 1.2, color: HUD.accentBright },
  stats: { fontFamily: HUD_MONO, fontSize: 11, letterSpacing: 1.2, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 8,
  },
  splitRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  splitName: { flex: 1, fontSize: 14, color: HUD.text },
  splitStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  errorBlock: { gap: 4, marginTop: 8 },
  error: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.over },
  retry: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default CourseSummary;
