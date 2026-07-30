import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { Tile } from "@/components/ride/Tile";
import { HUD, HUD_MONO } from "@/constants/hud";
import { formatKm as km } from "@/courses/derive";

interface Props {
  distanceM: number;
  remainingM: number;
  elevationGainM: number;
  elapsedSec: number;
  avgWatts: number;
  matchesBurned: number;
}

/**
 * The course HUD's stat block. Six figures is more than a rider needs while
 * they are actually pedalling, so the block starts collapsed to the two that
 * answer "how far in am I" — covered and total time — and expands to the full
 * set on demand. Collapsed is the default because the screen is read at a
 * glance, mid-effort, and the shorter stack keeps the profile and the power
 * ring on the same screenful.
 */
export function CourseStatTiles({
  distanceM,
  remainingM,
  elevationGainM,
  elapsedSec,
  avgWatts,
  matchesBurned,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View style={styles.block}>
      {expanded ? (
        <>
          <View style={styles.tileRow}>
            <Tile label="Covered" value={km(distanceM)} />
            <Tile label="To go" value={km(remainingM)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Climbed" value={`${Math.round(elevationGainM)} m`} />
            <Tile label="Total time" value={formatTime(elapsedSec)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Avg power" value={`${avgWatts}`} />
            <Tile label="Matches" value={`${matchesBurned}`} />
          </View>
        </>
      ) : (
        <View style={styles.tileRow}>
          <Tile label="Covered" value={km(distanceM)} />
          <Tile label="Total time" value={formatTime(elapsedSec)} />
        </View>
      )}

      <Pressable
        testID="course-stats-toggle"
        onPress={() => setExpanded((open) => !open)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? "Show fewer stats" : "Show all stats"}
        style={styles.toggle}
      >
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={12}
          color={HUD.muted}
        />
        <Text style={styles.toggleText}>{expanded ? "Less" : "More"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  tileRow: { flexDirection: "row", gap: 12 },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 5,
    paddingVertical: 2,
  },
  toggleText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});
