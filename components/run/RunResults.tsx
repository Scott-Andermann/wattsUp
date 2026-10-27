import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { HUD, HUD_MONO } from "@/constants/hud";
import { isNewBest } from "@/game/runCommit";
import type { RunResult } from "@/utilities/types";

/**
 * The run's results, shown in the cooldown: what it scored, against the
 * rider's best, and Done to save it.
 */
export function RunResults({
  result,
  personalBest,
  onDone,
}: {
  result: RunResult;
  /** Best score from earlier runs; null when there are none (or not loaded). */
  personalBest: number | null;
  onDone: () => void;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.label}>FINAL SCORE</Text>
      <Text style={styles.score} accessibilityLabel="final score">
        {result.score}
      </Text>
      {isNewBest(result.score, personalBest) ? (
        <Text style={styles.newBest}>NEW BEST</Text>
      ) : null}

      <View style={styles.row}>
        <Stat label="BEST" a11y="personal best" value={personalBest === null ? "—" : String(personalBest)} />
        <Stat
          label="ROOMS"
          a11y="rooms cleared"
          value={`${result.roomsCleared}/${result.roomsRidden}`}
        />
        {result.scoreAtFinish !== null ? (
          <Stat label="AT FINISH" a11y="score at finish" value={String(result.scoreAtFinish)} />
        ) : null}
      </View>

      {result.cards.length > 0 ? (
        <Text style={styles.cards} accessibilityLabel="cards">
          {result.cards.join(", ")}
        </Text>
      ) : null}

      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Done"
        style={styles.done}
      >
        <Text style={styles.doneText}>Done</Text>
      </Pressable>
    </View>
  );
}

function Stat({ label, a11y, value }: { label: string; a11y: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.statValue} accessibilityLabel={a11y}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignItems: "center", gap: 8 },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
  },
  score: { fontFamily: HUD_MONO, fontSize: 64, fontWeight: "700", color: HUD.text },
  newBest: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2.5,
    color: HUD.accent,
  },
  row: { flexDirection: "row", gap: 28, marginTop: 12 },
  stat: { alignItems: "center", gap: 2 },
  statValue: { fontFamily: HUD_MONO, fontSize: 24, color: HUD.text },
  cards: { fontFamily: HUD_MONO, fontSize: 13, color: HUD.muted, marginTop: 8 },
  done: {
    alignSelf: "stretch",
    height: 52,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 24,
  },
  doneText: { fontSize: 17, fontWeight: "700", letterSpacing: 0.5, color: HUD.ink },
});
