import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { HUD, HUD_MONO } from "@/constants/hud";

/**
 * The run's glanceable readout: where the rider is, how long is left, their
 * watts against the band that pays, what the drafted cards multiply it by, and
 * what it has paid so far.
 */
export function RunHud({
  title,
  remainingSec,
  watts,
  band,
  roomPoints,
  mult,
  score,
  shortfall,
}: {
  title: string;
  /** Null when the phase has no end of its own (the cooldown). */
  remainingSec: number | null;
  watts: number;
  /** [low, high] watts that earn points; null outside a scoring room. */
  band: [number, number] | null;
  /** Null outside a room. */
  roomPoints: number | null;
  /** What the drafted cards multiply this room's points by; null outside a room. */
  mult: number | null;
  score: number;
  /** Unbroken seconds under the crack floor and the count that latches; null when none. */
  shortfall: { sec: number; latchSec: number } | null;
}) {
  const inBand = band !== null && watts >= band[0] && watts <= band[1];

  return (
    <View style={styles.hud}>
      <Text style={styles.title}>{title}</Text>
      {remainingSec !== null ? (
        <Text style={styles.clock}>{formatTime(Math.ceil(remainingSec))}</Text>
      ) : null}

      <Text style={[styles.watts, inBand && styles.wattsInBand]}>{`${watts} W`}</Text>
      {band ? (
        <Text style={styles.band}>
          {`band ${Math.round(band[0])}–${Math.round(band[1])} W`}
        </Text>
      ) : null}
      {shortfall ? (
        <Text style={styles.shortfall} accessibilityLabel="shortfall">
          {`${Math.floor(shortfall.sec)} / ${shortfall.latchSec} s`}
        </Text>
      ) : null}

      <View style={styles.scores}>
        {roomPoints !== null ? (
          <View style={styles.scoreCell}>
            <Text style={styles.label}>ROOM</Text>
            <Text style={styles.scoreValue} accessibilityLabel="room points">
              {Math.floor(roomPoints)}
            </Text>
          </View>
        ) : null}
        {mult !== null ? (
          <View style={styles.scoreCell}>
            <Text style={styles.label}>MULT</Text>
            <Text style={styles.scoreValue} accessibilityLabel="mult">
              {`×${Number(mult.toFixed(2))}`}
            </Text>
          </View>
        ) : null}
        <View style={styles.scoreCell}>
          <Text style={styles.label}>SCORE</Text>
          <Text style={styles.scoreValue} accessibilityLabel="run score">
            {score}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hud: { alignItems: "center", gap: 6 },
  title: {
    fontFamily: HUD_MONO,
    fontSize: 13,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  clock: { fontFamily: HUD_MONO, fontSize: 44, color: HUD.text },
  watts: {
    fontFamily: HUD_MONO,
    fontSize: 64,
    fontWeight: "700",
    color: HUD.text,
    marginTop: 12,
  },
  wattsInBand: { color: HUD.accent },
  band: { fontFamily: HUD_MONO, fontSize: 14, color: HUD.muted },
  shortfall: { fontFamily: HUD_MONO, fontSize: 18, color: HUD.over },
  scores: { flexDirection: "row", gap: 40, marginTop: 24 },
  scoreCell: { alignItems: "center", gap: 4 },
  label: { fontFamily: HUD_MONO, fontSize: 10, letterSpacing: 2, color: HUD.muted },
  scoreValue: { fontFamily: HUD_MONO, fontSize: 28, color: HUD.text },
});
