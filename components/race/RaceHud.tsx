import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";
import { formatTime } from "@/components/ride/formatTime";

/** Three chevrons filling with shelter, so draft reads without a number. */
function DraftIndicator({ shelter }: { shelter: number }) {
  return (
    <View style={styles.draft} accessibilityLabel={`draft ${Math.round(shelter * 100)}%`}>
      {[0.33, 0.66, 1].map((threshold) => (
        <Text
          key={threshold}
          style={[
            styles.chevron,
            { color: shelter >= threshold ? HUD.accent : HUD.hairline },
          ]}
        >
          ≈
        </Text>
      ))}
    </View>
  );
}

/** Seconds, or an em dash holding the row's place when there is no rider. */
function gapText(label: string, seconds: number | null): string {
  return seconds === null ? `${label} —` : `${label} +${seconds.toFixed(1)}`;
}

export function RaceHud({
  lap,
  laps,
  position,
  fieldSize,
  watts,
  speedKph,
  gradePct,
  shelter,
  gapLeaderS,
  gapAheadS,
  attackBanner,
  neutralRemainingSec,
}: {
  lap: number;
  laps: number;
  position: number;
  fieldSize: number;
  watts: number;
  speedKph: number;
  gradePct: number;
  shelter: number;
  gapLeaderS: number | null;
  gapAheadS: number | null;
  attackBanner: string | null;
  neutralRemainingSec: number | null;
}) {
  return (
    <>
      {neutralRemainingSec === null ? (
        <>
          <View style={styles.topLeft} pointerEvents="none">
            <Text style={styles.corner}>{`LAP ${lap}/${laps}`}</Text>
          </View>
          <View style={styles.topRight} pointerEvents="none">
            <Text style={styles.corner}>{`P ${position}/${fieldSize}`}</Text>
            <Text style={[styles.gap, styles.gapFirst]}>
              {gapText("LEADER", gapLeaderS)}
            </Text>
            <Text style={styles.gap}>{gapText("AHEAD", gapAheadS)}</Text>
          </View>
        </>
      ) : (
        <View style={styles.topLeft} pointerEvents="none">
          <Text style={styles.corner}>
            {`NEUTRAL ${formatTime(Math.ceil(neutralRemainingSec))}`}
          </Text>
        </View>
      )}

      {attackBanner ? (
        <View style={styles.attackBanner} pointerEvents="none">
          <Text style={styles.attackText}>{attackBanner}</Text>
        </View>
      ) : null}

      <View style={styles.bar} pointerEvents="none">
        <Text style={styles.metric}>{`${watts} W`}</Text>
        <Text style={styles.metric}>{`${speedKph.toFixed(1)} km/h`}</Text>
        <Text style={styles.metric}>{`${gradePct.toFixed(1)}%`}</Text>
        <DraftIndicator shelter={shelter} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topLeft: { position: "absolute", top: 0, left: 0 },
  topRight: { position: "absolute", top: 0, right: 0, alignItems: "flex-end" },
  corner: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 2,
    color: HUD.text,
  },
  gap: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1,
    color: HUD.muted,
    marginTop: 4,
  },
  gapFirst: { marginTop: 10 },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: HUD.hairline,
    paddingTop: 14,
  },
  metric: {
    fontFamily: HUD_MONO,
    fontSize: 15,
    color: HUD.text,
  },
  draft: { flexDirection: "row", gap: 2 },
  chevron: { fontFamily: HUD_MONO, fontSize: 15 },
  attackBanner: {
    position: "absolute",
    top: "42%",
    alignSelf: "center",
    backgroundColor: "rgba(255, 59, 48, 0.85)",
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
  },
  attackText: {
    fontFamily: HUD_MONO,
    fontSize: 15,
    color: "#FFFFFF",
    letterSpacing: 1,
    fontWeight: "700",
  },
});
