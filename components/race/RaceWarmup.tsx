import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { FlavorToast } from "@/components/ride/FlavorToast";
import { formatTime } from "@/components/ride/formatTime";
import { HudCard } from "@/components/ride/HudCard";
import { MetricTiles } from "@/components/ride/MetricTiles";
import { PowerRing } from "@/components/ride/PowerRing";
import { Tile } from "@/components/ride/Tile";
import { HUD, HUD_MONO } from "@/constants/hud";
import { showGetReady } from "@/game/neutralZone";

/**
 * The neutral zone's first half: a flat warm-up on the free-ride chrome, with
 * the clock running down to the rolling start rather than up from zero.
 *
 * Nothing here is recorded or committed — a warm-up costs the rider nothing and
 * is invisible to history — so this component owns no session, only a number
 * the screen hands it.
 */
export function RaceWarmup({
  remainingSec,
  ftp,
  watts,
  cadence,
  speedKph,
  live,
  onStartRace,
  onLeave,
}: {
  remainingSec: number;
  ftp: number;
  watts: number;
  cadence?: number;
  speedKph?: number;
  live: boolean;
  onStartRace: () => void;
  onLeave: () => void;
}) {
  return (
    <HudCard>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.kicker}>Neutral zone</Text>
        <Text style={styles.title}>Warm-up</Text>

        {showGetReady(remainingSec) ? (
          <FlavorToast kicker="Race" message="Get Ready to Race" />
        ) : null}

        <View style={styles.tileRow}>
          <Tile label="To the line" value={formatTime(remainingSec)} />
        </View>

        <PowerRing watts={watts} scale={{ kind: "intensity", ftp }} live={live} />

        <MetricTiles cadence={cadence} speedKph={speedKph} />

        <Pressable
          onPress={onStartRace}
          accessibilityRole="button"
          accessibilityLabel="Start race"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Start race</Text>
        </Pressable>

        <Pressable
          onPress={onLeave}
          accessibilityRole="button"
          accessibilityLabel="Leave race"
          style={styles.leaveButton}
          hitSlop={8}
        >
          <Text style={styles.leaveText}>leave</Text>
        </Pressable>
      </ScrollView>
    </HudCard>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 20, gap: 14 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  tileRow: { flexDirection: "row", gap: 12 },
  primaryButton: {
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
  leaveButton: { alignSelf: "center", paddingVertical: 4 },
  leaveText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});
